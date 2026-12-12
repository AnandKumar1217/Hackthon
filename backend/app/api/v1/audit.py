from fastapi import APIRouter, Depends, Query
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.core.database import get_db
from app.core.dependencies import require_roles
from app.models import AuditLog, User, UserRole

router = APIRouter(prefix="/audit", tags=["Audit Logs"])


@router.get("")
def list_audit_logs(
    q: str | None = None,
    limit: int = Query(default=100, ge=1, le=500),
    _user: User = Depends(require_roles(UserRole.OPERATOR, UserRole.ADMIN)),
    db: Session = Depends(get_db),
):
    stmt = select(AuditLog)
    if q:
        like = f"%{q.strip()}%"
        stmt = stmt.where(
            AuditLog.action.ilike(like)
            | AuditLog.actor_name.ilike(like)
            | AuditLog.target_id.ilike(like)
            | AuditLog.details.ilike(like)
        )
    rows = db.scalars(stmt.order_by(AuditLog.created_at.desc()).limit(limit)).all()
    return [
        {
            "id": str(a.id),
            "timestamp": a.created_at.isoformat(),
            "actor_name": a.actor_name,
            "actor_role": a.actor_role,
            "action": a.action,
            "target_id": a.target_id,
            "details": a.details,
        }
        for a in rows
    ]
