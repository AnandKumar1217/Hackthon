from datetime import datetime, timezone
import uuid

from fastapi import APIRouter, Depends, HTTPException, Query, status
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.core.database import get_db
from app.core.dependencies import get_current_user, require_roles
from app.models import AuditLog, CitizenReport, RefreshToken, User, UserConsent, UserRole
from app.schemas import AdminUpdateUserRequest, UpdateProfileRequest, UserResponse

router = APIRouter(prefix="/users", tags=["Users & RBAC"])


@router.get("/me", response_model=UserResponse)
def read_profile(current_user: User = Depends(get_current_user)):
    return UserResponse.model_validate(current_user)


@router.patch("/me", response_model=UserResponse)
def update_profile(
    payload: UpdateProfileRequest,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    if payload.full_name is not None:
        current_user.full_name = payload.full_name.strip()
    if payload.phone is not None:
        current_user.phone = payload.phone.strip()
    if payload.ward_id is not None:
        current_user.ward_id = payload.ward_id
    if payload.preferred_language is not None:
        current_user.preferred_language = payload.preferred_language
    db.commit()
    db.refresh(current_user)
    return UserResponse.model_validate(current_user)


@router.get("", response_model=list[UserResponse])
def list_users(
    limit: int = Query(default=100, ge=1, le=200),
    offset: int = Query(default=0, ge=0),
    current_user: User = Depends(require_roles(UserRole.OPERATOR, UserRole.ADMIN)),
    db: Session = Depends(get_db),
):
    """Admins can inspect all paginated accounts; Operators see authority roster only (no citizen PII)."""
    stmt = select(User)
    if current_user.role != UserRole.ADMIN:
        stmt = stmt.where(User.role != UserRole.CITIZEN)
    users = db.scalars(stmt.order_by(User.created_at.desc()).limit(limit).offset(offset)).all()
    return [UserResponse.model_validate(u) for u in users]


@router.patch("/{user_id}", response_model=UserResponse)
def admin_update_user(
    user_id: uuid.UUID,
    payload: AdminUpdateUserRequest,
    admin: User = Depends(require_roles(UserRole.ADMIN)),
    db: Session = Depends(get_db),
):
    target = db.get(User, user_id)
    if not target:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="User not found.")

    if payload.role is not None:
        target.role = UserRole(payload.role)
    if payload.is_active is not None:
        target.is_active = payload.is_active
    if payload.assigned_zones is not None:
        target.assigned_zones = payload.assigned_zones

    db.add(
        AuditLog(
            actor_user_id=admin.id,
            actor_name=admin.full_name,
            actor_role=admin.role.value,
            action="USER_UPDATED",
            target_id=str(target.id),
            details=f"Updated user {target.email}: role={target.role.value}, active={target.is_active}",
        )
    )
    db.commit()
    db.refresh(target)
    return UserResponse.model_validate(target)


@router.delete("/me/data")
def request_personal_data_erasure(
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    """
    Privacy retention & user-triggered anonymization workflow:
    Revokes active refresh tokens, records consent withdrawal, scrubs PII fields from user & reports,
    and preserves anonymized incident metrics without erasing official response audit trails.
    """
    if current_user.role in {UserRole.ADMIN, UserRole.OPERATOR, UserRole.RESPONDER}:
        raise HTTPException(
            status_code=400,
            detail="Privileged authority accounts must be deactivated through an administrator.",
        )

    now = datetime.now(timezone.utc)
    for rt in db.scalars(select(RefreshToken).where(RefreshToken.user_id == current_user.id)).all():
        rt.revoked_at = now
    for consent in db.scalars(select(UserConsent).where(UserConsent.user_id == current_user.id)).all():
        consent.granted = False
    for rep in db.scalars(select(CitizenReport).where(CitizenReport.reporter_user_id == current_user.id)).all():
        rep.reporter_display_name = "Anonymized Reporter"
        rep.address_label = "Redacted Street Details"

    anon_email = f"erased-{str(current_user.id)[:8]}@anonymized.local"
    current_user.email = anon_email
    current_user.phone = None
    current_user.full_name = "Anonymized Citizen"
    current_user.is_active = False

    db.add(
        AuditLog(
            actor_user_id=current_user.id,
            actor_name="Citizen Privacy Request",
            actor_role=current_user.role.value,
            action="USER_DATA_ANONYMIZED",
            target_id=str(current_user.id),
            details="User triggered personal data anonymization & session revocation.",
        )
    )
    db.commit()
    return {
        "status": "anonymized",
        "message": "Personal profile PII scrubbed, tokens revoked, and consent withdrawn.",
    }
