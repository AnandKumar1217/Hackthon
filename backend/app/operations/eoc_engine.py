"""
Phase 18 Unified Emergency Operations Center (EOC) Coordination Engine.
Extends FLOODGUARD's modular monolith safely across existing Incident, Department, Team,
Assignment, ResponseEvent, Notification, DataSource, and AuditLog tables.

SAFETY INVARIANTS:
- Decision-support & coordination only — NEVER auto-dispatches real units or contacts real agencies.
- Official / approved public advisories require explicit OPERATOR or ADMIN authorization.
- AI outputs never close incidents or publish public warnings automatically.
- Responder phone numbers & sensitive infrastructure (`substation`, `power_grid`) are redacted appropriately.
"""
from datetime import datetime, timedelta, timezone
from typing import Any
import uuid

from sqlalchemy import desc, select
from sqlalchemy.orm import Session

from app.intelligence.temporal import analyze_incident_temporal_context
from app.models import (
    AIAssessment,
    Assignment,
    AuditLog,
    DataSource,
    Department,
    GeospatialFeature,
    Incident,
    Notification,
    NormalizedObservation,
    ResponseEvent,
    Team,
    User,
    Ward,
)
from app.services.incident_service import haversine_meters, record_event_and_audit
from app.services.ws_manager import ws_manager

ALLOWED_TASK_STATUSES = {"OPEN", "ACKNOWLEDGED", "IN_PROGRESS", "COMPLETED", "CANCELLED"}
VALID_EOC_STATUSES = {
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


def _utc(dt: datetime) -> datetime:
    return dt if dt.tzinfo else dt.replace(tzinfo=timezone.utc)


def get_eoc_command_summary(
    db: Session,
    *,
    ward_id: uuid.UUID | None = None,
    category: str | None = None,
    severity: str | None = None,
    status_filter: str | None = None,
    department_code: str | None = None,
    hours_window: int | None = None,
) -> dict[str, Any]:
    now = datetime.now(timezone.utc)
    stmt = select(Incident).where(Incident.deleted_at.is_(None))
    if ward_id:
        stmt = stmt.where(Incident.ward_id == ward_id)
    if category:
        stmt = stmt.where(Incident.category == category)
    if severity:
        stmt = stmt.where(Incident.severity == severity)
    if status_filter:
        stmt = stmt.where(Incident.status == status_filter)
    if department_code:
        stmt = stmt.where(Incident.recommended_department_code == department_code)
    if hours_window:
        stmt = stmt.where(Incident.created_at >= now - timedelta(hours=hours_window))

    incidents = db.scalars(stmt.order_by(desc(Incident.fpi_score))).all()
    wards = {w.id: w for w in db.scalars(select(Ward)).all()}
    teams = db.scalars(select(Team)).all()
    sources = db.scalars(select(DataSource)).all()
    wx = db.scalars(
        select(NormalizedObservation)
        .where(NormalizedObservation.measurement_type.in_(["rain_mm", "precipitation_mm"]))
        .order_by(desc(NormalizedObservation.observation_time))
        .limit(10)
    ).all()

    verified_states = {"VERIFIED", "ASSIGNED", "RESPONSE_IN_PROGRESS", "RESOLVED", "CLOSED", "REOPENED"}
    verified_count = sum(1 for i in incidents if i.status in verified_states)
    awaiting_review = [i for i in incidents if i.status in {"REPORTED", "UNDER_REVIEW"}]
    by_priority = {"P1-Critical": 0, "P2-Urgent": 0, "P3-Scheduled": 0, "P4-Routine": 0}
    ward_counts: dict[str, int] = {}
    for inc in incidents:
        by_priority[inc.rank_band] = by_priority.get(inc.rank_band, 0) + 1
        w = wards.get(inc.ward_id)
        wname = w.name if w else "Unknown"
        ward_counts[wname] = ward_counts.get(wname, 0) + 1

    escalations = evaluate_operational_escalations(db, persist_notifications=False)

    return {
        "generated_at": now.isoformat(),
        "operational_mode": "CONTROLLED_EOC_DECISION_SUPPORT_DEMO",
        "filters_applied": {
            "ward_id": str(ward_id) if ward_id else None,
            "category": category,
            "severity": severity,
            "status": status_filter,
            "department_code": department_code,
            "hours_window": hours_window,
        },
        "situation_counts": {
            "total_incidents": len(incidents),
            "verified_or_progressed_count": verified_count,
            "unverified_count": len(incidents) - verified_count,
            "awaiting_review_count": len(awaiting_review),
            "priority_distribution": by_priority,
        },
        "geographic_concentration": sorted(
            [{"ward_name": k, "incident_count": v} for k, v in ward_counts.items()],
            key=lambda x: x["incident_count"],
            reverse=True,
        ),
        "team_availability": {
            "epistemic_label": "SIMULATED_DEMO_TEAMS_ONLY",
            "disclosure": "No live municipal fleet GPS/CAD connected; team positions & statuses are sandbox simulation records.",
            "total_teams": len(teams),
            "available_teams": sum(1 for t in teams if t.status == "available"),
            "active_dispatched_or_on_site": sum(1 for t in teams if t.status in {"dispatched", "on_site"}),
        },
        "weather_context": {
            "observations_count": len(wx),
            "latest_observation_at": _utc(wx[0].observation_time).isoformat() if wx else None,
            "disclosure": (
                "Open-Meteo NWP analysis/forecast only; live KSNDMC/IMD gauges remain NOT_CONNECTED."
                if wx
                else "Weather telemetry unavailable or not synced yet."
            ),
        },
        "data_source_health": {
            "connected": sum(1 for s in sources if s.connection_state == "CONNECTED"),
            "degraded_or_stale": sum(1 for s in sources if s.connection_state in {"DEGRADED", "STALE", "ERROR"}),
            "not_connected": sum(1 for s in sources if s.connection_state in {"NOT_CONNECTED", "DISCONNECTED_NOT_INTEGRATED"}),
        },
        "unresolved_escalations_count": escalations["escalation_count"],
        "unresolved_escalations": escalations["escalations"],
    }


def transfer_incident_department(
    db: Session,
    *,
    incident: Incident,
    target_department_code: str,
    reason: str,
    operator: User,
) -> dict[str, Any]:
    dept = db.scalar(select(Department).where(Department.code == target_department_code))
    if not dept:
        raise ValueError(f"Unknown department code '{target_department_code}'.")
    previous_dept = incident.recommended_department_code
    incident.recommended_department_code = dept.code
    incident.jurisdiction_requires_verification = False
    incident.updated_at = datetime.now(timezone.utc)

    record_event_and_audit(
        db,
        incident_id=incident.id,
        actor=operator,
        actor_name=operator.full_name,
        actor_role=operator.role.value,
        event_type="department_transferred",
        title=f"Responsibility Transferred: {previous_dept} -> {dept.code}",
        description=f"Operator transferred lead responsibility to {dept.name}. Reason: {reason.strip()}",
        audit_action="EOC_DEPARTMENT_TRANSFERRED",
        target_id=incident.reference_code,
        is_public_to_citizen=False,
    )
    db.commit()
    return {
        "incident_id": str(incident.id),
        "reference_code": incident.reference_code,
        "previous_department": previous_dept,
        "new_department": dept.code,
        "department_name": dept.name,
        "transferred_by": operator.full_name,
        "reason": reason.strip(),
    }


def acknowledge_department_handoff(
    db: Session,
    *,
    incident: Incident,
    department_code: str,
    note: str,
    actor: User,
) -> dict[str, Any]:
    dept = db.scalar(select(Department).where(Department.code == department_code))
    if not dept:
        raise ValueError(f"Unknown department code '{department_code}'.")
    if incident.status == "REPORTED":
        incident.status = "UNDER_REVIEW"
    incident.updated_at = datetime.now(timezone.utc)

    record_event_and_audit(
        db,
        incident_id=incident.id,
        actor=actor,
        actor_name=actor.full_name,
        actor_role=actor.role.value,
        event_type="department_acknowledged",
        title=f"Handoff Acknowledged by {dept.short_name}",
        description=note.strip() or f"{dept.name} acknowledged receipt of {incident.reference_code}.",
        audit_action="EOC_HANDOFF_ACKNOWLEDGED",
        target_id=incident.reference_code,
        is_public_to_citizen=True,
    )
    db.commit()
    return {
        "incident_id": str(incident.id),
        "reference_code": incident.reference_code,
        "department_code": dept.code,
        "acknowledged_by": actor.full_name,
        "incident_status": incident.status,
    }


def create_eoc_task(
    db: Session,
    *,
    incident: Incident,
    department_code: str,
    task_type: str,
    title: str,
    priority: str,
    resource_category: str | None,
    team_id: uuid.UUID | None,
    due_minutes: int | None,
    actor: User,
) -> dict[str, Any]:
    now = datetime.now(timezone.utc)
    dept = db.scalar(select(Department).where(Department.code == department_code))
    if not dept:
        raise ValueError(f"Unknown department code '{department_code}'.")
    team_name = None
    if team_id:
        t = db.get(Team, team_id)
        if not t:
            raise ValueError("Assigned team not found.")
        team_name = t.name

    task_id = str(uuid.uuid4())
    due_at = (now + timedelta(minutes=due_minutes)).isoformat() if due_minutes else None
    task_record = {
        "kind": "EOC_TASK",
        "task_id": task_id,
        "incident_id": str(incident.id),
        "incident_reference_code": incident.reference_code,
        "department_code": dept.code,
        "team_id": str(team_id) if team_id else None,
        "team_name": team_name,
        "task_type": task_type,
        "title": title.strip(),
        "priority": priority,
        "resource_category": resource_category or "field_inspection_team",
        "resource_disclaimer": "Resource availability is simulated demo state unless authorized agency fleet feed connects.",
        "status": "OPEN",
        "due_at": due_at,
        "evidence_note": None,
        "completion_record": None,
        "created_at": now.isoformat(),
        "updated_at": now.isoformat(),
    }
    db.add(
        AuditLog(
            actor_user_id=actor.id,
            actor_name=actor.full_name,
            actor_role=actor.role.value,
            action="EOC_TASK_CREATED",
            target_id=task_id,
            details=f"Task '{title.strip()}' [{dept.code}] on {incident.reference_code}",
            metadata_json=task_record,
        )
    )
    db.add(
        ResponseEvent(
            incident_id=incident.id,
            actor_user_id=actor.id,
            actor_name=actor.full_name,
            actor_role=actor.role.value,
            event_type="task_assigned",
            title=f"EOC Task Created: {title.strip()}",
            description=f"Assigned to {dept.short_name}" + (f" ({team_name})" if team_name else ""),
            is_public_to_citizen=False,
        )
    )
    db.commit()
    return task_record


def list_eoc_tasks(db: Session, *, incident_id: uuid.UUID | None = None) -> list[dict[str, Any]]:
    logs = db.scalars(
        select(AuditLog)
        .where(AuditLog.action.in_(["EOC_TASK_CREATED", "EOC_TASK_UPDATED"]))
        .order_by(AuditLog.created_at.asc())
    ).all()
    latest_by_id: dict[str, dict[str, Any]] = {}
    for row in logs:
        meta = dict(row.metadata_json or {})
        tid = meta.get("task_id")
        if not tid:
            continue
        if incident_id and meta.get("incident_id") != str(incident_id):
            continue
        latest_by_id[tid] = meta
    return sorted(latest_by_id.values(), key=lambda x: x.get("updated_at", ""), reverse=True)


def update_eoc_task(
    db: Session,
    *,
    task_id: str,
    new_status: str,
    evidence_note: str | None,
    completion_record: str | None,
    actor: User,
) -> dict[str, Any]:
    if new_status not in ALLOWED_TASK_STATUSES:
        raise ValueError(f"Invalid task status '{new_status}'.")
    tasks = {t["task_id"]: t for t in list_eoc_tasks(db)}
    existing = tasks.get(task_id)
    if not existing:
        raise LookupError("EOC task not found.")

    now = datetime.now(timezone.utc)
    updated = {
        **existing,
        "status": new_status,
        "evidence_note": evidence_note if evidence_note is not None else existing.get("evidence_note"),
        "completion_record": completion_record if completion_record is not None else existing.get("completion_record"),
        "updated_at": now.isoformat(),
        "updated_by": actor.full_name,
    }
    db.add(
        AuditLog(
            actor_user_id=actor.id,
            actor_name=actor.full_name,
            actor_role=actor.role.value,
            action="EOC_TASK_UPDATED",
            target_id=task_id,
            details=f"Task transitioned {existing['status']} -> {new_status}",
            metadata_json=updated,
        )
    )
    db.commit()
    return updated


def evaluate_operational_escalations(
    db: Session,
    *,
    persist_notifications: bool = True,
    cooldown_minutes: int = 30,
    actor: User | None = None,
) -> dict[str, Any]:
    """
    Evaluate configurable internal operational targets without storming notifications.
    """
    now = datetime.now(timezone.utc)
    incidents = db.scalars(
        select(Incident).where(Incident.deleted_at.is_(None), Incident.status.notin_(["RESOLVED", "CLOSED", "REJECTED"]))
    ).all()
    wards = {w.id: w for w in db.scalars(select(Ward)).all()}
    sources = db.scalars(select(DataSource)).all()
    features = db.scalars(
        select(GeospatialFeature).where(
            GeospatialFeature.feature_type.in_(["critical_facility", "hospital", "school"])
        )
    ).all()

    recent_cutoff = now - timedelta(minutes=cooldown_minutes)
    recent_esc_targets = set(
        db.scalars(
            select(AuditLog.target_id).where(
                AuditLog.action == "ESCALATION_TRIGGERED",
                AuditLog.created_at >= recent_cutoff,
            )
        ).all()
    )

    escalations: list[dict[str, Any]] = []
    notifications_emitted = 0

    # Check source outage during active incidents
    offline_sources = [s.code for s in sources if s.connection_state in {"DEGRADED", "ERROR", "STALE"}]
    if offline_sources and incidents:
        escalations.append(
            {
                "rule": "DATA_SOURCE_UNAVAILABLE_DURING_EVENT",
                "target": "system:sources",
                "severity": "medium",
                "internal_policy_note": "Internal operational target only — not a statutory guarantee.",
                "detail": f"External sources degraded/stale during active incidents: {', '.join(offline_sources[:5])}.",
            }
        )

    for inc in incidents:
        w = wards.get(inc.ward_id)
        sla = w.sla_target_minutes if w else 40
        age_mins = round((now - _utc(inc.created_at)).total_seconds() / 60.0, 1)

        triggered_rules: list[str] = []
        if inc.status in {"REPORTED", "UNDER_REVIEW"} and (inc.fpi_score >= 75 or inc.severity == "critical"):
            if age_mins >= 15.0:
                triggered_rules.append(f"URGENT_UNACKNOWLEDGED ({age_mins}m >= 15m internal triage target)")
        if inc.status in {"REPORTED", "UNDER_REVIEW"} and age_mins > float(sla):
            triggered_rules.append(f"WARD_SLA_TARGET_EXCEEDED ({age_mins}m > {sla}m internal ward target)")

        temporal = analyze_incident_temporal_context(db, inc)
        if temporal["conflicting_evidence"]["has_conflicts"]:
            triggered_rules.append("CONFLICTING_INCIDENT_EVIDENCE")

        near_fac = [
            f.name
            for f in features
            if not f.is_restricted
            and (f.category or "").lower() not in {"substation", "power_grid"}
            and haversine_meters(inc.latitude, inc.longitude, f.latitude, f.longitude) <= 800.0
        ]
        if near_fac:
            triggered_rules.append(f"CRITICAL_INFRA_PROXIMITY_SCREEN ({', '.join(near_fac[:2])})")

        if triggered_rules:
            suppressed = inc.reference_code in recent_esc_targets
            item = {
                "incident_id": str(inc.id),
                "reference_code": inc.reference_code,
                "preserves_original_priority": inc.fpi_score,
                "rules_triggered": triggered_rules,
                "storm_suppressed": suppressed,
                "internal_policy_note": "Configurable internal EOC target only (not official statutory commitment).",
            }
            escalations.append(item)
            if persist_notifications and not suppressed:
                db.add(
                    Notification(
                        recipient_scope="authority",
                        category="escalation_alert",
                        severity="critical" if inc.fpi_score >= 75 else "high",
                        title=f"EOC Escalation: {inc.reference_code}",
                        message="; ".join(triggered_rules),
                        ward_id=inc.ward_id,
                        incident_id=inc.id,
                        is_forecast_advisory=False,
                    )
                )
                db.add(
                    AuditLog(
                        actor_user_id=actor.id if actor else None,
                        actor_name=actor.full_name if actor else "EOC Escalation Engine",
                        actor_role=actor.role.value if actor else "SYSTEM",
                        action="ESCALATION_TRIGGERED",
                        target_id=inc.reference_code,
                        details=f"Preserved FPI {inc.fpi_score}; rules: {'; '.join(triggered_rules)}",
                        metadata_json=item,
                    )
                )
                notifications_emitted += 1

    if persist_notifications and notifications_emitted > 0:
        db.commit()

    return {
        "evaluated_at": now.isoformat(),
        "cooldown_minutes": cooldown_minutes,
        "escalation_count": len(escalations),
        "notifications_emitted": notifications_emitted,
        "escalations": escalations,
    }


def generate_situation_report(
    db: Session,
    *,
    report_type: str = "current",
    hours_window: int = 24,
    ward_id: uuid.UUID | None = None,
    actor: User,
) -> dict[str, Any]:
    now = datetime.now(timezone.utc)
    since = now - timedelta(hours=hours_window)
    summary = get_eoc_command_summary(db, ward_id=ward_id, hours_window=None)
    incidents = db.scalars(select(Incident).where(Incident.deleted_at.is_(None)).order_by(desc(Incident.fpi_score))).all()
    if ward_id:
        incidents = [i for i in incidents if i.ward_id == ward_id]
    tasks = list_eoc_tasks(db)
    open_tasks = [t for t in tasks if t.get("status") in {"OPEN", "ACKNOWLEDGED", "IN_PROGRESS"}]
    sources = db.scalars(select(DataSource)).all()

    report_payload = {
        "report_id": f"SITREP-{now.strftime('%Y%m%d-%H%M')}-{str(uuid.uuid4())[:6].upper()}",
        "report_type": report_type,
        "generated_at": now.isoformat(),
        "reporting_period": {"start": since.isoformat(), "end": now.isoformat(), "hours": hours_window},
        "geographic_scope": str(ward_id) if ward_id else "Bengaluru Configured Sandbox Scope",
        "human_review_banner": "AUTOMATED OPERATIONAL DRAFT FOR AUTHORIZED HUMAN REVIEW ONLY — DO NOT FABRICATE MISSING FACTS.",
        "incident_summary": summary["situation_counts"],
        "referenced_incident_ids": [i.reference_code for i in incidents[:20]],
        "response_progress": {
            "total_tasks": len(tasks),
            "open_or_in_progress_tasks": len(open_tasks),
            "resolved_or_closed_incidents": sum(1 for i in incidents if i.status in {"RESOLVED", "CLOSED"}),
        },
        "weather_and_data_freshness": {
            "weather": summary["weather_context"],
            "disconnected_or_stale_sources": [
                {"code": s.code, "state": s.connection_state, "freshness": s.data_freshness}
                for s in sources
                if s.connection_state != "CONNECTED"
            ],
        },
        "unresolved_escalations": summary["unresolved_escalations"],
        "known_uncertainties": [
            "Official BBMP SWD `.inp` networks, KSNDMC rain gauges, and live vehicle CAD telemetry are NOT_CONNECTED.",
            "AI severity/CV outputs are advisory heuristics subject to wet-asphalt reflection caveats.",
        ],
    }
    db.add(
        AuditLog(
            actor_user_id=actor.id,
            actor_name=actor.full_name,
            actor_role=actor.role.value,
            action="SITUATION_REPORT_GENERATED",
            target_id=report_payload["report_id"],
            details=f"Generated {report_type} situation report referencing {len(incidents)} incident(s).",
            metadata_json={"report_id": report_payload["report_id"], "report_type": report_type},
        )
    )
    db.commit()
    return report_payload


def create_shift_handover(
    db: Session,
    *,
    outgoing_shift_label: str,
    incoming_supervisor: str,
    next_shift_priorities: list[str],
    notes: str,
    actor: User,
) -> dict[str, Any]:
    now = datetime.now(timezone.utc)
    sitrep = generate_situation_report(db, report_type="shift_handover", actor=actor)
    handover_id = f"HANDOVER-{now.strftime('%Y%m%d-%H%M')}-{str(uuid.uuid4())[:4].upper()}"
    record = {
        "handover_id": handover_id,
        "created_at": now.isoformat(),
        "outgoing_actor": actor.full_name,
        "outgoing_shift": outgoing_shift_label.strip(),
        "incoming_supervisor": incoming_supervisor.strip(),
        "open_incidents_count": sitrep["incident_summary"]["total_incidents"] - sitrep["response_progress"]["resolved_or_closed_incidents"],
        "pending_tasks_count": sitrep["response_progress"]["open_or_in_progress_tasks"],
        "escalations_count": len(sitrep["unresolved_escalations"]),
        "data_source_outages": sitrep["weather_and_data_freshness"]["disconnected_or_stale_sources"],
        "next_shift_priorities": next_shift_priorities,
        "notes": notes.strip(),
        "sitrep_reference": sitrep["report_id"],
    }
    db.add(
        AuditLog(
            actor_user_id=actor.id,
            actor_name=actor.full_name,
            actor_role=actor.role.value,
            action="SHIFT_HANDOVER_LOGGED",
            target_id=handover_id,
            details=f"Handover '{outgoing_shift_label}' -> '{incoming_supervisor}' ({record['open_incidents_count']} open).",
            metadata_json=record,
        )
    )
    db.commit()
    return record


async def manage_public_advisory_workflow(
    db: Session,
    *,
    action: str,
    advisory_id: str | None,
    title: str | None,
    message: str | None,
    severity: str,
    source_attribution: str,
    ward_id: uuid.UUID | None,
    incident_id: uuid.UUID | None,
    expires_hours: int,
    actor: User,
) -> dict[str, Any]:
    """
    Controlled Public Information Workflow: draft -> approve_publish -> retract.
    Requires OPERATOR or ADMIN role strictly. AI never publishes autonomously.
    """
    now = datetime.now(timezone.utc)
    adv_id = advisory_id or f"ADV-{str(uuid.uuid4())[:8].upper()}"

    if action == "draft":
        draft = {
            "advisory_id": adv_id,
            "state": "DRAFT",
            "authority_classification": "AUTHORITY_DRAFT_UNPUBLISHED",
            "title": (title or "Flood Advisory Draft").strip(),
            "message": (message or "").strip(),
            "severity": severity,
            "source_attribution": source_attribution.strip(),
            "ward_id": str(ward_id) if ward_id else None,
            "incident_id": str(incident_id) if incident_id else None,
            "expires_at": (now + timedelta(hours=expires_hours)).isoformat(),
            "created_by": actor.full_name,
            "updated_at": now.isoformat(),
        }
        db.add(
            AuditLog(
                actor_user_id=actor.id,
                actor_name=actor.full_name,
                actor_role=actor.role.value,
                action="PUBLIC_ADVISORY_DRAFTED",
                target_id=adv_id,
                details=f"Drafted advisory '{draft['title']}'",
                metadata_json=draft,
            )
        )
        db.commit()
        return draft

    if action == "approve_publish":
        notif = Notification(
            recipient_scope="all",
            category="confirmed_incident",
            severity=severity,
            title=f"[Approved Advisory] {(title or 'Ward Advisory').strip()}",
            message=(
                f"{(message or '').strip()} "
                f"(Source: {source_attribution.strip()} • Valid until {(now + timedelta(hours=expires_hours)).strftime('%Y-%m-%d %H:%M UTC')}. "
                "For real life-safety emergencies call 112 / BBMP 1533.)"
            ),
            ward_id=ward_id,
            incident_id=incident_id,
            is_forecast_advisory=False,
        )
        db.add(notif)
        db.flush()
        pub = {
            "advisory_id": adv_id,
            "notification_id": str(notif.id),
            "state": "PUBLISHED",
            "authority_classification": "AUTHORITY_APPROVED_PLATFORM_ADVISORY",
            "title": notif.title,
            "message": notif.message,
            "approved_by": actor.full_name,
            "published_at": now.isoformat(),
            "expires_at": (now + timedelta(hours=expires_hours)).isoformat(),
        }
        db.add(
            AuditLog(
                actor_user_id=actor.id,
                actor_name=actor.full_name,
                actor_role=actor.role.value,
                action="PUBLIC_ADVISORY_PUBLISHED",
                target_id=adv_id,
                details=f"Approved & published public advisory {adv_id} -> Notification {notif.id}",
                metadata_json=pub,
            )
        )
        db.commit()
        await ws_manager.broadcast_event("alert.published", {"advisory_id": adv_id, "title": notif.title})
        return pub

    if action == "retract":
        retract_rec = {
            "advisory_id": adv_id,
            "state": "RETRACTED",
            "retracted_by": actor.full_name,
            "reason": (message or "Retracted / superseded by operator").strip(),
            "retracted_at": now.isoformat(),
        }
        db.add(
            AuditLog(
                actor_user_id=actor.id,
                actor_name=actor.full_name,
                actor_role=actor.role.value,
                action="PUBLIC_ADVISORY_RETRACTED",
                target_id=adv_id,
                details=f"Retracted public advisory {adv_id}: {retract_rec['reason']}",
                metadata_json=retract_rec,
            )
        )
        db.commit()
        return retract_rec

    raise ValueError(f"Unsupported advisory action '{action}'.")


def record_post_event_review(
    db: Session,
    *,
    incident: Incident,
    documented_impact: str,
    response_delay_notes: str,
    preventive_actions: list[str],
    hotspot_recurrence_confirmed: bool,
    actor: User,
) -> dict[str, Any]:
    now = datetime.now(timezone.utc)
    review_id = f"POSTREV-{incident.reference_code}-{str(uuid.uuid4())[:4].upper()}"
    review = {
        "review_id": review_id,
        "incident_id": str(incident.id),
        "reference_code": incident.reference_code,
        "documented_impact": documented_impact.strip(),
        "impact_separation_note": "Observed documented outcome kept distinct from estimated prior AI exposure.",
        "response_delay_notes": response_delay_notes.strip(),
        "preventive_actions": preventive_actions,
        "hotspot_recurrence_confirmed": hotspot_recurrence_confirmed,
        "safety_disclaimer": "Closing or reviewing a software record NEVER guarantees a physical street is dry or safe.",
        "reviewed_by": actor.full_name,
        "reviewed_at": now.isoformat(),
    }
    record_event_and_audit(
        db,
        incident_id=incident.id,
        actor=actor,
        actor_name=actor.full_name,
        actor_role=actor.role.value,
        event_type="post_event_reviewed",
        title="Post-Event Recovery & Lessons Logged",
        description=f"{documented_impact.strip()} | Preventive: {', '.join(preventive_actions[:3])}",
        audit_action="POST_EVENT_REVIEW_LOGGED",
        target_id=review_id,
        is_public_to_citizen=False,
    )
    db.commit()
    return review
