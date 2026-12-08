import uuid

from fastapi import APIRouter, Depends, HTTPException, status
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.core.database import get_db
from app.core.dependencies import get_current_user, require_roles
from app.models import AuditLog, User, UserRole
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
    current_user: User = Depends(require_roles(UserRole.OPERATOR, UserRole.ADMIN)),
    db: Session = Depends(get_db),
):
    users = db.scalars(select(User).order_by(User.created_at.desc())).all()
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
