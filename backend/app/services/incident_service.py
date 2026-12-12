from datetime import datetime, timezone
import math
import uuid

from fastapi import HTTPException, status
from sqlalchemy import func, select
from sqlalchemy.orm import Session

from app.models import (
    AIAssessment,
    Assignment,
    AuditLog,
    CitizenReport,
    Incident,
    IncidentEvidence,
    IncidentReport,
    Notification,
    ResponseEvent,
    RiskAssessment,
    Team,
    User,
    Ward,
)
from app.services.priority_engine import compute_fpi_deterministic

VALID_STATUSES = {
    "REPORTED",
    "UNDER_REVIEW",
    "VERIFIED",
    "ASSIGNED",
    "RESPONSE_IN_PROGRESS",
    "RESOLVED",
    "CLOSED",
    "REJECTED",
    "REOPENED",
}

ALLOWED_TRANSITIONS: dict[str, set[str]] = {
    "REPORTED": {"UNDER_REVIEW", "VERIFIED", "REJECTED", "ASSIGNED", "CLOSED"},
    "UNDER_REVIEW": {"VERIFIED", "REJECTED", "ASSIGNED", "CLOSED"},
    "VERIFIED": {"ASSIGNED", "RESPONSE_IN_PROGRESS", "RESOLVED", "CLOSED", "REJECTED"},
    "ASSIGNED": {"RESPONSE_IN_PROGRESS", "RESOLVED", "CLOSED", "REOPENED"},
    "RESPONSE_IN_PROGRESS": {"RESOLVED", "ASSIGNED", "CLOSED"},
    "RESOLVED": {"CLOSED", "REOPENED"},
    "CLOSED": {"REOPENED"},
    "REJECTED": {"REOPENED"},
    "REOPENED": {"UNDER_REVIEW", "VERIFIED", "ASSIGNED", "REJECTED", "CLOSED"},
}

CATEGORY_DEFAULT_DEPT = {
    "road_waterlogging": "BBMP_ROADS",
    "drain_overflow": "BBMP_SWD",
    "underpass_submersion": "BTP_TRAFFIC",
    "basement_flooding": "SDRF_FIRE",
    "lake_swd_breach": "BBMP_SWD",
    "tree_fall_flooding": "BESCOM",
}


def fuzz_public_coordinate(value: float) -> float:
    """Coarsen public coordinates (~100-150m) to avoid exposing private doorstep locations."""
    return round(value, 3)


def haversine_meters(lat1: float, lon1: float, lat2: float, lon2: float) -> float:
    r = 6371000.0
    p1, p2 = math.radians(lat1), math.radians(lat2)
    dp = math.radians(lat2 - lat1)
    dl = math.radians(lon2 - lon1)
    a = math.sin(dp / 2) ** 2 + math.cos(p1) * math.cos(p2) * math.sin(dl / 2) ** 2
    return 2 * r * math.atan2(math.sqrt(a), math.sqrt(1 - a))


def next_reference_code(db: Session, prefix: str, model_cls) -> str:
    """Generate monotonically advancing reference codes without COUNT(*) row-deletion collisions."""
    existing_codes = db.scalars(
        select(model_cls.reference_code).where(model_cls.reference_code.like(f"{prefix}-%"))
    ).all()
    max_num = 1000
    for code in existing_codes:
        tail = str(code).rsplit("-", 1)[-1]
        if tail.isdigit():
            max_num = max(max_num, int(tail))
    return f"{prefix}-{max_num + 1}"


def sync_reports_status(db: Session, incident_id: uuid.UUID, new_status: str) -> list[uuid.UUID]:
    links = db.scalars(select(IncidentReport).where(IncidentReport.incident_id == incident_id)).all()
    reporter_ids: list[uuid.UUID] = []
    for link in links:
        rep = db.get(CitizenReport, link.report_id)
        if rep:
            rep.report_status = new_status
            rep.updated_at = datetime.now(timezone.utc)
            if rep.reporter_user_id:
                reporter_ids.append(rep.reporter_user_id)
    return reporter_ids


def record_event_and_audit(
    db: Session,
    *,
    incident_id: uuid.UUID,
    actor: User | None,
    actor_name: str,
    actor_role: str,
    event_type: str,
    title: str,
    description: str,
    audit_action: str,
    target_id: str,
    is_public_to_citizen: bool = True,
    report_id: uuid.UUID | None = None,
) -> ResponseEvent:
    ev = ResponseEvent(
        incident_id=incident_id,
        report_id=report_id,
        actor_user_id=actor.id if actor else None,
        actor_name=actor_name,
        actor_role=actor_role,
        event_type=event_type,
        title=title,
        description=description,
        is_public_to_citizen=is_public_to_citizen,
    )
    db.add(ev)
    db.add(
        AuditLog(
            actor_user_id=actor.id if actor else None,
            actor_name=actor_name,
            actor_role=actor_role,
            action=audit_action,
            target_id=target_id,
            details=description,
        )
    )
    return ev


def build_initial_assessments(
    db: Session,
    *,
    incident: Incident,
    ward: Ward,
    severity: str,
    category: str,
    linked_report_count: int = 1,
) -> tuple[AIAssessment, RiskAssessment]:
    sev_scores = {"critical": 92, "high": 76, "medium": 54, "low": 28}
    water_pct = 74 if severity == "critical" else 52 if severity == "high" else 36
    exp_min = {"critical": 1500, "high": 900, "medium": 450, "low": 150}.get(severity, 500)
    exp_max = exp_min + 650

    ai = AIAssessment(
        incident_id=incident.id,
        version_number=1,
        vision_model_version="FG-Advisory-Heuristic-v0.4",
        detected_depth_cm_estimate=None,
        depth_uncertainty_cm=None,
        water_coverage_pct=water_pct,
        detected_category=category,
        severity_recommendation=severity,
        confidence_score=0.78,
        exposure_range_min=exp_min,
        exposure_range_max=exp_max,
        critical_assets_nearby=[f"{ward.name} Feeder Road", f"{ward.zone} Stormwater Corridor"],
        explanation_summary=(
            f"AI ADVISORY ONLY: Preliminary image-region estimation (~{water_pct}% frame water-like cues; "
            f"NOT physical water depth or flood volume). Human verification required."
        ),
        is_advisory_only=True,
    )
    db.add(ai)

    infra_score = 88 if category in ("underpass_submersion", "lake_swd_breach") else 68
    fpi = compute_fpi_deterministic(
        life_safety_severity=sev_scores.get(severity, 54),
        potential_exposure=min(95, int((exp_max / 2500) * 100)),
        flood_intensity=round(ward.vulnerability_index * 0.55 + ward.drainage_bottleneck_score * 0.45),
        critical_infra_impact=infra_score,
        evidence_confidence=min(95, 70 + linked_report_count * 6),
        credible_immediate_danger=(severity == "critical" and category == "underpass_submersion"),
    )

    risk = RiskAssessment(
        incident_id=incident.id,
        version_number=1,
        life_safety_severity_score=fpi.life_safety_severity_score,
        potential_exposure_score=fpi.potential_exposure_score,
        flood_intensity_score=fpi.flood_intensity_score,
        critical_infra_impact_score=fpi.critical_infra_impact_score,
        evidence_confidence_score=fpi.evidence_confidence_score,
        emergency_override_applied=fpi.emergency_override_applied,
        emergency_override_reason=fpi.emergency_override_reason,
        fpi_score=fpi.fpi_score,
        rank_band=fpi.rank_band,
        weights_used=fpi.weights_used,
        weights_disclaimer=fpi.weights_disclaimer,
        factors=fpi.factors,
        explanation=fpi.explanation,
    )
    db.add(risk)
    incident.fpi_score = fpi.fpi_score
    incident.rank_band = fpi.rank_band
    return ai, risk


def review_incident_tx(
    db: Session,
    *,
    incident: Incident,
    decision: str,
    actor: User,
    reason: str | None = None,
    severity_override: str | None = None,
) -> list[uuid.UUID]:
    if decision not in {"verify", "reject", "under_review"}:
        raise HTTPException(status_code=400, detail="Decision must be verify, reject, or under_review.")
    if decision == "reject" and (not reason or not reason.strip()):
        raise HTTPException(status_code=400, detail="Rejection requires a non-empty reason.")

    if severity_override and severity_override in {"critical", "high", "medium", "low"}:
        incident.severity = severity_override

    if decision == "verify":
        target_status = "VERIFIED"
        ev_type = "verified"
        title = "Verified by Authority Operations"
        desc = reason.strip() if reason else "Evidence reviewed and incident verified."
        audit_action = "INCIDENT_VERIFIED"
    elif decision == "reject":
        target_status = "REJECTED"
        incident.rejection_reason = reason.strip()  # type: ignore[union-attr]
        ev_type = "rejected"
        title = "Incident Rejected"
        desc = f"Rejected: {incident.rejection_reason}"
        audit_action = "INCIDENT_REJECTED"
    else:
        target_status = "UNDER_REVIEW"
        ev_type = "status_changed"
        title = "Marked Under Review"
        desc = reason.strip() if reason else "Operator began evidence inspection."
        audit_action = "INCIDENT_UNDER_REVIEW"

    incident.status = target_status
    incident.updated_at = datetime.now(timezone.utc)
    reporter_ids = sync_reports_status(db, incident.id, target_status)

    record_event_and_audit(
        db,
        incident_id=incident.id,
        actor=actor,
        actor_name=actor.full_name,
        actor_role=actor.role.value,
        event_type=ev_type,
        title=title,
        description=desc,
        audit_action=audit_action,
        target_id=incident.reference_code,
    )

    for uid in set(reporter_ids):
        db.add(
            Notification(
                recipient_user_id=uid,
                recipient_scope="citizen",
                category="report_update",
                severity=incident.severity,
                title=f"Incident {incident.reference_code}: {target_status.replace('_', ' ')}",
                message=desc,
                ward_id=incident.ward_id,
                incident_id=incident.id,
            )
        )
    return reporter_ids


def transition_status_tx(
    db: Session,
    *,
    incident: Incident,
    new_status: str,
    actor: User,
    note: str | None = None,
    ai_initiated: bool = False,
) -> list[uuid.UUID]:
    if new_status not in VALID_STATUSES:
        raise HTTPException(status_code=400, detail=f"Invalid incident status: {new_status}")
    if ai_initiated and new_status == "CLOSED":
        raise HTTPException(
            status_code=403,
            detail="AI services are never permitted to automatically close an official incident.",
        )
    if new_status in {"CLOSED", "REJECTED", "REOPENED"} and (not note or not note.strip()):
        raise HTTPException(
            status_code=400,
            detail=f"Transitioning an incident to {new_status} requires an explicit reason.",
        )
    allowed = ALLOWED_TRANSITIONS.get(incident.status, set())
    if new_status != incident.status and new_status not in allowed:
        raise HTTPException(
            status_code=409,
            detail=f"Invalid status transition from {incident.status} to {new_status}.",
        )

    prev_status = incident.status
    incident.status = new_status
    incident.updated_at = datetime.now(timezone.utc)
    if new_status == "CLOSED" and note:
        incident.close_reason = note.strip()
    if new_status == "REOPENED":
        incident.close_reason = None
        incident.rejection_reason = None

    if new_status in {"RESOLVED", "CLOSED"}:
        active_assignments = db.scalars(
            select(Assignment).where(
                Assignment.incident_id == incident.id, Assignment.status == "active"
            )
        ).all()
        for a in active_assignments:
            a.status = "completed"
            a.completed_at = datetime.now(timezone.utc)
            team = db.get(Team, a.team_id)
            if team:
                team.status = "available"
                team.active_incident_id = None

    reporter_ids = sync_reports_status(db, incident.id, new_status)
    record_event_and_audit(
        db,
        incident_id=incident.id,
        actor=actor,
        actor_name=actor.full_name,
        actor_role=actor.role.value,
        event_type="closed" if new_status == "CLOSED" else "reopened" if new_status == "REOPENED" else "status_changed",
        title=f"Status Updated to {new_status.replace('_', ' ')}",
        description=note.strip() if note else f"Transitioned {prev_status} -> {new_status}.",
        audit_action=f"INCIDENT_STATUS_{new_status}",
        target_id=incident.reference_code,
    )
    return reporter_ids


def merge_incidents_tx(
    db: Session,
    *,
    primary: Incident,
    duplicate: Incident,
    actor: User,
) -> list[uuid.UUID]:
    if primary.id == duplicate.id:
        raise HTTPException(status_code=400, detail="Cannot merge an incident into itself.")

    dup_links = db.scalars(
        select(IncidentReport).where(IncidentReport.incident_id == duplicate.id)
    ).all()
    existing_rep_ids = {
        lr.report_id
        for lr in db.scalars(select(IncidentReport).where(IncidentReport.incident_id == primary.id)).all()
    }
    moved_count = 0
    for link in dup_links:
        if link.report_id not in existing_rep_ids:
            db.add(
                IncidentReport(
                    incident_id=primary.id,
                    report_id=link.report_id,
                    linked_by_user_id=actor.id,
                    link_reason=f"merged_from:{duplicate.reference_code}",
                )
            )
            moved_count += 1
        rep = db.get(CitizenReport, link.report_id)
        if rep:
            rep.report_status = primary.status

    # Copy evidence links while preserving original provenance
    dup_evs = db.scalars(
        select(IncidentEvidence).where(IncidentEvidence.incident_id == duplicate.id)
    ).all()
    for ev in dup_evs:
        db.add(
            IncidentEvidence(
                incident_id=primary.id,
                media_asset_id=ev.media_asset_id,
                source_report_id=ev.source_report_id,
                evidence_type=ev.evidence_type,
                caption=ev.caption,
                transcript=ev.transcript,
                added_by_role=ev.added_by_role,
            )
        )

    # Release active assignments & teams attached to duplicate incident cleanly
    dup_assignments = db.scalars(
        select(Assignment).where(Assignment.incident_id == duplicate.id, Assignment.status == "active")
    ).all()
    now_ts = datetime.now(timezone.utc)
    for da in dup_assignments:
        da.status = "completed"
        da.completed_at = now_ts
        team_row = db.get(Team, da.team_id)
        if team_row and team_row.active_incident_id == duplicate.id:
            team_row.active_incident_id = None
            team_row.status = "available"

    duplicate.status = "CLOSED"
    duplicate.close_reason = f"Merged into primary incident {primary.reference_code}"
    duplicate.merged_into_incident_id = primary.id
    duplicate.updated_at = now_ts
    primary.updated_at = now_ts

    record_event_and_audit(
        db,
        incident_id=primary.id,
        actor=actor,
        actor_name=actor.full_name,
        actor_role=actor.role.value,
        event_type="merged",
        title=f"Merged Duplicate {duplicate.reference_code}",
        description=f"Combined {moved_count} linked report(s) from {duplicate.reference_code} into {primary.reference_code}.",
        audit_action="INCIDENTS_MERGED",
        target_id=f"{primary.reference_code}<-{duplicate.reference_code}",
    )
    return sync_reports_status(db, primary.id, primary.status)


def split_incident_tx(
    db: Session,
    *,
    parent: Incident,
    report_id: uuid.UUID,
    actor: User,
) -> Incident:
    links = db.scalars(
        select(IncidentReport).where(IncidentReport.incident_id == parent.id)
    ).all()
    if len(links) < 2:
        raise HTTPException(
            status_code=400,
            detail="Cannot split an incident with fewer than 2 linked reports.",
        )
    target_link = next((l for l in links if l.report_id == report_id), None)
    if not target_link:
        raise HTTPException(status_code=404, detail="Report is not linked to this incident.")

    report = db.get(CitizenReport, report_id)
    if not report:
        raise HTTPException(status_code=404, detail="Linked report not found.")
    ward = db.get(Ward, report.ward_id or parent.ward_id)
    assert ward is not None

    db.delete(target_link)
    db.flush()

    new_inc = Incident(
        reference_code=next_reference_code(db, "INC-BLR-2026", Incident),
        title=report.title,
        summary=report.description,
        category=report.category,
        severity=parent.severity,
        status="REPORTED",
        ward_id=ward.id,
        address_label=report.address_label,
        latitude=report.latitude,
        longitude=report.longitude,
        public_latitude=fuzz_public_coordinate(report.latitude),
        public_longitude=fuzz_public_coordinate(report.longitude),
        map_x=report.map_x,
        map_y=report.map_y,
        elevation_meters=ward.elevation_meters,
        recommended_department_code=CATEGORY_DEFAULT_DEPT.get(report.category, "BBMP_SWD"),
        jurisdiction_confidence=0.78,
        jurisdiction_requires_verification=True,
        is_demo_data=True,
    )
    db.add(new_inc)
    db.flush()

    db.add(
        IncidentReport(
            incident_id=new_inc.id,
            report_id=report.id,
            linked_by_user_id=actor.id,
            link_reason=f"split_from:{parent.reference_code}",
        )
    )
    report.report_status = "REPORTED"

    # Re-link matching evidence to new incident
    for ev in db.scalars(
        select(IncidentEvidence).where(
            IncidentEvidence.incident_id == parent.id,
            IncidentEvidence.source_report_id == report.id,
        )
    ).all():
        db.add(
            IncidentEvidence(
                incident_id=new_inc.id,
                media_asset_id=ev.media_asset_id,
                source_report_id=ev.source_report_id,
                evidence_type=ev.evidence_type,
                caption=ev.caption,
                transcript=ev.transcript,
                added_by_role=ev.added_by_role,
            )
        )

    build_initial_assessments(
        db,
        incident=new_inc,
        ward=ward,
        severity=new_inc.severity,
        category=new_inc.category,
        linked_report_count=1,
    )

    record_event_and_audit(
        db,
        incident_id=parent.id,
        report_id=report.id,
        actor=actor,
        actor_name=actor.full_name,
        actor_role=actor.role.value,
        event_type="split",
        title=f"Split Report {report.reference_code}",
        description=f"Separated {report.reference_code} into independent incident {new_inc.reference_code}.",
        audit_action="INCIDENT_SPLIT",
        target_id=f"{parent.reference_code}->{new_inc.reference_code}",
    )
    return new_inc
