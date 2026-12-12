import hashlib
import hmac
import secrets
from datetime import datetime, timedelta, timezone
from typing import Any
import uuid

import jwt
from argon2 import PasswordHasher
from argon2.exceptions import VerifyMismatchError

from app.core.config import get_settings
from app.security.guards import derive_domain_secret

_ph = PasswordHasher()


def hash_password(password: str) -> str:
    return _ph.hash(password)


def verify_password(plain_password: str, password_hash: str) -> bool:
    try:
        return _ph.verify(password_hash, plain_password)
    except VerifyMismatchError:
        return False
    except Exception:
        return False


def create_access_token(
    subject: str,
    role: str,
    email: str,
    extra_claims: dict[str, Any] | None = None,
) -> tuple[str, int]:
    settings = get_settings()
    expires_delta = timedelta(minutes=settings.JWT_ACCESS_EXPIRE_MINUTES)
    now = datetime.now(timezone.utc)
    exp = now + expires_delta
    payload: dict[str, Any] = {
        "jti": str(uuid.uuid4()),
        "iss": "floodguard-api",
        "sub": subject,
        "role": role,
        "email": email,
        "type": "access",
        "iat": int(now.timestamp()),
        "exp": int(exp.timestamp()),
    }
    if extra_claims:
        payload.update(extra_claims)
    token = jwt.encode(payload, settings.JWT_SECRET_KEY, algorithm=settings.JWT_ALGORITHM)
    return token, int(expires_delta.total_seconds())


def decode_access_token(token: str) -> dict[str, Any]:
    settings = get_settings()
    payload = jwt.decode(token, settings.JWT_SECRET_KEY, algorithms=[settings.JWT_ALGORITHM])
    if payload.get("type") != "access":
        raise jwt.InvalidTokenError("Invalid token type")
    return payload


def generate_refresh_token() -> tuple[str, str, datetime]:
    settings = get_settings()
    raw = secrets.token_urlsafe(48)
    token_hash = hash_token(raw)
    expires_at = datetime.now(timezone.utc) + timedelta(days=settings.JWT_REFRESH_EXPIRE_DAYS)
    return raw, token_hash, expires_at


def hash_token(raw_token: str) -> str:
    return hashlib.sha256(raw_token.encode("utf-8")).hexdigest()


def create_signed_media_token(media_id: str, expires_in_seconds: int = 300) -> tuple[str, int]:
    """Create an expiring HMAC-SHA256 signature for private media access using a domain-separated key."""
    exp = int((datetime.now(timezone.utc) + timedelta(seconds=expires_in_seconds)).timestamp())
    msg = f"{media_id}:{exp}".encode("utf-8")
    sig = hmac.new(derive_domain_secret("media"), msg, hashlib.sha256).hexdigest()
    return sig, exp


def verify_signed_media_token(media_id: str, sig: str, exp: int) -> bool:
    """Verify HMAC-SHA256 signature and expiration timestamp for private media."""
    if int(datetime.now(timezone.utc).timestamp()) > exp:
        return False
    msg = f"{media_id}:{exp}".encode("utf-8")
    expected = hmac.new(derive_domain_secret("media"), msg, hashlib.sha256).hexdigest()
    return hmac.compare_digest(expected, sig)
