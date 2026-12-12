import uuid

from fastapi import APIRouter, Depends, HTTPException, Query, status
from fastapi.responses import Response
from sqlalchemy import func, select
from sqlalchemy.orm import Session

from app.analytics_engine.impact_analytics import (
    compute_city_situation_analytics,
    compute_preventive_planning_insights,
    compute_public_transparency_summary,
    compute_rainfall_flood_trends,
    compute_response_performance_analytics,
    compute_ward_flood_intelligence,
    export_analytics_csv,
)
from app.core.config import get_settings
from app.core.database import check_db_health, get_db
from app.core.dependencies import get_optional_user, require_roles
from app.core.logging import metrics_tracker
from app.core.storage import check_storage_health
from app.services.historical_memory import compute_historical_flood_memory
from app.models import (
    AIAssessment,
    AIModelRegistry,
    AIPipelineRun,
    Assignment,
    AuditLog,
    CitizenReport,
    DataSource,
    DuplicateSuggestion,
    HistoricalHotspot,
    Incident,
    IncidentEvidence,
    IncidentReport,
    MediaAsset,
    Notification,
    NotificationRead,
    OfficialComplaint,
    ResponseEvent,
    RiskAssessment,
    SimulationJob,
    Team,
    User,
    UserRole,
    Ward,
)
from app.services.ws_manager import ws_manager

router = APIRouter(prefix="/analytics", tags=["Analytics & Operations"])


@router.get("/overview")
def analytics_overview(
    _user: User | None = Depends(get_optional_user),
    db: Session = Depends(get_db),
):
    sev_rows = db.execute(
        select(Incident.severity, func.count()).where(Incident.deleted_at.is_(None)).group_by(Incident.severity)
    ).all()
    sev_map = {str(s): int(c) for s, c in sev_rows}
    st_rows = db.execute(
        select(Incident.status, func.count()).where(Incident.deleted_at.is_(None)).group_by(Incident.status)
    ).all()
    st_map = {str(s): int(c) for s, c in st_rows}
    ward_counts = {
        wid: int(c)
        for wid, c in db.execute(
            select(Incident.ward_id, func.count()).where(Incident.deleted_at.is_(None)).group_by(Incident.ward_id)
        ).all()
    }
    wards = db.scalars(select(Ward)).all()
    total_teams = db.scalar(select(func.count()).select_from(Team)) or 0
    active_teams = db.scalar(select(func.count()).select_from(Team).where(Team.status != "available")) or 0

    return {
        "total_incidents": sum(st_map.values()),
        "by_severity": {
            "critical": sev_map.get("critical", 0),
            "high": sev_map.get("high", 0),
            "medium": sev_map.get("medium", 0),
            "low": sev_map.get("low", 0),
        },
        "unverified_count": st_map.get("REPORTED", 0) + st_map.get("UNDER_REVIEW", 0),
        "verified_count": sum(c for k, c in st_map.items() if k not in {"REPORTED", "UNDER_REVIEW", "REJECTED"}),
        "under_response_count": st_map.get("ASSIGNED", 0) + st_map.get("RESPONSE_IN_PROGRESS", 0),
        "resolved_count": st_map.get("RESOLVED", 0) + st_map.get("CLOSED", 0),
        "active_teams": int(active_teams),
        "total_teams": int(total_teams),
        "ward_summary": [
            {
                "ward_id": str(w.id),
                "ward_name": w.name,
                "zone": w.zone,
                "vulnerability_index": w.vulnerability_index,
                "incident_count": ward_counts.get(w.id, 0),
            }
            for w in wards
        ],
    }


@router.get("/hotspots")
def list_hotspots(db: Session = Depends(get_db)):
    rows = db.scalars(select(HistoricalHotspot)).all()
    wards_by_id = {w.id: w for w in db.scalars(select(Ward)).all()}
    return [
        {
            "id": str(h.id),
            "code": h.code,
            "name": h.name,
            "ward_id": str(h.ward_id),
            "ward_name": wards_by_id[h.ward_id].name if h.ward_id in wards_by_id else "Bengaluru",
            "latitude": h.latitude,
            "longitude": h.longitude,
            "map_x": h.map_x,
            "map_y": h.map_y,
            "events_last_5_years": h.events_last_5_years,
            "avg_peak_depth_cm": h.avg_peak_depth_cm,
            "primary_cause": h.primary_cause,
            "recommended_mitigation": h.recommended_mitigation,
            "risk_tier": h.risk_tier,
        }
        for h in rows
    ]


@router.get("/data-sources")
def list_data_sources(
    user: User | None = Depends(get_optional_user),
    db: Session = Depends(get_db),
):
    is_authority = bool(user and user.role in {UserRole.RESPONDER, UserRole.OPERATOR, UserRole.ADMIN})
    rows = db.scalars(select(DataSource).order_by(DataSource.name)).all()
    return [
        {
            "id": str(d.id),
            "code": d.code,
            "name": d.name,
            "provider": d.provider,
            "category": d.category,
            "source_url": d.source_url,
            "api_endpoint": d.api_endpoint if is_authority else None,
            "licence": d.licence,
            "access_method": d.access_method,
            "coverage_area": d.coverage_area,
            "update_frequency": d.update_frequency,
            "connection_state": d.connection_state,
            "last_sync_label": d.last_sync_label,
            "last_successful_sync_at": d.last_successful_sync_at.isoformat() if d.last_successful_sync_at else None,
            "last_attempted_sync_at": d.last_attempted_sync_at.isoformat() if d.last_attempted_sync_at else None,
            "data_freshness": d.data_freshness,
            "coverage_note": d.coverage_note,
            "honesty_disclosure": d.honesty_disclosure,
            "error_details": d.error_details if is_authority else ("Source currently degraded." if d.error_details else None),
            "is_enabled": d.is_enabled,
        }
        for d in rows
    ]


@router.get("/events")
def list_recent_events(
    _user: User | None = Depends(get_optional_user),
    db: Session = Depends(get_db),
):
    stmt = select(ResponseEvent)
    if not _user or _user.role not in {UserRole.RESPONDER, UserRole.OPERATOR, UserRole.ADMIN}:
        stmt = stmt.where(ResponseEvent.is_public_to_citizen.is_(True))
    rows = db.scalars(stmt.order_by(ResponseEvent.created_at.desc()).limit(100)).all()
    inc_ids = {e.incident_id for e in rows}
    inc_refs = (
        dict(db.execute(select(Incident.id, Incident.reference_code).where(Incident.id.in_(inc_ids))).all())
        if inc_ids
        else {}
    )
    return [
        {
            "id": str(e.id),
            "incident_id": str(e.incident_id),
            "incident_reference_code": inc_refs.get(e.incident_id),
            "report_id": str(e.report_id) if e.report_id else None,
            "timestamp": e.created_at.isoformat(),
            "actor_name": e.actor_name,
            "actor_role": e.actor_role,
            "event_type": e.event_type,
            "title": e.title,
            "description": e.description,
            "is_public_to_citizen": e.is_public_to_citizen,
        }
        for e in rows
    ]


@router.get("/system-health")
def system_health_observability(
    _admin_or_op: User = Depends(require_roles(UserRole.OPERATOR, UserRole.ADMIN)),
    db: Session = Depends(get_db),
):
    """Operator/Admin-only internal monitoring & observability overview (no secrets exposed)."""
    db_h = check_db_health()
    storage_h = check_storage_health()
    api_metrics = metrics_tracker.snapshot()

    ai_runs = db.scalar(select(func.count()).select_from(AIPipelineRun)) or 0
    ai_failed = (
        db.scalar(select(func.count()).select_from(AIPipelineRun).where(AIPipelineRun.overall_status == "failed"))
        or 0
    )
    ai_avg_latency = db.scalar(select(func.avg(AIPipelineRun.total_latency_ms))) or 0.0
    sim_jobs = db.scalar(select(func.count()).select_from(SimulationJob)) or 0
    sim_failed = (
        db.scalar(select(func.count()).select_from(SimulationJob).where(SimulationJob.status == "failed"))
        or 0
    )
    ds_rows = db.scalars(select(DataSource)).all()

    return {
        "database": db_h,
        "storage": storage_h,
        "websocket": {"active_connections": len(ws_manager._clients)},
        "api": api_metrics,
        "background_jobs": {
            "ai_runs_total": int(ai_runs),
            "ai_runs_failed": int(ai_failed),
            "ai_avg_latency_ms": round(float(ai_avg_latency), 2),
            "simulation_jobs_total": int(sim_jobs),
            "simulation_jobs_failed": int(sim_failed),
        },
        "external_sources": {
            "total": len(ds_rows),
            "connected": sum(1 for d in ds_rows if d.connection_state == "CONNECTED"),
            "degraded_or_stale": sum(1 for d in ds_rows if d.connection_state in {"DEGRADED", "STALE", "ERROR"}),
            "not_connected": sum(1 for d in ds_rows if d.connection_state in {"NOT_CONNECTED", "DISCONNECTED_NOT_INTEGRATED"}),
        },
    }


@router.post("/reset-demo")
def reset_demonstration_dataset(
    admin: User = Depends(require_roles(UserRole.ADMIN)),
    db: Session = Depends(get_db),
):
    """Admin-only, non-production reset restoring canonical seeded demonstration scenarios cleanly."""
    if get_settings().ENVIRONMENT.lower() == "production":
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Demonstration dataset reset is strictly disabled in production environments.",
        )

    from app.models import Department, SourceObservation, UserConsent
    from app.services.seed_service import seed_bengaluru_demo_data

    # Preserve ADMIN sessions while clearing operational and demo tables cleanly
    for admin_u in db.scalars(select(User).where(User.role == UserRole.ADMIN)).all():
        admin_u.ward_id = None
        admin_u.department_id = None
    db.flush()

    for tbl in (
        NotificationRead,
        Notification,
        OfficialComplaint,
        ResponseEvent,
        Assignment,
        DuplicateSuggestion,
        AIPipelineRun,
        AIAssessment,
        RiskAssessment,
        IncidentEvidence,
        IncidentReport,
        MediaAsset,
        CitizenReport,
        Incident,
        HistoricalHotspot,
        SourceObservation,
        DataSource,
        Team,
        UserConsent,
    ):
        db.query(tbl).delete(synchronize_session=False)

    db.query(User).filter(User.role != UserRole.ADMIN).delete(synchronize_session=False)
    db.query(Department).delete(synchronize_session=False)
    db.query(Ward).delete(synchronize_session=False)
    db.commit()

    res = seed_bengaluru_demo_data(db)
    db.add(
        AuditLog(
            actor_user_id=admin.id,
            actor_name=admin.full_name,
            actor_role=admin.role.value,
            action="DEMO_DATASET_RESET",
            target_id="bengaluru_demo",
            details="Administrator reset synthetic Bengaluru demonstration dataset.",
        )
    )
    db.commit()
    return {"status": "reset_complete", "seed": res}


@router.get("/historical-memory")
def get_historical_flood_memory(db: Session = Depends(get_db)):
    return compute_historical_flood_memory(db)


@router.get("/city-situation")
def get_city_situation_analytics(
    ward_id: uuid.UUID | None = None,
    category: str | None = None,
    severity: str | None = None,
    status_filter: str | None = Query(default=None, alias="status"),
    department_code: str | None = None,
    compare_previous_days: int = Query(default=7, ge=1, le=90),
    _user: User = Depends(require_roles(UserRole.RESPONDER, UserRole.OPERATOR, UserRole.ADMIN)),
    db: Session = Depends(get_db),
):
    return compute_city_situation_analytics(
        db,
        ward_id=ward_id,
        category=category,
        severity=severity,
        status_filter=status_filter,
        department_code=department_code,
        compare_previous_days=compare_previous_days,
    )


@router.get("/ward-intelligence")
def get_ward_intelligence_analytics(
    zone: str | None = None,
    _user: User = Depends(require_roles(UserRole.RESPONDER, UserRole.OPERATOR, UserRole.ADMIN)),
    db: Session = Depends(get_db),
):
    return compute_ward_flood_intelligence(db, zone=zone)


@router.get("/response-performance")
def get_response_performance(
    _user: User = Depends(require_roles(UserRole.RESPONDER, UserRole.OPERATOR, UserRole.ADMIN)),
    db: Session = Depends(get_db),
):
    return compute_response_performance_analytics(db)


@router.get("/rainfall-trends")
def get_rainfall_trends(
    hours: int = Query(default=48, ge=6, le=336),
    _user: User = Depends(require_roles(UserRole.RESPONDER, UserRole.OPERATOR, UserRole.ADMIN)),
    db: Session = Depends(get_db),
):
    return compute_rainfall_flood_trends(db, hours=hours)


@router.get("/preventive-insights")
def get_preventive_insights(
    _user: User = Depends(require_roles(UserRole.RESPONDER, UserRole.OPERATOR, UserRole.ADMIN)),
    db: Session = Depends(get_db),
):
    return compute_preventive_planning_insights(db)


@router.get("/public-summary")
def get_public_transparency_analytics(db: Session = Depends(get_db)):
    return compute_public_transparency_summary(db)


@router.get("/export")
def export_analytics_dataset(
    dataset: str = Query(default="ward_summary", pattern="^(ward_summary|response_performance|data_quality)$"),
    actor: User = Depends(require_roles(UserRole.OPERATOR, UserRole.ADMIN)),
    db: Session = Depends(get_db),
):
    try:
        filename, csv_text = export_analytics_csv(db, dataset=dataset, actor=actor)
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc))
    return Response(
        content=csv_text,
        media_type="text/csv; charset=utf-8",
        headers={"Content-Disposition": f'attachment; filename="{filename}"'},
    )
