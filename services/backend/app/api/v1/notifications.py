import uuid

from fastapi import APIRouter, Depends, HTTPException
from sqlalchemy import or_, select
from sqlalchemy.orm import Session

from app.core.database import get_db
from app.core.dependencies import get_current_user, get_optional_user
from app.models import Notification, User, UserRole

router = APIRouter(prefix="/notifications", tags=["Notifications"])


@router.get("")
def list_notifications(
    current_user: User | None = Depends(get_optional_user),
    db: Session = Depends(get_db),
):
    stmt = select(Notification)
    if not current_user:
        stmt = stmt.where(Notification.recipient_scope == "all")
    elif current_user.role in {UserRole.OPERATOR, UserRole.ADMIN, UserRole.RESPONDER}:
        stmt = stmt.where(
            Notification.recipient_scope.in_(["all", "authority"])
            | (Notification.recipient_user_id == current_user.id)
        )
    else:
        stmt = stmt.where(
            or_(
                Notification.recipient_scope == "all",
                Notification.recipient_user_id == current_user.id,
                (Notification.recipient_scope == "citizen") & Notification.recipient_user_id.is_(None),
            )
        )
    rows = db.scalars(stmt.order_by(Notification.created_at.desc()).limit(60)).all()
    return [
        {
            "id": str(n.id),
            "recipient_scope": n.recipient_scope,
            "category": n.category,
            "severity": n.severity,
            "title": n.title,
            "message": n.message,
            "ward_id": str(n.ward_id) if n.ward_id else None,
            "incident_id": str(n.incident_id) if n.incident_id else None,
            "is_forecast_advisory": n.is_forecast_advisory,
            "read": n.is_read,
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
    if n.recipient_user_id and n.recipient_user_id != current_user.id and current_user.role not in {
        UserRole.OPERATOR,
        UserRole.ADMIN,
    }:
        raise HTTPException(status_code=403, detail="Not authorized.")
    n.is_read = True
    db.commit()
    return {"id": str(n.id), "read": True}


@router.post("/read-all")
def mark_all_read(
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    rows = db.scalars(
        select(Notification).where(
            (Notification.recipient_user_id == current_user.id)
            | (Notification.recipient_scope == "all")
        )
    ).all()
    for n in rows:
        n.is_read = True
    db.commit()
    return {"updated": len(rows)}
