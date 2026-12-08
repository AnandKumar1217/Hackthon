from fastapi import APIRouter, Depends
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.core.database import get_db
from app.core.dependencies import get_optional_user
from app.models import DataSource, HistoricalHotspot, Incident, ResponseEvent, Team, User, UserRole, Ward

router = APIRouter(prefix="/analytics", tags=["Analytics & Operations"])


@router.get("/overview")
def analytics_overview(
    _user: User | None = Depends(get_optional_user),
    db: Session = Depends(get_db),
):
    incidents = db.scalars(select(Incident).where(Incident.deleted_at.is_(None))).all()
    teams = db.scalars(select(Team)).all()
    wards = db.scalars(select(Ward)).all()

    by_severity = {
        "critical": sum(1 for i in incidents if i.severity == "critical"),
        "high": sum(1 for i in incidents if i.severity == "high"),
        "medium": sum(1 for i in incidents if i.severity == "medium"),
        "low": sum(1 for i in incidents if i.severity == "low"),
    }

    return {
        "total_incidents": len(incidents),
        "by_severity": by_severity,
        "unverified_count": sum(1 for i in incidents if i.status in {"REPORTED", "UNDER_REVIEW"}),
        "verified_count": sum(1 for i in incidents if i.status not in {"REPORTED", "REJECTED"}),
        "under_response_count": sum(
            1 for i in incidents if i.status in {"ASSIGNED", "RESPONSE_IN_PROGRESS"}
        ),
        "resolved_count": sum(1 for i in incidents if i.status in {"RESOLVED", "CLOSED"}),
        "active_teams": sum(1 for t in teams if t.status != "available"),
        "total_teams": len(teams),
        "ward_summary": [
            {
                "ward_id": str(w.id),
                "ward_name": w.name,
                "zone": w.zone,
                "vulnerability_index": w.vulnerability_index,
                "incident_count": sum(1 for i in incidents if i.ward_id == w.id),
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
def list_data_sources(db: Session = Depends(get_db)):
    rows = db.scalars(select(DataSource)).all()
    return [
        {
            "id": str(d.id),
            "code": d.code,
            "name": d.name,
            "provider": d.provider,
            "category": d.category,
            "connection_state": d.connection_state,
            "last_sync_label": d.last_sync_label,
            "coverage_note": d.coverage_note,
            "honesty_disclosure": d.honesty_disclosure,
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
    inc_refs = {i.id: i.reference_code for i in db.scalars(select(Incident)).all()}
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
