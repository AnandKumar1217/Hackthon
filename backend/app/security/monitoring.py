"""
Structured Security Event Monitoring & Per-Account Login Brute-Force Throttling.
Never logs passwords, raw JWTs, raw OTPs, or unredacted personal contact fields.
"""
from collections import defaultdict, deque
from dataclasses import dataclass
from datetime import datetime, timezone
from threading import Lock
from typing import Any
import uuid

from sqlalchemy.orm import Session

from app.core.logging import logger, sanitize_log_text
from app.models import AuditLog, User


@dataclass
class SecurityEventEntry:
    event_id: str
    timestamp: str
    actor_identity: str
    actor_role: str
    action: str
    resource: str
    result: str
    correlation_id: str
    risk_category: str
    summary: str


class LoginThrottleGuard:
    """Progressive per-account failed login throttling with temporary lockout."""

    def __init__(self, max_failures: int = 5, window_seconds: int = 300, lockout_seconds: int = 60) -> None:
        self.max_failures = max_failures
        self.window_seconds = window_seconds
        self.lockout_seconds = lockout_seconds
        self._failures: dict[str, deque[float]] = defaultdict(deque)
        self._locked_until: dict[str, float] = {}
        self._lock = Lock()

    def is_locked(self, account_key: str, now_ts: float) -> tuple[bool, int]:
        key = account_key.lower().strip()
        with self._lock:
            until = self._locked_until.get(key)
            if until and until > now_ts:
                return True, max(1, int(until - now_ts))
            if until and until <= now_ts:
                self._locked_until.pop(key, None)
            return False, 0

    def record_failure(self, account_key: str, now_ts: float) -> tuple[bool, int]:
        key = account_key.lower().strip()
        cutoff = now_ts - self.window_seconds
        with self._lock:
            q = self._failures[key]
            while q and q[0] < cutoff:
                q.popleft()
            q.append(now_ts)
            if len(q) >= self.max_failures:
                self._locked_until[key] = now_ts + self.lockout_seconds
                return True, len(q)
            return False, len(q)

    def record_success(self, account_key: str) -> None:
        key = account_key.lower().strip()
        with self._lock:
            self._failures.pop(key, None)
            self._locked_until.pop(key, None)

    def reset(self) -> None:
        with self._lock:
            self._failures.clear()
            self._locked_until.clear()


class SecurityTelemetryStore:
    """In-process ring buffer backing quick failed-login and anomaly trend visibility."""

    def __init__(self, maxlen: int = 250) -> None:
        self._events: deque[SecurityEventEntry] = deque(maxlen=maxlen)
        self._lock = Lock()
        self.failed_login_count = 0
        self.lockout_count = 0
        self.authz_denial_count = 0
        self.webhook_replay_or_sig_failures = 0
        self.upload_rejection_count = 0
        self.prompt_injection_flags = 0

    def append(self, entry: SecurityEventEntry) -> None:
        with self._lock:
            self._events.appendleft(entry)
            act = entry.action
            if act == "LOGIN_FAILED":
                self.failed_login_count += 1
            elif act == "LOGIN_THROTTLED":
                self.lockout_count += 1
            elif act in {"AUTHZ_DENIED", "WS_CHANNEL_DENIED"}:
                self.authz_denial_count += 1
            elif act in {"WEBHOOK_SIGNATURE_FAILED", "WEBHOOK_REPLAY_BLOCKED"}:
                self.webhook_replay_or_sig_failures += 1
            elif act in {"UPLOAD_MALWARE_OR_POLYGLOT_REJECTED", "UPLOAD_XSS_SVG_REJECTED"}:
                self.upload_rejection_count += 1
            elif act == "AI_PROMPT_INJECTION_FLAGGED":
                self.prompt_injection_flags += 1

    def snapshot(self, limit: int = 30) -> dict[str, Any]:
        with self._lock:
            items = [e.__dict__ for e in list(self._events)[:limit]]
            return {
                "counters": {
                    "failed_logins": self.failed_login_count,
                    "account_lockouts": self.lockout_count,
                    "authorization_denials": self.authz_denial_count,
                    "webhook_signature_or_replay_failures": self.webhook_replay_or_sig_failures,
                    "malicious_or_invalid_upload_rejections": self.upload_rejection_count,
                    "ai_prompt_injection_flags": self.prompt_injection_flags,
                },
                "recent_events": items,
            }


login_throttle_guard = LoginThrottleGuard()
security_telemetry = SecurityTelemetryStore()


def record_security_event(
    db: Session | None,
    *,
    action: str,
    resource: str,
    result: str,
    risk_category: str,
    summary: str,
    actor: User | None = None,
    actor_label: str | None = None,
    correlation_id: str | None = None,
    persist_audit: bool = True,
) -> SecurityEventEntry:
    """Emit a scrubbed structured security event to telemetry, structured logs, and AuditLog."""
    now = datetime.now(timezone.utc)
    event_id = f"sec-{uuid.uuid4().hex[:12]}"
    corr_id = correlation_id or f"corr-{uuid.uuid4().hex[:10]}"
    safe_actor = (
        f"user:{str(actor.id)[:8]}"
        if actor
        else (sanitize_log_text(actor_label)[:48] if actor_label else "anonymous")
    )
    role_val = actor.role.value if actor else "ANONYMOUS"
    safe_summary = sanitize_log_text(summary)[:240]

    entry = SecurityEventEntry(
        event_id=event_id,
        timestamp=now.isoformat(),
        actor_identity=safe_actor,
        actor_role=role_val,
        action=action,
        resource=resource[:120],
        result=result,
        correlation_id=corr_id,
        risk_category=risk_category,
        summary=safe_summary,
    )
    security_telemetry.append(entry)

    logger.warning(
        f"SECURITY_EVENT {action} -> {result} ({risk_category})",
        extra={
            "extra_fields": {
                "event_id": event_id,
                "correlation_id": corr_id,
                "actor": safe_actor,
                "role": role_val,
                "resource": resource[:120],
                "summary": safe_summary,
            }
        },
    )

    if persist_audit and db is not None:
        try:
            db.add(
                AuditLog(
                    actor_user_id=actor.id if actor else None,
                    actor_name=safe_actor,
                    actor_role=role_val,
                    action=f"SEC_{action}"[:64],
                    target_id=resource[:120],
                    details=f"[{risk_category}|{result}|{corr_id}] {safe_summary}",
                )
            )
            db.commit()
        except Exception:
            db.rollback()
    return entry
