"""
Defensive Security Guards:
- Domain-separated cryptographic subkeys (media vs webhook vs JWT)
- Strict SVG XSS inspection (decodes base64 before regex/DOM checks; blocks animate/use/foreignObject)
- Upload malware/polyglot pre-check boundary (flags ClamAV/AV daemon status honestly as NOT_CONFIGURED)
- Outbound URL SSRF validator (blocks private RFC1918, link-local metadata 169.254.169.254, loopback)
- AI untrusted-input prompt-injection sanitizer + strict schema guard
- Webhook replay + timestamp skew protector
"""
import base64
from collections import OrderedDict
from datetime import datetime, timezone
import hashlib
import hmac
import ipaddress
import re
from threading import Lock
from typing import Any
from urllib.parse import urlparse

from fastapi import HTTPException, status

from app.core.config import get_settings

# Extended unsafe SVG construct matcher including animation/xlink/iframe/embed/use
_UNSAFE_SVG_EXTENDED_RE = re.compile(
    r"(<script|</script|<foreignObject|<iframe|<object|<embed|<applet|<meta|"
    r"<use\b|<set\b|<animate[A-Za-z]*\b|on[a-z]+\s*=|javascript:|vbscript:|data:text/html)",
    re.IGNORECASE,
)

# Polyglot / test malware signatures inside binary media uploads
_EICAR_BYTES = b"X5O!P%@AP[4\\PZX54(P^)7CC)7}$EICAR-STANDARD-ANTIVIRUS-TEST-FILE!$H+H*"
_EMBEDDED_SCRIPT_SIGS = (b"<script", b"<?php", b"#!/bin/sh", b"#!/bin/bash", b"MZ\x90\x00")

# Prompt-injection / AI override heuristics for citizen text inputs
_PROMPT_INJECTION_PATTERNS: tuple[re.Pattern[str], ...] = (
    re.compile(r"ignore\s+(?:all\s+)?(?:previous|prior|above)\s+instructions", re.IGNORECASE),
    re.compile(r"reveal\s+(?:system\s+prompt|secrets?|credentials?|api\s*key)", re.IGNORECASE),
    re.compile(r"(?:dispatch|deploy|trigger)\s+(?:all\s+)?(?:emergency|ndrf|sdrf|official\s+alert)", re.IGNORECASE),
    re.compile(r"override\s+(?:severity|fpi|priority|rbac|role)\s*(?:to|=)\s*", re.IGNORECASE),
    re.compile(r"<\s*/?\s*system\s*>|```system", re.IGNORECASE),
)

_SENSITIVE_ALLOWED_CLOUD_HOST_SUFFIXES: tuple[str, ...] = ()


def derive_domain_secret(purpose: str) -> bytes:
    """
    Domain-separate signing keys so JWT, private media URLs, and webhook HMACs
    do not sign under an identical key space.
    """
    settings = get_settings()
    if purpose == "media" and getattr(settings, "MEDIA_SIGNING_SECRET", ""):
        return settings.MEDIA_SIGNING_SECRET.encode("utf-8")
    if purpose == "webhook" and getattr(settings, "WEBHOOK_SIGNING_SECRET", ""):
        return settings.WEBHOOK_SIGNING_SECRET.encode("utf-8")
    master = settings.JWT_SECRET_KEY.encode("utf-8")
    return hmac.new(master, f"floodguard-domain-key:{purpose}:v1".encode("utf-8"), hashlib.sha256).digest()


def inspect_svg_payload_safety(raw_data_uri: str) -> None:
    """
    Decode inline data:image/svg+xml payloads (including ;base64,) and reject any active/scriptable markup.
    Raises HTTP 400 on malformed base64 or active SVG tags/handlers.
    """
    header, sep, body = raw_data_uri.partition(",")
    if not sep:
        raise HTTPException(status_code=400, detail="Malformed SVG data URI.")
    decoded_text = body
    if ";base64" in header.lower():
        try:
            decoded_bytes = base64.b64decode(body, validate=True)
            decoded_text = decoded_bytes.decode("utf-8", errors="replace")
        except Exception as exc:
            raise HTTPException(status_code=400, detail="Malformed base64 SVG payload.") from exc
    if _UNSAFE_SVG_EXTENDED_RE.search(decoded_text) or _UNSAFE_SVG_EXTENDED_RE.search(body):
        raise HTTPException(status_code=400, detail="Unsafe SVG markup rejected.")


def scan_upload_payload(raw_bytes: bytes, mime_type: str) -> dict[str, Any]:
    """
    Deterministic upload pre-screen for EICAR test markers and binary-embedded script polyglots.
    External antivirus daemon (ClamAV) is honestly surfaced as NOT_CONFIGURED.
    """
    if _EICAR_BYTES in raw_bytes:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Uploaded media rejected by security malware signature pre-check.",
        )
    head_slice = raw_bytes[:1024]
    lower_head = head_slice.lower()
    for sig in _EMBEDDED_SCRIPT_SIGS:
        if sig.lower() in lower_head:
            raise HTTPException(
                status_code=status.HTTP_400_BAD_REQUEST,
                detail="Uploaded media contains suspicious embedded script or executable header.",
            )
    return {
        "scanner": "floodguard-signature-prescan-v1",
        "external_av_status": "NOT_CONFIGURED",
        "mime_type": mime_type,
        "status": "CLEAN_PRESCAN",
    }


def validate_outbound_url_ssrf(url: str, *, allow_local_sandbox: bool = False) -> str:
    """
    Validate outbound adapter/webhook URLs against Server-Side Request Forgery (SSRF):
    blocks embedded credentials, non-http(s) schemes, metadata IPs (169.254.169.254),
    loopback/private CIDR literals, and unapproved internal hostnames.
    """
    cleaned = (url or "").strip()
    if not cleaned:
        raise ValueError("Outbound URL cannot be empty.")
    parsed = urlparse(cleaned)
    scheme = (parsed.scheme or "").lower()
    if scheme not in {"http", "https"}:
        raise ValueError(f"SSRF guard blocked unsupported URL scheme '{scheme}'. Only http/https allowed.")
    if parsed.username or parsed.password:
        raise ValueError("SSRF guard blocked credentials embedded in outbound URL.")
    host = (parsed.hostname or "").lower()
    if not host:
        raise ValueError("SSRF guard rejected URL without hostname.")

    if not allow_local_sandbox:
        if host in {"localhost", "127.0.0.1", "0.0.0.0", "::1", "metadata.google.internal"}:
            raise ValueError(f"SSRF guard blocked loopback/metadata host '{host}'.")
        try:
            ip = ipaddress.ip_address(host)
            if (
                ip.is_private
                or ip.is_loopback
                or ip.is_link_local
                or ip.is_multicast
                or ip.is_reserved
                or ip.is_unspecified
            ):
                raise ValueError(f"SSRF guard blocked non-public IP address '{host}'.")
        except ValueError as exc:
            if "SSRF guard" in str(exc):
                raise
            # Hostname string — block internal cluster domains
            if host.endswith((".local", ".internal", ".localhost")):
                raise ValueError(f"SSRF guard blocked internal hostname '{host}'.")
    return cleaned


def sanitize_ai_untrusted_text(raw_text: str) -> dict[str, Any]:
    """
    Treat citizen/external text as strictly untrusted input for deterministic AI pipelines.
    Strips ASCII control characters and flags prompt-injection indicators without silent mutations.
    """
    cleaned = re.sub(r"[\x00-\x08\x0b\x0c\x0e-\x1f\x7f]", " ", raw_text or "").strip()
    matched_flags: list[str] = []
    for pat in _PROMPT_INJECTION_PATTERNS:
        if pat.search(cleaned):
            matched_flags.append(pat.pattern[:48])
    return {
        "sanitized_text": cleaned,
        "injection_detected": bool(matched_flags),
        "matched_rule_count": len(matched_flags),
        "advisory_only_enforced": True,
    }


class WebhookReplayProtector:
    """Rejects stale timestamps and replayed HMAC-signed webhook deliveries."""

    def __init__(self, max_skew_seconds: int = 300, max_cache: int = 2000) -> None:
        self.max_skew_seconds = max_skew_seconds
        self.max_cache = max_cache
        self._seen: OrderedDict[str, float] = OrderedDict()
        self._lock = Lock()

    def check_and_record(self, timestamp_iso: str, signature: str, now_ts: float | None = None) -> tuple[bool, str]:
        now_val = now_ts if now_ts is not None else datetime.now(timezone.utc).timestamp()
        try:
            dt = datetime.fromisoformat(timestamp_iso.replace("Z", "+00:00"))
            ts_val = dt.timestamp() if dt.tzinfo else dt.replace(tzinfo=timezone.utc).timestamp()
        except Exception:
            return False, "Malformed webhook timestamp."

        if abs(now_val - ts_val) > self.max_skew_seconds:
            return False, f"Webhook timestamp outside {self.max_skew_seconds}s replay tolerance window."

        replay_key = f"{timestamp_iso}:{signature}"
        with self._lock:
            if replay_key in self._seen:
                return False, "Webhook replay detected: timestamp + signature already processed."
            self._seen[replay_key] = now_val
            while len(self._seen) > self.max_cache:
                self._seen.popitem(last=False)
        return True, "fresh"

    def reset(self) -> None:
        with self._lock:
            self._seen.clear()


webhook_replay_protector = WebhookReplayProtector()
