"""
Secure Event & Signed Webhook Outbox Gateway.
Supports idempotent consumer deduplication, PII redaction, HMAC-SHA256 signatures,
retry progression, Dead-Letter Queue (DLQ) escalation, and delivery audit trails.
"""
from datetime import datetime, timedelta, timezone
import hashlib
import hmac
import json
from typing import Any
import uuid

from sqlalchemy import select
from sqlalchemy.orm import Session

from app.core.config import get_settings
from app.core.logging import sanitize_log_text
from app.models import GovernmentGatewayAudit, IntegrationOutboxEvent, User
from app.security.guards import derive_domain_secret, webhook_replay_protector

SUPPORTED_EVENT_TYPES: tuple[str, ...] = (
    "incident.created",
    "incident.verified",
    "priority.changed",
    "agency.recommended",
    "assignment.updated",
    "complaint.handoff_completed",
    "official.acknowledgement_received",
    "incident.status_changed",
    "critical.escalation_raised",
)

_SENSITIVE_KEYS = {"phone", "email", "reporter_display_name", "password", "token", "exact_home_address"}


def redact_sensitive_event_fields(payload: dict[str, Any]) -> dict[str, Any]:
    """Strip personal citizen identifiers before emitting events to external integration outboxes."""
    clean: dict[str, Any] = {}
    for k, v in payload.items():
        if k.lower() in _SENSITIVE_KEYS:
            continue
        if isinstance(v, dict):
            clean[k] = redact_sensitive_event_fields(v)
        elif isinstance(v, str):
            clean[k] = sanitize_log_text(v)
        else:
            clean[k] = v
    return clean


def sign_webhook_payload(payload_json: dict[str, Any], timestamp_iso: str) -> str:
    """Compute X-FloodGuard-Signature-256 HMAC signature over canonical JSON using domain-separated secret."""
    secret = derive_domain_secret("webhook")
    body = json.dumps(payload_json, sort_keys=True, separators=(",", ":"))
    msg = f"{timestamp_iso}.{body}".encode("utf-8")
    return "sha256=" + hmac.new(secret, msg, hashlib.sha256).hexdigest()


def verify_webhook_signature(
    payload_json: dict[str, Any],
    timestamp_iso: str,
    signature: str,
    *,
    enforce_replay_guard: bool = False,
) -> bool:
    expected = sign_webhook_payload(payload_json, timestamp_iso)
    if not hmac.compare_digest(expected, signature):
        return False
    if enforce_replay_guard:
        ok, _reason = webhook_replay_protector.check_and_record(timestamp_iso, signature)
        return ok
    return True


def dispatch_outbox_event(
    db: Session,
    *,
    event_type: str,
    target_provider_code: str,
    payload: dict[str, Any],
    idempotency_key: str,
    correlation_id: str | None = None,
    simulate_failure: bool = False,
    is_simulated: bool = False,
    actor: User | None = None,
) -> tuple[IntegrationOutboxEvent, bool]:
    """Idempotently enqueue and attempt sandbox/outbox event delivery without leaking PII."""
    if event_type not in SUPPORTED_EVENT_TYPES:
        raise ValueError(f"Unsupported integration event_type '{event_type}'.")

    existing = db.scalar(select(IntegrationOutboxEvent).where(IntegrationOutboxEvent.idempotency_key == idempotency_key))
    if existing:
        return existing, True  # Idempotent duplicate prevented!

    corr_id = correlation_id or f"corr-{uuid.uuid4().hex[:12]}"
    clean_payload = redact_sensitive_event_fields(payload)
    now = datetime.now(timezone.utc)
    clean_payload["event_metadata"] = {
        "event_type": event_type,
        "event_version": "1.0",
        "correlation_id": corr_id,
        "sent_at_utc": now.isoformat(),
        "epistemic_label": "SIMULATED_DEMO" if is_simulated else "INTEGRATION_OUTBOX",
    }
    sig = sign_webhook_payload(clean_payload, now.isoformat())

    if simulate_failure:
        status_val = "FAILED_RETRYABLE"
        attempts = 1
        err_msg = "Simulated webhook endpoint timeout / 503 retryable failure."
        next_retry = now + timedelta(seconds=30)
        delivered_at = None
    else:
        status_val = "DELIVERED" if is_simulated else "PENDING_EXTERNAL_AUTHORIZATION"
        attempts = 1
        err_msg = None if is_simulated else "Real external government webhook endpoints require institutional URL & credential authorization."
        next_retry = None
        delivered_at = now if is_simulated else None

    ev = IntegrationOutboxEvent(
        idempotency_key=idempotency_key,
        correlation_id=corr_id,
        event_type=event_type,
        event_version="1.0",
        target_provider_code=target_provider_code,
        payload_json=clean_payload,
        hmac_signature=sig,
        delivery_status=status_val,
        attempt_count=attempts,
        max_attempts=3,
        last_error=err_msg,
        is_simulated=is_simulated,
        next_retry_at=next_retry,
        delivered_at=delivered_at,
    )
    db.add(ev)
    db.add(
        GovernmentGatewayAudit(
            provider_code=target_provider_code,
            operation=f"EVENT_{event_type}",
            correlation_id=corr_id,
            idempotency_key=idempotency_key,
            status=status_val,
            is_simulated=is_simulated,
            actor_user_id=actor.id if actor else None,
            actor_role=actor.role.value if actor else "SYSTEM",
            summary=f"Queued {event_type} -> {target_provider_code} ({status_val})",
        )
    )
    db.commit()
    db.refresh(ev)
    return ev, False


def retry_outbox_event(
    db: Session,
    *,
    event_id: uuid.UUID,
    force_dead_letter: bool = False,
    recover_success: bool = True,
    actor: User | None = None,
) -> IntegrationOutboxEvent:
    ev = db.get(IntegrationOutboxEvent, event_id)
    if not ev:
        raise ValueError("Outbox event not found.")
    now = datetime.now(timezone.utc)
    ev.attempt_count += 1

    if force_dead_letter or ev.attempt_count > ev.max_attempts:
        ev.delivery_status = "DEAD_LETTER"
        ev.last_error = f"Moved to Dead-Letter Queue after {ev.attempt_count} failed delivery attempts."
        ev.next_retry_at = None
    elif recover_success and ev.is_simulated:
        ev.delivery_status = "DELIVERED"
        ev.delivered_at = now
        ev.last_error = None
        ev.next_retry_at = None
    else:
        ev.delivery_status = "PENDING_EXTERNAL_AUTHORIZATION"
        ev.last_error = "Awaiting authorized institutional webhook endpoint."

    db.add(
        GovernmentGatewayAudit(
            provider_code=ev.target_provider_code,
            operation="EVENT_RETRY",
            correlation_id=ev.correlation_id,
            idempotency_key=ev.idempotency_key,
            status=ev.delivery_status,
            is_simulated=ev.is_simulated,
            actor_user_id=actor.id if actor else None,
            actor_role=actor.role.value if actor else "SYSTEM",
            summary=f"Retry attempt #{ev.attempt_count} -> {ev.delivery_status}",
        )
    )
    db.commit()
    db.refresh(ev)
    return ev
