"""
Phase 23 Queue Recovery, Orphan Storage Detection, Backup Verification State & Truthful Health Matrix.
Uses strict honest states: HEALTHY, DEGRADED, UNAVAILABLE, STALE, RECOVERING, NOT_CONFIGURED.
"""
from datetime import datetime, timedelta, timezone
from pathlib import Path
from typing import Any
import uuid

from sqlalchemy import desc, select
from sqlalchemy.orm import Session

from app.core.config import get_settings
from app.core.database import check_db_health
from app.core.storage import check_storage_health, get_storage_backend
from app.intelligence.pipeline import run_intelligence_pipeline_sync
from app.models import (
    AIPipelineRun,
    AuditLog,
    DataSource,
    IntegrationOutboxEvent,
    MediaAsset,
    SecurityIncident,
    User,
)
from app.reliability.slo import get_slo_status_summary
from app.services.ws_manager import ws_manager


def recover_failed_or_stuck_ai_jobs(
    db: Session,
    *,
    stuck_after_minutes: int = 15,
    retry_failed: bool = True,
    max_retries: int = 10,
    actor: User | None = None,
) -> dict[str, Any]:
    """Detect stuck 'running' AI pipeline runs and optionally retry recoverable failed runs cleanly."""
    now = datetime.now(timezone.utc)
    cutoff = now - timedelta(minutes=stuck_after_minutes)

    stuck_rows = db.scalars(select(AIPipelineRun).where(AIPipelineRun.overall_status == "running")).all()
    marked_stuck = 0
    for r in stuck_rows:
        st = r.started_at if r.started_at.tzinfo else r.started_at.replace(tzinfo=timezone.utc)
        if st < cutoff:
            r.overall_status = "failed"
            r.error_message = f"Marked failed by stuck-job recovery watchdog (> {stuck_after_minutes}m without completion)."
            r.completed_at = now
            marked_stuck += 1
    if marked_stuck:
        db.commit()

    retried = 0
    succeeded = 0
    still_failed = 0
    if retry_failed:
        failed_rows = db.scalars(
            select(AIPipelineRun)
            .where(AIPipelineRun.overall_status == "failed")
            .order_by(desc(AIPipelineRun.started_at))
            .limit(max_retries)
        ).all()
        seen_reports: set[uuid.UUID] = set()
        for fr in failed_rows:
            if fr.report_id in seen_reports:
                continue
            seen_reports.add(fr.report_id)
            retried += 1
            try:
                new_run = run_intelligence_pipeline_sync(db, report_id=fr.report_id)
                if new_run.overall_status == "completed":
                    succeeded += 1
                else:
                    still_failed += 1
            except Exception:
                still_failed += 1

    if actor:
        db.add(
            AuditLog(
                actor_user_id=actor.id,
                actor_name=actor.full_name,
                actor_role=actor.role.value,
                action="AI_QUEUE_RECOVERY_EXECUTED",
                target_id="ai_pipeline_runs",
                details=f"Watchdog: marked_stuck={marked_stuck}, retried={retried}, succeeded={succeeded}, failed={still_failed}.",
            )
        )
        db.commit()

    return {
        "executed_at": now.isoformat(),
        "marked_stuck_count": marked_stuck,
        "retried_reports_count": retried,
        "recovered_succeeded": succeeded,
        "still_failed": still_failed,
    }


def scan_storage_orphans(db: Session) -> dict[str, Any]:
    """Compare files on disk inside LocalMediaStorage against MediaAsset rows without deleting."""
    storage_health = check_storage_health()
    if not storage_health.get("ready"):
        return {"status": "UNAVAILABLE", "orphan_count": 0, "orphan_keys": [], "referenced_count": 0}

    backend = get_storage_backend()
    base_path: Path | None = getattr(backend, "base_path", None)
    if base_path is None or not base_path.exists():
        return {"status": "NOT_CONFIGURED", "orphan_count": 0, "orphan_keys": [], "referenced_count": 0}

    referenced: set[str] = set()
    for a in db.scalars(select(MediaAsset)).all():
        if a.storage_key:
            referenced.add(a.storage_key.replace("\\", "/"))
        if a.anonymized_storage_key:
            referenced.add(a.anonymized_storage_key.replace("\\", "/"))

    on_disk: list[str] = []
    for p in base_path.rglob("*"):
        if p.is_file():
            rel = p.relative_to(base_path).as_posix()
            if rel != ".healthcheck":
                on_disk.append(rel)

    orphans = sorted(k for k in on_disk if k not in referenced)
    return {
        "status": "HEALTHY" if not orphans else "DEGRADED",
        "files_on_disk": len(on_disk),
        "referenced_count": len(referenced),
        "orphan_count": len(orphans),
        "orphan_keys_sample": orphans[:20],
        "note": "Read-only scan; never auto-deletes evidence without retention evaluation & zero LegalHold.",
    }


def compute_truthful_reliability_overview(db: Session) -> dict[str, Any]:
    now = datetime.now(timezone.utc)
    settings = get_settings()
    db_h = check_db_health()
    st_h = check_storage_health()
    runs = db.scalars(select(AIPipelineRun).order_by(desc(AIPipelineRun.started_at)).limit(200)).all()
    outbox_failed = db.scalars(
        select(IntegrationOutboxEvent).where(IntegrationOutboxEvent.delivery_status.in_(["FAILED_RETRYABLE", "DEAD_LETTER"]))
    ).all()
    sources = db.scalars(select(DataSource)).all()
    backup_audits = db.scalars(
        select(AuditLog).where(AuditLog.action == "BACKUP_DRILL_VERIFIED").order_by(desc(AuditLog.created_at)).limit(1)
    ).all()
    last_backup = backup_audits[0] if backup_audits else None

    failed_ai = sum(1 for r in runs if r.overall_status == "failed")
    running_ai = sum(1 for r in runs if r.overall_status == "running")
    stuck_ai = sum(
        1
        for r in runs
        if r.overall_status == "running"
        and ((now - (r.started_at if r.started_at.tzinfo else r.started_at.replace(tzinfo=timezone.utc))).total_seconds() > 900)
    )

    redis_state = "NOT_CONFIGURED" if not settings.REDIS_URL.strip() else "CONFIGURED_NOT_PROBED"
    ai_state = "DEGRADED" if (failed_ai > 0 or stuck_ai > 0) else "HEALTHY"
    ext_connected = sum(1 for d in sources if d.connection_state == "CONNECTED")
    ext_degraded = sum(1 for d in sources if d.connection_state in {"DEGRADED", "STALE", "ERROR"})
    ext_state = "DEGRADED" if ext_degraded > 0 else ("HEALTHY" if ext_connected > 0 else "NOT_CONFIGURED")

    open_sec = len(db.scalars(select(SecurityIncident).where(SecurityIncident.status != "CLOSED")).all())

    subsystem_states = {
        "database": "HEALTHY" if db_h.get("connected") else "UNAVAILABLE",
        "postgis": "HEALTHY" if db_h.get("postgis_enabled") else "DEGRADED",
        "storage": "HEALTHY" if st_h.get("ready") else "UNAVAILABLE",
        "ai_queue": ai_state,
        "external_integrations": ext_state,
        "redis_queue": redis_state,
        "backup_verification": "HEALTHY" if last_backup else "NOT_CONFIGURED",
        "overall_degraded_mode": (not db_h.get("connected")) or (not st_h.get("ready")) or ai_state == "DEGRADED",
    }

    return {
        "generated_at": now.isoformat(),
        "allowed_health_states": ["HEALTHY", "DEGRADED", "UNAVAILABLE", "STALE", "RECOVERING", "NOT_CONFIGURED"],
        "subsystem_states": subsystem_states,
        "database": db_h,
        "storage": st_h,
        "orphan_scan": scan_storage_orphans(db),
        "queue_health": {
            "ai_recent_runs": len(runs),
            "ai_running": running_ai,
            "ai_stuck_over_15m": stuck_ai,
            "ai_failed_recoverable": failed_ai,
            "integration_outbox_failed_or_dlq": len(outbox_failed),
        },
        "websocket_connections": ws_manager.active_connections_count(),
        "external_sources_summary": {
            "total": len(sources),
            "connected": ext_connected,
            "degraded_or_stale": ext_degraded,
        },
        "open_security_incidents": open_sec,
        "last_recovery_drill": {
            "recorded": bool(last_backup),
            "status": "VERIFIED" if last_backup else "NO_DRILL_LOGGED_IN_CURRENT_DB",
            "timestamp": last_backup.created_at.isoformat() if last_backup else None,
            "details": last_backup.details if last_backup else "Run `python -m app.tests.verify_backup_restore` or log verified drill.",
        },
        "deployment_config": {
            "environment": settings.ENVIRONMENT,
            "ha_warning": "Single-node Uvicorn/PostgreSQL container config active unless horizontally scaled.",
        },
        **get_slo_status_summary(),
    }
