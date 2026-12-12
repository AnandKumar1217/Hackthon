from datetime import datetime, timezone
import time
import uuid

from fastapi import APIRouter, Depends, Request, status, HTTPException
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.core.config import get_settings
from app.core.database import get_db
from app.core.dependencies import get_current_user
from app.core.rate_limit import enforce_rate_limit
from app.security.monitoring import login_throttle_guard, record_security_event
from app.core.security import (
    create_access_token,
    generate_refresh_token,
    hash_password,
    hash_token,
    verify_password,
)
from app.models import AuditLog, RefreshToken, User, UserConsent, UserRole
from app.schemas import (
    GuestSessionRequest,
    LoginRequest,
    LogoutRequest,
    RefreshRequest,
    RegisterRequest,
    TokenResponse,
    UserResponse,
)

router = APIRouter(prefix="/auth", tags=["Authentication"])


def _issue_session(db: Session, user: User, user_agent: str | None = None) -> TokenResponse:
    access_token, expires_in = create_access_token(
        subject=str(user.id),
        role=user.role.value,
        email=user.email,
    )
    raw_refresh, token_hash, expires_at = generate_refresh_token()
    rt = RefreshToken(
        user_id=user.id,
        token_hash=token_hash,
        expires_at=expires_at,
        user_agent=user_agent,
    )
    db.add(rt)
    db.commit()
    return TokenResponse(
        access_token=access_token,
        refresh_token=raw_refresh,
        expires_in=expires_in,
        user=UserResponse.model_validate(user),
    )


@router.post("/register", response_model=TokenResponse, status_code=status.HTTP_201_CREATED)
def register(
    payload: RegisterRequest,
    request: Request,
    db: Session = Depends(get_db),
):
    enforce_rate_limit(request, limit_override=30)
    email = payload.email.lower().strip()
    existing = db.scalar(select(User).where(User.email == email))
    if existing:
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail="An account with this email already exists.",
        )

    user = User(
        email=email,
        phone=payload.phone,
        full_name=payload.full_name.strip(),
        password_hash=hash_password(payload.password),
        role=UserRole.CITIZEN,
        preferred_language=payload.preferred_language,
        is_guest=False,
        is_active=True,
    )
    db.add(user)
    db.flush()
    db.add(
        UserConsent(
            user_id=user.id,
            consent_type="account_and_reporting",
            granted=payload.consent_given,
            ip_address=request.client.host if request.client else None,
        )
    )
    db.add(
        AuditLog(
            actor_user_id=user.id,
            actor_name=user.full_name,
            actor_role=user.role.value,
            action="USER_REGISTERED",
            target_id=str(user.id),
            details=f"Registered citizen account {str(user.id)[:8]}.",
        )
    )
    return _issue_session(db, user, request.headers.get("user-agent"))


@router.post("/login", response_model=TokenResponse)
def login(
    payload: LoginRequest,
    request: Request,
    db: Session = Depends(get_db),
):
    enforce_rate_limit(request, limit_override=40)
    settings = get_settings()
    email = payload.email.lower().strip()
    now_ts = time.monotonic()

    # Keep lockout thresholds synchronized with runtime config
    login_throttle_guard.max_failures = settings.LOGIN_MAX_FAILURES
    login_throttle_guard.lockout_seconds = settings.LOGIN_LOCKOUT_SECONDS

    locked, retry_after = login_throttle_guard.is_locked(email, now_ts)
    if locked:
        record_security_event(
            db,
            action="LOGIN_THROTTLED",
            resource="/api/v1/auth/login",
            result="BLOCKED",
            risk_category="CREDENTIAL_BRUTE_FORCE",
            summary=f"Temporary account lockout active ({retry_after}s remaining).",
            actor_label=f"acct:{email[:4]}***",
        )
        raise HTTPException(
            status_code=status.HTTP_429_TOO_MANY_REQUESTS,
            detail=f"Account temporarily locked after repeated failed attempts. Retry in {retry_after}s.",
            headers={"Retry-After": str(retry_after)},
        )

    user = db.scalar(select(User).where(User.email == email))
    if not user or not verify_password(payload.password, user.password_hash):
        newly_locked, attempts = login_throttle_guard.record_failure(email, now_ts)
        record_security_event(
            db,
            action="LOGIN_THROTTLED" if newly_locked else "LOGIN_FAILED",
            resource="/api/v1/auth/login",
            result="DENIED",
            risk_category="AUTHENTICATION",
            summary=f"Invalid login credentials (attempt {attempts}/{settings.LOGIN_MAX_FAILURES}).",
            actor=user,
            actor_label=f"acct:{email[:4]}***",
        )
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Invalid email or password.",
        )
    if not user.is_active:
        record_security_event(
            db,
            action="LOGIN_SUSPENDED_BLOCKED",
            resource="/api/v1/auth/login",
            result="DENIED",
            risk_category="AUTHORIZATION",
            summary="Login attempted on deactivated/suspended account.",
            actor=user,
        )
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="User account is suspended.",
        )
    login_throttle_guard.record_success(email)
    return _issue_session(db, user, request.headers.get("user-agent"))


@router.post("/guest", response_model=TokenResponse, status_code=status.HTTP_201_CREATED)
def guest_session(
    payload: GuestSessionRequest,
    request: Request,
    db: Session = Depends(get_db),
):
    enforce_rate_limit(request, limit_override=20)
    guest_slug = uuid.uuid4().hex[:10]
    user = User(
        email=f"guest-{guest_slug}@guest.floodguard.local",
        full_name=payload.full_name.strip(),
        password_hash=hash_password(uuid.uuid4().hex),
        role=UserRole.CITIZEN,
        preferred_language=payload.preferred_language,
        is_guest=True,
        is_active=True,
    )
    db.add(user)
    db.flush()
    return _issue_session(db, user, request.headers.get("user-agent"))


@router.post("/refresh", response_model=TokenResponse)
def refresh_tokens(
    payload: RefreshRequest,
    request: Request,
    db: Session = Depends(get_db),
):
    token_hash = hash_token(payload.refresh_token)
    rt = db.scalar(select(RefreshToken).where(RefreshToken.token_hash == token_hash))
    now = datetime.now(timezone.utc)

    if not rt:
        raise HTTPException(status_code=status.HTTP_401_UNAUTHORIZED, detail="Invalid refresh token.")

    if rt.revoked_at is not None:
        # Refresh token reuse detected -> revoke entire family
        family_tokens = db.scalars(
            select(RefreshToken).where(RefreshToken.family_id == rt.family_id)
        ).all()
        for t in family_tokens:
            if t.revoked_at is None:
                t.revoked_at = now
        db.commit()
        record_security_event(
            db,
            action="REFRESH_REUSE_DETECTED",
            resource="/api/v1/auth/refresh",
            result="SESSION_FAMILY_REVOKED",
            risk_category="TOKEN_THEFT_REPLAY",
            summary=f"Revoked token family {str(rt.family_id)[:8]} due to refresh token reuse.",
        )
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Refresh token reuse detected. Session revoked.",
        )

    if rt.expires_at < now:
        rt.revoked_at = now
        db.commit()
        raise HTTPException(status_code=status.HTTP_401_UNAUTHORIZED, detail="Refresh token expired.")

    user = db.get(User, rt.user_id)
    if not user or not user.is_active:
        raise HTTPException(status_code=status.HTTP_401_UNAUTHORIZED, detail="Account unavailable.")

    raw_new, new_hash, new_exp = generate_refresh_token()
    new_rt = RefreshToken(
        user_id=user.id,
        token_hash=new_hash,
        family_id=rt.family_id,
        expires_at=new_exp,
        user_agent=request.headers.get("user-agent"),
    )
    db.add(new_rt)
    db.flush()

    rt.revoked_at = now
    rt.replaced_by_token_id = new_rt.id

    access_token, expires_in = create_access_token(
        subject=str(user.id),
        role=user.role.value,
        email=user.email,
    )
    db.commit()

    return TokenResponse(
        access_token=access_token,
        refresh_token=raw_new,
        expires_in=expires_in,
        user=UserResponse.model_validate(user),
    )


@router.post("/logout")
def logout(
    payload: LogoutRequest,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    now = datetime.now(timezone.utc)
    if payload.refresh_token:
        rt = db.scalar(
            select(RefreshToken).where(
                RefreshToken.token_hash == hash_token(payload.refresh_token),
                RefreshToken.user_id == current_user.id,
            )
        )
        if rt and rt.revoked_at is None:
            rt.revoked_at = now
    else:
        tokens = db.scalars(
            select(RefreshToken).where(
                RefreshToken.user_id == current_user.id,
                RefreshToken.revoked_at.is_(None),
            )
        ).all()
        for t in tokens:
            t.revoked_at = now
    db.commit()
    return {"logged_out": True}


@router.get("/me", response_model=UserResponse)
def get_me(current_user: User = Depends(get_current_user)):
    return UserResponse.model_validate(current_user)
