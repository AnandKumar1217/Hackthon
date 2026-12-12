"""
FLOODGUARD Phase 24 — Zero-Trust Security, Monitoring, Threat Guards & Posture Assessment.
"""
from app.security.assessment import get_security_posture_overview, SECURITY_FINDINGS_REGISTER
from app.security.guards import (
    WebhookReplayProtector,
    derive_domain_secret,
    inspect_svg_payload_safety,
    sanitize_ai_untrusted_text,
    scan_upload_payload,
    validate_outbound_url_ssrf,
    webhook_replay_protector,
)
from app.security.monitoring import (
    LoginThrottleGuard,
    login_throttle_guard,
    record_security_event,
)

__all__ = [
    "SECURITY_FINDINGS_REGISTER",
    "WebhookReplayProtector",
    "LoginThrottleGuard",
    "login_throttle_guard",
    "webhook_replay_protector",
    "derive_domain_secret",
    "inspect_svg_payload_safety",
    "sanitize_ai_untrusted_text",
    "scan_upload_payload",
    "validate_outbound_url_ssrf",
    "record_security_event",
    "get_security_posture_overview",
]
