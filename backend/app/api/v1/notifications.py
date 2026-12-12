import uuid

from fastapi import APIRouter, Depends, HTTPException
from sqlalchemy import or_, select
from sqlalchemy.orm import Session

from app.core.database import get_db
from app.core.dependencies import get_current_user, get_optional_user
from app.models import Notification, NotificationRead, User, UserRole, Ward

router = APIRouter(prefix="/notifications", tags=["Notifications"])


def _visible_stmt(current_user: User | None):
    stmt = select(Notification)
    if not current_user:
        return stmt.where(Notification.recipient_scope == "all")
    if current_user.role in {UserRole.OPERATOR, UserRole.ADMIN, UserRole.RESPONDER}:
        return stmt.where(
            Notification.recipient_scope.in_(["all", "authority"])
            | (Notification.recipient_user_id == current_user.id)
        )
    return stmt.where(
        or_(
            Notification.recipient_scope == "all",
            Notification.recipient_user_id == current_user.id,
            (Notification.recipient_scope == "citizen") & Notification.recipient_user_id.is_(None),
        )
    )


def _is_eligible_recipient(n: Notification, user: User) -> bool:
    if n.recipient_user_id is not None:
        return n.recipient_user_id == user.id
    if n.recipient_scope == "all":
        return True
    if n.recipient_scope == "authority":
        return user.role in {UserRole.OPERATOR, UserRole.ADMIN, UserRole.RESPONDER}
    if n.recipient_scope == "citizen":
        return user.role == UserRole.CITIZEN
    return False


@router.get("")
def list_notifications(
    current_user: User | None = Depends(get_optional_user),
    db: Session = Depends(get_db),
):
    rows = db.scalars(_visible_stmt(current_user).order_by(Notification.created_at.desc()).limit(60)).all()
    read_ids: set[uuid.UUID] = set()
    if current_user and rows:
        read_ids = set(
            db.scalars(
                select(NotificationRead.notification_id).where(
                    NotificationRead.user_id == current_user.id,
                    NotificationRead.notification_id.in_([n.id for n in rows]),
                )
            ).all()
        )
    ward_ids = {n.ward_id for n in rows if n.ward_id}
    ward_names = (
        {w.id: w.name for w in db.scalars(select(Ward).where(Ward.id.in_(ward_ids))).all()}
        if ward_ids
        else {}
    )
    return [
        {
            "id": str(n.id),
            "recipient_scope": n.recipient_scope,
            "category": n.category,
            "severity": n.severity,
            "title": n.title,
            "message": n.message,
            "ward_id": str(n.ward_id) if n.ward_id else None,
            "ward_name": ward_names.get(n.ward_id, "Bengaluru City") if n.ward_id else "Bengaluru City",
            "incident_id": str(n.incident_id) if n.incident_id else None,
            "is_forecast_advisory": n.is_forecast_advisory,
            "read": (n.id in read_ids) if current_user else False,
            "created_at": n.created_at.isoformat(),
        }
        for n in rows
    ]


@router.post("/{notification_id}/read")
def mark_notification_read(
    notification_id: uuid.UUID,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    n = db.get(Notification, notification_id)
    if not n:
        raise HTTPException(status_code=404, detail="Notification not found.")
    if not _is_eligible_recipient(n, current_user):
        raise HTTPException(status_code=403, detail="Not authorized to modify this notification.")

    existing = db.scalar(
        select(NotificationRead).where(
            NotificationRead.notification_id == n.id,
            NotificationRead.user_id == current_user.id,
        )
    )
    if not existing:
        db.add(NotificationRead(notification_id=n.id, user_id=current_user.id))
        db.commit()
    return {"id": str(n.id), "read": True}


@router.post("/read-all")
def mark_all_read(
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    rows = db.scalars(_visible_stmt(current_user)).all()
    if not rows:
        return {"updated": 0}
    already_read = set(
        db.scalars(
            select(NotificationRead.notification_id).where(
                NotificationRead.user_id == current_user.id,
                NotificationRead.notification_id.in_([n.id for n in rows]),
            )
        ).all()
    )
    added = 0
    for n in rows:
        if n.id not in already_read:
            db.add(NotificationRead(notification_id=n.id, user_id=current_user.id))
            added += 1
    db.commit()
    return {"updated": added}
