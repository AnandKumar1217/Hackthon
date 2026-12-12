"""
Phase 24 Cybersecurity, Threat Monitoring & Zero-Trust Operations API.
Mounted at /api/v1/security/*.
Strictly enforces OPERATOR / ADMIN backend RBAC; never exposes raw secrets or unredacted PII.
"""
from datetime import datetime, timezone
from typing import Any

from fastapi import APIRouter, Depends
from pydantic import BaseModel, Field
from sqlalchemy.orm import Session

from app.core.database import get_db
from app.core.dependencies import require_roles
from app.government_gateway.events.outbox import sign_webhook_payload, verify_webhook_signature
from app.models import User, UserRole
from app.security.assessment import SECURITY_FINDINGS_REGISTER, get_security_posture_overview
from app.security.guards import validate_outbound_url_ssrf
from app.security.monitoring import record_security_event

router = APIRouter(prefix="/security", tags=["Phase 24 Cybersecurity & Zero-Trust"])


@router.get("/overview")
def read_security_overview(
    _actor: User = Depends(require_roles(UserRole.OPERATOR, UserRole.ADMIN)),
    db: Session = Depends(get_db),
):
    return get_security_posture_overview(db)


@router.get("/findings")
def list_security_findings(
    _actor: User = Depends(require_roles(UserRole.OPERATOR, UserRole.ADMIN)),
):
    return {
        "generated_at": datetime.now(timezone.utc).isoformat(),
        "findings": SECURITY_FINDINGS_REGISTER,
    }


class WebhookVerifyTestBody(BaseModel):
    payload: dict[str, Any] = Field(default_factory=lambda: {"event": "security.probe", "demo": True})
    timestamp_iso: str | None = None
    signature: str | None = None
    enforce_replay_guard: bool = True


@router.post("/webhook/verify-test")
def test_webhook_hmac_and_replay(
    body: WebhookVerifyTestBody,
    actor: User = Depends(require_roles(UserRole.OPERATOR, UserRole.ADMIN)),
    db: Session = Depends(get_db),
):
    ts = body.timestamp_iso or datetime.now(timezone.utc).isoformat()
    sig = body.signature or sign_webhook_payload(body.payload, ts)
    valid = verify_webhook_signature(
        body.payload,
        ts,
        sig,
        enforce_replay_guard=body.enforce_replay_guard,
    )
    if not valid:
        record_security_event(
            db,
            action="WEBHOOK_REPLAY_BLOCKED" if body.signature else "WEBHOOK_SIGNATURE_FAILED",
            resource="/api/v1/security/webhook/verify-test",
            result="REJECTED",
            risk_category="WEBHOOK_INTEGRITY",
            summary="Webhook signature or replay timestamp verification rejected delivery.",
            actor=actor,
        )
    return {
        "verified": valid,
        "timestamp_iso": ts,
        "signature_preview": f"{sig[:18]}...",
        "replay_guard_enforced": body.enforce_replay_guard,
    }


class SsrfCheckBody(BaseModel):
    url: str = Field(min_length=4, max_length=512)
    allow_local_sandbox: bool = False


@router.post("/url/ssrf-check")
def check_outbound_url_ssrf_policy(
    body: SsrfCheckBody,
    actor: User = Depends(require_roles(UserRole.OPERATOR, UserRole.ADMIN)),
    db: Session = Depends(get_db),
):
    try:
        normalized = validate_outbound_url_ssrf(body.url, allow_local_sandbox=body.allow_local_sandbox)
        return {"allowed": True, "normalized_url": normalized}
    except ValueError as exc:
        record_security_event(
            db,
            action="SSRF_URL_BLOCKED",
            resource="/api/v1/security/url/ssrf-check",
            result="BLOCKED",
            risk_category="SSRF_PREVENTION",
            summary=str(exc),
            actor=actor,
        )
        return {"allowed": False, "reason": str(exc)}
