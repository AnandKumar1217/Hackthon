from datetime import datetime, timezone
import uuid

from fastapi import APIRouter, Depends, HTTPException, Query, status
from sqlalchemy import func, select, text
from sqlalchemy.orm import Session

from app.core.database import get_db, has_postgis
from app.core.dependencies import get_current_user, get_optional_user, require_roles
from app.models import (
    AIAssessment,
    Assignment,
    CitizenReport,
    Incident,
    IncidentEvidence,
    IncidentReport,
    MediaAsset,
    Notification,
    ResponseEvent,
    RiskAssessment,
    Team,
    User,
    UserRole,
    Ward,
)
from app.schemas import (
    IncidentAssignRequest,
    IncidentCreateRequest,
    IncidentEventCreateRequest,
    IncidentMergeRequest,
    IncidentPatchRequest,
    IncidentReviewRequest,
    IncidentSplitRequest,
    PriorityEvaluateRequest,
    ReasonRequest,
)
from app.services.incident_service import (
    CATEGORY_DEFAULT_DEPT,
    build_initial_assessments,
    fuzz_public_coordinate,
    haversine_meters,
    merge_incidents_tx,
    next_reference_code,
    record_event_and_audit,
    review_incident_tx,
    split_incident_tx,
    transition_status_tx,
)
from app.services.priority_engine import compute_fpi_deterministic
from app.services.ws_manager import ws_manager

router = APIRouter(prefix="/incidents", tags=["Incidents"])


def serialize_incident(db: Session, inc: Incident, *, is_authority: bool) -> dict:
    ward = db.get(Ward, inc.ward_id)
    links = db.scalars(select(IncidentReport).where(IncidentReport.incident_id == inc.id)).all()
    linked_report_ids = [str(l.report_id) for l in links]

    evidence_rows = db.scalars(
        select(IncidentEvidence).where(IncidentEvidence.incident_id == inc.id)
    ).all()
    evidence_out = []
    for ev in evidence_rows:
        asset = db.get(MediaAsset, ev.media_asset_id) if ev.media_asset_id else None
        evidence_out.append(
            {
                "id": str(ev.id),
                "type": ev.evidence_type,
                "url": (
                    asset.inline_data_uri
                    or (f"/api/v1/media/{asset.id}" if asset.storage_key else None)
                )
                if asset
                else None,
                "caption": ev.caption,
                "transcript": ev.transcript,
                "captured_at": ev.created_at.isoformat(),
                "is_simulated_asset": asset.is_simulated_asset if asset else True,
            }
        )

    latest_ai = db.scalar(
        select(AIAssessment)
        .where(AIAssessment.incident_id == inc.id)
        .order_by(AIAssessment.version_number.desc())
    )
    latest_risk = db.scalar(
        select(RiskAssessment)
        .where(RiskAssessment.incident_id == inc.id)
        .order_by(RiskAssessment.version_number.desc())
    )
    active_assignments = db.scalars(
        select(Assignment).where(
            Assignment.incident_id == inc.id, Assignment.status == "active"
        )
    ).all()

    return {
        "id": str(inc.id),
        "reference_code": inc.reference_code,
        "title": inc.title,
        "summary": inc.summary,
        "category": inc.category,
        "severity": inc.severity,
        "status": inc.status,
        "ward_id": str(inc.ward_id),
        "ward_code": ward.code if ward else None,
        "ward_name": ward.name if ward else "Bengaluru",
        "zone": ward.zone if ward else "Bengaluru",
        "address_label": inc.address_label if is_authority else f"{ward.name if ward else 'Bengaluru'} Vicinity",
        "latitude": inc.latitude if is_authority else inc.public_latitude,
        "longitude": inc.longitude if is_authority else inc.public_longitude,
        "map_x": inc.map_x,
        "map_y": inc.map_y,
        "elevation_meters": inc.elevation_meters,
        "linked_report_ids": linked_report_ids,
        "linked_report_count": len(linked_report_ids),
        "evidence": evidence_out if is_authority else [],
        "ai_assessment": {
            "id": str(latest_ai.id),
            "version_number": latest_ai.version_number,
            "vision_model_version": latest_ai.vision_model_version,
            "detected_depth_cm_estimate": latest_ai.detected_depth_cm_estimate,
            "depth_uncertainty_cm": latest_ai.depth_uncertainty_cm,
            "water_coverage_pct": latest_ai.water_coverage_pct,
            "detected_category": latest_ai.detected_category,
            "severity_recommendation": latest_ai.severity_recommendation,
            "confidence_score": latest_ai.confidence_score,
            "exposure_range_min": latest_ai.exposure_range_min,
            "exposure_range_max": latest_ai.exposure_range_max,
            "critical_assets_nearby": latest_ai.critical_assets_nearby,
            "duplicate_cluster_id": latest_ai.duplicate_cluster_id,
            "duplicate_similarity_score": latest_ai.duplicate_similarity_score,
            "explanation_summary": latest_ai.explanation_summary,
            "is_advisory_only": True,
            "evaluated_at": latest_ai.evaluated_at.isoformat(),
        }
        if latest_ai
        else None,
        "priority_score": {
            "fpi": inc.fpi_score,
            "rank_band": inc.rank_band,
            "factors": latest_risk.factors if latest_risk else [],
            "weights_disclaimer": latest_risk.weights_disclaimer if latest_risk else "",
            "emergency_override_applied": latest_risk.emergency_override_applied if latest_risk else False,
            "explanation": latest_risk.explanation if latest_risk else "",
            "computed_at": latest_risk.computed_at.isoformat() if latest_risk else inc.updated_at.isoformat(),
        },
        "recommended_department_code": inc.recommended_department_code,
        "jurisdiction_confidence": inc.jurisdiction_confidence,
        "jurisdiction_notice": (
            "Jurisdiction recommendation requires verification."
            if inc.jurisdiction_requires_verification
            else None
        ),
        "assigned_team_ids": [str(a.team_id) for a in active_assignments],
        "rejection_reason": inc.rejection_reason,
        "close_reason": inc.close_reason,
        "is_demo_data": inc.is_demo_data,
        "created_at": inc.created_at.isoformat(),
        "updated_at": inc.updated_at.isoformat(),
    }


@router.post("", status_code=status.HTTP_201_CREATED)
async def create_incident(
    payload: IncidentCreateRequest,
    operator: User = Depends(require_roles(UserRole.OPERATOR, UserRole.ADMIN)),
    db: Session = Depends(get_db),
):
    ward = db.get(Ward, payload.ward_id)
    if not ward:
        raise HTTPException(status_code=404, detail="Ward not found.")

    inc_ref = next_reference_code(db, "INC-BLR-2026", Incident)
    inc = Incident(
        reference_code=inc_ref,
        title=payload.title.strip(),
        summary=payload.summary.strip(),
        category=payload.category,
        severity=payload.severity,
        status="REPORTED",
        ward_id=ward.id,
        address_label=payload.address_label.strip(),
        latitude=payload.latitude,
        longitude=payload.longitude,
        public_latitude=fuzz_public_coordinate(payload.latitude),
        public_longitude=fuzz_public_coordinate(payload.longitude),
        map_x=payload.map_x,
        map_y=payload.map_y,
        elevation_meters=ward.elevation_meters,
        recommended_department_code=CATEGORY_DEFAULT_DEPT.get(payload.category, "BBMP_SWD"),
        jurisdiction_confidence=0.80,
        jurisdiction_requires_verification=True,
        is_demo_data=True,
    )
    db.add(inc)
    db.flush()

    build_initial_assessments(db, incident=inc, ward=ward, severity=payload.severity, category=payload.category)
    record_event_and_audit(
        db,
        incident_id=inc.id,
        actor=operator,
        actor_name=operator.full_name,
        actor_role=operator.role.value,
        event_type="status_changed",
        title="Incident Created by Operator",
        description=f"Manually created incident {inc_ref} in {ward.name}.",
        audit_action="INCIDENT_CREATED",
        target_id=inc_ref,
    )
    db.commit()
    db.refresh(inc)

    await ws_manager.broadcast_event(
        "incident.created",
        {"incident_id": str(inc.id), "reference_code": inc_ref, "severity": inc.severity},
        authority_only=True,
    )
    return serialize_incident(db, inc, is_authority=True)


@router.get("")
def list_incidents(
    status_filter: str | None = Query(default=None, alias="status"),
    severity: str | None = None,
    ward_id: uuid.UUID | None = None,
    q: str | None = None,
    sort_by: str = Query(default="fpi", pattern="^(fpi|updated_at|severity)$"),
    sort_dir: str = Query(default="desc", pattern="^(asc|desc)$"),
    limit: int = Query(default=50, ge=1, le=200),
    offset: int = Query(default=0, ge=0),
    current_user: User | None = Depends(get_optional_user),
    db: Session = Depends(get_db),
):
    is_authority = bool(
        current_user and current_user.role in {UserRole.RESPONDER, UserRole.OPERATOR, UserRole.ADMIN}
    )
    stmt = select(Incident).where(Incident.deleted_at.is_(None))
    if status_filter:
        stmt = stmt.where(Incident.status == status_filter)
    if severity:
        stmt = stmt.where(Incident.severity == severity)
    if ward_id:
        stmt = stmt.where(Incident.ward_id == ward_id)
    if q:
        like = f"%{q.strip()}%"
        stmt = stmt.where(
            Incident.title.ilike(like)
            | Incident.reference_code.ilike(like)
            | Incident.address_label.ilike(like)
        )

    order_col = Incident.fpi_score if sort_by == "fpi" else Incident.updated_at if sort_by == "updated_at" else Incident.severity
    stmt = stmt.order_by(order_col.desc() if sort_dir == "desc" else order_col.asc())
    total = db.scalar(select(func.count()).select_from(stmt.subquery())) or 0
    rows = db.scalars(stmt.limit(limit).offset(offset)).all()
    return {
        "items": [serialize_incident(db, inc, is_authority=is_authority) for inc in rows],
        "meta": {"total": total, "limit": limit, "offset": offset},
    }


@router.get("/nearby")
def get_nearby_incidents(
    lat: float = Query(ge=-90.0, le=90.0),
    lng: float = Query(ge=-180.0, le=180.0),
    radius_meters: float = Query(default=3000.0, ge=50.0, le=50000.0),
    current_user: User | None = Depends(get_optional_user),
    db: Session = Depends(get_db),
):
    is_authority = bool(
        current_user and current_user.role in {UserRole.RESPONDER, UserRole.OPERATOR, UserRole.ADMIN}
    )
    if has_postgis(db):
        rows = db.scalars(
            select(Incident)
            .where(
                Incident.deleted_at.is_(None),
                text(
                    "ST_DWithin(geom, ST_SetSRID(ST_MakePoint(:lng, :lat), 4326)::geography, :rad)"
                ).bindparams(lng=lng, lat=lat, rad=radius_meters),
            )
            .order_by(Incident.fpi_score.desc())
        ).all()
        items = [serialize_incident(db, inc, is_authority=is_authority) for inc in rows]
        return {"items": items, "spatial_backend": "postgis_st_dwithin", "radius_meters": radius_meters}

    # Accurate Haversine fallback when running PostgreSQL without PostGIS extension
    all_rows = db.scalars(select(Incident).where(Incident.deleted_at.is_(None))).all()
    matched = []
    for inc in all_rows:
        dist = haversine_meters(lat, lng, inc.latitude, inc.longitude)
        if dist <= radius_meters:
            item = serialize_incident(db, inc, is_authority=is_authority)
            item["distance_meters"] = round(dist, 1)
            matched.append((dist, item))
    matched.sort(key=lambda pair: pair[0])
    return {
        "items": [m[1] for m in matched],
        "spatial_backend": "postgresql_haversine",
        "radius_meters": radius_meters,
    }


@router.post("/priority/evaluate")
def evaluate_priority(
    payload: PriorityEvaluateRequest,
    _user: User = Depends(require_roles(UserRole.OPERATOR, UserRole.ADMIN)),
):
    res = compute_fpi_deterministic(
        life_safety_severity=payload.life_safety_severity,
        potential_exposure=payload.potential_exposure,
        flood_intensity=payload.flood_intensity,
        critical_infra_impact=payload.critical_infra_impact,
        evidence_confidence=payload.evidence_confidence,
        credible_immediate_danger=payload.credible_immediate_danger,
    )
    return res.__dict__


@router.get("/{incident_id}")
def get_incident(
    incident_id: uuid.UUID,
    current_user: User | None = Depends(get_optional_user),
    db: Session = Depends(get_db),
):
    inc = db.get(Incident, incident_id)
    if not inc or inc.deleted_at is not None:
        raise HTTPException(status_code=404, detail="Incident not found.")
    is_authority = bool(
        current_user and current_user.role in {UserRole.RESPONDER, UserRole.OPERATOR, UserRole.ADMIN}
    )
    data = serialize_incident(db, inc, is_authority=is_authority)
    events_stmt = select(ResponseEvent).where(ResponseEvent.incident_id == inc.id)
    if not is_authority:
        events_stmt = events_stmt.where(ResponseEvent.is_public_to_citizen.is_(True))
    events = db.scalars(events_stmt.order_by(ResponseEvent.created_at.desc())).all()
    data["events"] = [
        {
            "id": str(ev.id),
            "incident_id": str(ev.incident_id),
            "report_id": str(ev.report_id) if ev.report_id else None,
            "timestamp": ev.created_at.isoformat(),
            "actor_name": ev.actor_name,
            "actor_role": ev.actor_role,
            "event_type": ev.event_type,
            "title": ev.title,
            "description": ev.description,
            "is_public_to_citizen": ev.is_public_to_citizen,
        }
        for ev in events
    ]
    return data


@router.patch("/{incident_id}")
async def patch_incident(
    incident_id: uuid.UUID,
    payload: IncidentPatchRequest,
    operator: User = Depends(require_roles(UserRole.RESPONDER, UserRole.OPERATOR, UserRole.ADMIN)),
    db: Session = Depends(get_db),
):
    inc = db.get(Incident, incident_id)
    if not inc or inc.deleted_at is not None:
        raise HTTPException(status_code=404, detail="Incident not found.")

    # Responders may only update active response progress or resolve, not reject/override jurisdiction
    if operator.role == UserRole.RESPONDER and (
        payload.severity is not None or payload.recommended_department_code is not None
    ):
        raise HTTPException(status_code=403, detail="Responders cannot override severity or jurisdiction.")

    reporter_ids: list[uuid.UUID] = []
    if payload.status:
        if operator.role == UserRole.RESPONDER and payload.status not in {
            "RESPONSE_IN_PROGRESS",
            "RESOLVED",
        }:
            raise HTTPException(
                status_code=403,
                detail="Responders may only update status to RESPONSE_IN_PROGRESS or RESOLVED.",
            )
        reporter_ids = transition_status_tx(
            db, incident=inc, new_status=payload.status, actor=operator, note=payload.note
        )

    if payload.severity:
        inc.severity = payload.severity
        record_event_and_audit(
            db,
            incident_id=inc.id,
            actor=operator,
            actor_name=operator.full_name,
            actor_role=operator.role.value,
            event_type="note_added",
            title=f"Severity Overridden to {payload.severity.upper()}",
            description=payload.note or "Operator manually adjusted severity tier.",
            audit_action="SEVERITY_OVERRIDDEN",
            target_id=inc.reference_code,
            is_public_to_citizen=False,
        )

    if payload.recommended_department_code:
        inc.recommended_department_code = payload.recommended_department_code
        inc.jurisdiction_requires_verification = False
        record_event_and_audit(
            db,
            incident_id=inc.id,
            actor=operator,
            actor_name=operator.full_name,
            actor_role=operator.role.value,
            event_type="note_added",
            title=f"Jurisdiction Routed to {payload.recommended_department_code}",
            description=f"Operator confirmed department routing to {payload.recommended_department_code}.",
            audit_action="JURISDICTION_OVERRIDDEN",
            target_id=inc.reference_code,
            is_public_to_citizen=False,
        )

    db.commit()
    await ws_manager.broadcast_event(
        "incident.updated",
        {"incident_id": str(inc.id), "reference_code": inc.reference_code, "status": inc.status},
        target_user_ids={str(uid) for uid in reporter_ids},
    )
    return serialize_incident(db, inc, is_authority=True)


@router.post("/{incident_id}/review")
async def review_incident(
    incident_id: uuid.UUID,
    payload: IncidentReviewRequest,
    operator: User = Depends(require_roles(UserRole.OPERATOR, UserRole.ADMIN)),
    db: Session = Depends(get_db),
):
    inc = db.get(Incident, incident_id)
    if not inc or inc.deleted_at is not None:
        raise HTTPException(status_code=404, detail="Incident not found.")
    reporter_ids = review_incident_tx(
        db,
        incident=inc,
        decision=payload.decision,
        actor=operator,
        reason=payload.reason,
        severity_override=payload.severity_override,
    )
    db.commit()
    await ws_manager.broadcast_event(
        "incident.updated",
        {"incident_id": str(inc.id), "reference_code": inc.reference_code, "status": inc.status},
        target_user_ids={str(uid) for uid in reporter_ids},
    )
    return serialize_incident(db, inc, is_authority=True)


@router.post("/{incident_id}/merge")
async def merge_incident(
    incident_id: uuid.UUID,
    payload: IncidentMergeRequest,
    operator: User = Depends(require_roles(UserRole.OPERATOR, UserRole.ADMIN)),
    db: Session = Depends(get_db),
):
    primary = db.get(Incident, incident_id)
    duplicate = db.get(Incident, payload.duplicate_incident_id)
    if not primary or not duplicate:
        raise HTTPException(status_code=404, detail="Incident not found.")
    reporter_ids = merge_incidents_tx(db, primary=primary, duplicate=duplicate, actor=operator)
    db.commit()
    await ws_manager.broadcast_event(
        "incident.updated",
        {"incident_id": str(primary.id), "reference_code": primary.reference_code, "action": "merged"},
        target_user_ids={str(uid) for uid in reporter_ids},
    )
    return serialize_incident(db, primary, is_authority=True)


@router.post("/{incident_id}/split", status_code=status.HTTP_201_CREATED)
async def split_incident(
    incident_id: uuid.UUID,
    payload: IncidentSplitRequest,
    operator: User = Depends(require_roles(UserRole.OPERATOR, UserRole.ADMIN)),
    db: Session = Depends(get_db),
):
    parent = db.get(Incident, incident_id)
    if not parent:
        raise HTTPException(status_code=404, detail="Incident not found.")
    new_inc = split_incident_tx(db, parent=parent, report_id=payload.report_id, actor=operator)
    db.commit()
    await ws_manager.broadcast_event(
        "incident.created",
        {"incident_id": str(new_inc.id), "reference_code": new_inc.reference_code},
        authority_only=True,
    )
    return serialize_incident(db, new_inc, is_authority=True)


@router.post("/{incident_id}/assign")
async def assign_team_to_incident(
    incident_id: uuid.UUID,
    payload: IncidentAssignRequest,
    operator: User = Depends(require_roles(UserRole.OPERATOR, UserRole.ADMIN)),
    db: Session = Depends(get_db),
):
    inc = db.get(Incident, incident_id)
    team = db.get(Team, payload.team_id)
    if not inc or not team:
        raise HTTPException(status_code=404, detail="Incident or team not found.")

    if inc.status != "RESPONSE_IN_PROGRESS":
        inc.status = "ASSIGNED"
    inc.updated_at = datetime.now(timezone.utc)
    team.status = "dispatched"
    team.active_incident_id = inc.id
    team.map_x = inc.map_x - 8
    team.map_y = inc.map_y - 8

    asn = Assignment(
        incident_id=inc.id,
        team_id=team.id,
        department_code=team.department_code,
        assigned_by_user_id=operator.id,
        assigned_by_name=operator.full_name,
        eta_minutes=payload.eta_minutes,
        status="active",
        notes=payload.notes,
    )
    db.add(asn)

    desc = payload.notes.strip() if payload.notes else f"Dispatched {team.name} ({team.vehicle_id}); ETA {payload.eta_minutes}m."
    record_event_and_audit(
        db,
        incident_id=inc.id,
        actor=operator,
        actor_name=operator.full_name,
        actor_role=operator.role.value,
        event_type="team_assigned",
        title=f"{team.name} Assigned",
        description=desc,
        audit_action="TEAM_ASSIGNED",
        target_id=inc.reference_code,
    )

    from app.services.incident_service import sync_reports_status

    reporter_ids = sync_reports_status(db, inc.id, inc.status)
    for uid in set(reporter_ids):
        db.add(
            Notification(
                recipient_user_id=uid,
                recipient_scope="citizen",
                category="report_update",
                severity=inc.severity,
                title=f"Team Dispatched: {inc.reference_code}",
                message=f"{team.name} assigned. {desc}",
                ward_id=inc.ward_id,
                incident_id=inc.id,
            )
        )

    db.commit()
    await ws_manager.broadcast_event(
        "incident.assigned",
        {"incident_id": str(inc.id), "team_name": team.name, "status": inc.status},
        target_user_ids={str(uid) for uid in reporter_ids},
    )
    return serialize_incident(db, inc, is_authority=True)


@router.post("/{incident_id}/events", status_code=status.HTTP_201_CREATED)
async def add_incident_event(
    incident_id: uuid.UUID,
    payload: IncidentEventCreateRequest,
    actor: User = Depends(require_roles(UserRole.RESPONDER, UserRole.OPERATOR, UserRole.ADMIN)),
    db: Session = Depends(get_db),
):
    inc = db.get(Incident, incident_id)
    if not inc:
        raise HTTPException(status_code=404, detail="Incident not found.")

    ev = record_event_and_audit(
        db,
        incident_id=inc.id,
        actor=actor,
        actor_name=actor.full_name,
        actor_role=actor.role.value,
        event_type=payload.event_type,
        title=payload.title.strip(),
        description=payload.description.strip(),
        audit_action="RESPONSE_NOTE_ADDED",
        target_id=inc.reference_code,
        is_public_to_citizen=payload.is_public_to_citizen,
    )
    inc.updated_at = datetime.now(timezone.utc)

    links = db.scalars(select(IncidentReport).where(IncidentReport.incident_id == inc.id)).all()
    reporter_ids: set[str] = set()
    if payload.is_public_to_citizen:
        for l in links:
            rep = db.get(CitizenReport, l.report_id)
            if rep and rep.reporter_user_id:
                reporter_ids.add(str(rep.reporter_user_id))
                db.add(
                    Notification(
                        recipient_user_id=rep.reporter_user_id,
                        recipient_scope="citizen",
                        category="report_update",
                        severity=inc.severity,
                        title=f"Update on {inc.reference_code}",
                        message=payload.description.strip(),
                        ward_id=inc.ward_id,
                        incident_id=inc.id,
                    )
                )

    db.commit()
    db.refresh(ev)

    await ws_manager.broadcast_event(
        "response.event",
        {
            "incident_id": str(inc.id),
            "event_id": str(ev.id),
            "title": ev.title,
            "description": ev.description,
        },
        authority_only=not payload.is_public_to_citizen,
        target_user_ids=reporter_ids if payload.is_public_to_citizen else None,
    )
    return {
        "id": str(ev.id),
        "incident_id": str(ev.incident_id),
        "timestamp": ev.created_at.isoformat(),
        "actor_name": ev.actor_name,
        "actor_role": ev.actor_role,
        "event_type": ev.event_type,
        "title": ev.title,
        "description": ev.description,
        "is_public_to_citizen": ev.is_public_to_citizen,
    }


@router.post("/{incident_id}/close")
async def close_incident(
    incident_id: uuid.UUID,
    payload: ReasonRequest,
    operator: User = Depends(require_roles(UserRole.OPERATOR, UserRole.ADMIN)),
    db: Session = Depends(get_db),
):
    inc = db.get(Incident, incident_id)
    if not inc:
        raise HTTPException(status_code=404, detail="Incident not found.")
    reporter_ids = transition_status_tx(
        db, incident=inc, new_status="CLOSED", actor=operator, note=payload.reason
    )
    db.commit()
    await ws_manager.broadcast_event(
        "incident.updated",
        {"incident_id": str(inc.id), "status": inc.status},
        target_user_ids={str(uid) for uid in reporter_ids},
    )
    return serialize_incident(db, inc, is_authority=True)


@router.post("/{incident_id}/reopen")
async def reopen_incident(
    incident_id: uuid.UUID,
    payload: ReasonRequest,
    operator: User = Depends(require_roles(UserRole.OPERATOR, UserRole.ADMIN)),
    db: Session = Depends(get_db),
):
    inc = db.get(Incident, incident_id)
    if not inc:
        raise HTTPException(status_code=404, detail="Incident not found.")
    reporter_ids = transition_status_tx(
        db, incident=inc, new_status="REOPENED", actor=operator, note=payload.reason
    )
    db.commit()
    await ws_manager.broadcast_event(
        "incident.updated",
        {"incident_id": str(inc.id), "status": inc.status},
        target_user_ids={str(uid) for uid in reporter_ids},
    )
    return serialize_incident(db, inc, is_authority=True)
