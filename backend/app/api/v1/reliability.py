"""
Phase 23 SRE Reliability, Queue Watchdog, Storage Orphan Audit & Backup Drill Router.
Mounted at /api/v1/reliability/*.
"""
from fastapi import APIRouter, Depends, Query
from pydantic import BaseModel
from sqlalchemy.orm import Session

from app.core.database import get_db
from app.core.dependencies import require_roles
from app.models import AuditLog, User, UserRole
from app.reliability.recovery import (
    compute_truthful_reliability_overview,
    recover_failed_or_stuck_ai_jobs,
    scan_storage_orphans,
)

router = APIRouter(prefix="/reliability", tags=["Phase 23 SRE Reliability & Recovery"])


@router.get("/overview")
def get_reliability_overview(
    _actor: User = Depends(require_roles(UserRole.OPERATOR, UserRole.ADMIN)),
    db: Session = Depends(get_db),
):
    return compute_truthful_reliability_overview(db)


@router.post("/ai-queue/recover")
def trigger_ai_queue_recovery(
    stuck_after_minutes: int = Query(default=15, ge=1, le=240),
    retry_failed: bool = Query(default=True),
    actor: User = Depends(require_roles(UserRole.OPERATOR, UserRole.ADMIN)),
    db: Session = Depends(get_db),
):
    return recover_failed_or_stuck_ai_jobs(
        db,
        stuck_after_minutes=stuck_after_minutes,
        retry_failed=retry_failed,
        actor=actor,
    )


@router.get("/storage/orphans")
def get_storage_orphan_scan(
    _actor: User = Depends(require_roles(UserRole.ADMIN)),
    db: Session = Depends(get_db),
):
    return scan_storage_orphans(db)


class BackupDrillRecordBody(BaseModel):
    backup_bytes: int
    rto_seconds: float
    verified_tables: list[str]
    notes: str = "Automated isolated pg_dump/psql restore drill passed."


@router.post("/backup-drill/record")
def record_verified_backup_drill(
    payload: BackupDrillRecordBody,
    admin: User = Depends(require_roles(UserRole.ADMIN)),
    db: Session = Depends(get_db),
):
    entry = AuditLog(
        actor_user_id=admin.id,
        actor_name=admin.full_name,
        actor_role=admin.role.value,
        action="BACKUP_DRILL_VERIFIED",
        target_id="postgresql_backup_restore",
        details=(
            f"Verified isolated restore ({payload.backup_bytes} bytes, RTO {payload.rto_seconds}s) "
            f"across {len(payload.verified_tables)} tables. {payload.notes}"
        ),
    )
    db.add(entry)
    db.commit()
    return {"status": "RECORDED", "audit_id": str(entry.id), "timestamp": entry.created_at.isoformat()}
