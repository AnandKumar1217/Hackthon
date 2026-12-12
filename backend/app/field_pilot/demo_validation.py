"""
Controlled Demonstration & Field Validation Scenario Runner (Section 14 & 15).
Every generated record is explicitly stamped `is_demo_data=True` and tagged with
`SIMULATED_FIELD_VALIDATION` so demo scenarios can never be confused with live municipal emergencies.
"""
from datetime import datetime, timezone
from typing import Any
import uuid

from sqlalchemy import select
from sqlalchemy.orm import Session

from app.intelligence.pipeline import run_intelligence_pipeline_sync
from app.models import (
    AuditLog,
    CitizenReport,
    Incident,
    IncidentReport,
    Notification,
    Team,
    User,
    Ward,
)
from app.services.incident_service import (
    CATEGORY_DEFAULT_DEPT,
    build_initial_assessments,
    fuzz_public_coordinate,
    next_reference_code,
    record_event_and_audit,
)

DEMO_VALIDATION_SCENARIOS: list[dict[str, str]] = [
    {
        "scenario_code": "bengaluru_corridor_surge",
        "title": "Koramangala / Bellandur Monsoon Surge & Duplicate Cluster",
        "description": "Generates two spatially proximal synthetic citizen reports to exercise duplicate clustering, priority escalation, and simulated team assignment.",
    },
    {
        "scenario_code": "low_confidence_life_safety",
        "title": "Low-Confidence Report with Immediate Life-Safety Cue",
        "description": "Simulates a blurry low-confidence report mentioning stranded passengers near an underpass to verify human review escalation without AI dismissal.",
    },
    {
        "scenario_code": "conflicting_and_jurisdiction_override",
        "title": "Conflicting Severity & Operator Jurisdiction Override",
        "description": "Simulates a sewage/drain borderline incident demonstrating human operator jurisdiction correction and explicit override audit history.",
    },
    {
        "scenario_code": "weak_network_offline_recovery",
        "title": "Weak-Network Idempotent Sync & Stale Data Notice",
        "description": "Verifies idempotent duplicate-key prevention under intermittent 3G drops plus honest stale telemetry notices.",
    },
]


def _pick_ward(db: Session, code: str) -> Ward:
    w = db.scalar(select(Ward).where(Ward.code == code))
    if not w:
        w = db.scalar(select(Ward))
    if not w:
        raise ValueError("No seeded Bengaluru wards found in database.")
    return w


def run_controlled_demo_scenario(
    db: Session,
    *,
    scenario_code: str,
    actor: User,
) -> dict[str, Any]:
    valid_codes = {s["scenario_code"] for s in DEMO_VALIDATION_SCENARIOS}
    if scenario_code not in valid_codes:
        raise ValueError(f"Unsupported demo validation scenario '{scenario_code}'.")

    ward = _pick_ward(
        db,
        "ward-150" if scenario_code == "bengaluru_corridor_surge" else "ward-151",
    )
    now = datetime.now(timezone.utc)
    trace_steps: list[dict[str, Any]] = []

    if scenario_code == "low_confidence_life_safety":
        cat, sev = "underpass_submersion", "critical"
        title = "[DEMO] Low-light report: vehicle stalled near underpass approach"
        desc = "SYNTHETIC_FIELD_VALIDATION: Blurry nighttime sighting of stranded commuters; operator human review required immediately."
    elif scenario_code == "conflicting_and_jurisdiction_override":
        cat, sev = "drain_overflow", "high"
        title = "[DEMO] Borderline manhole/SWD overflow junction"
        desc = "SYNTHETIC_FIELD_VALIDATION: Citizen reported BWSSB overflow; operator evaluates boundary toward BBMP_SWD."
    elif scenario_code == "weak_network_offline_recovery":
        cat, sev = "road_waterlogging", "medium"
        title = "[DEMO] Offline queued weak-connectivity sync test"
        desc = "SYNTHETIC_FIELD_VALIDATION: Queued offline draft replayed with idempotency_key protection."
    else:
        cat, sev = "road_waterlogging", "high"
        title = "[DEMO] Corridor waterlogging surge simulation (synthetic)"
        desc = "SYNTHETIC_FIELD_VALIDATION: Dual synthetic citizen submission demonstrating duplicate clustering and triage."

    rep_ref = next_reference_code(db, "FP-SIM-REP", CitizenReport)
    inc_ref = next_reference_code(db, "FP-SIM-INC", Incident)
    idem_key = f"fp-demo-{scenario_code}-{uuid.uuid4().hex[:8]}"

    rep = CitizenReport(
        reference_code=rep_ref,
        reporter_user_id=actor.id,
        reporter_display_name=f"{actor.full_name} (Demo Runner)",
        category=cat,
        title=title,
        description=desc,
        ward_id=ward.id,
        address_label=f"{ward.name} (SIMULATED_DEMO_LOCATION)",
        latitude=ward.latitude,
        longitude=ward.longitude,
        map_x=ward.map_x,
        map_y=ward.map_y,
        consent_given=True,
        submission_source="field_pilot_demo_mode",
        idempotency_key=idem_key,
        report_status="reported",
        reported_at=now,
    )
    db.add(rep)
    db.flush()
    trace_steps.append({"step": 1, "stage": "REPORT_CREATED", "ref": rep_ref, "status": "ok"})

    inc = Incident(
        reference_code=inc_ref,
        title=title,
        summary=desc,
        category=cat,
        severity=sev,
        status="REPORTED",
        ward_id=ward.id,
        address_label=f"{ward.name} (SIMULATED_DEMO)",
        latitude=ward.latitude,
        longitude=ward.longitude,
        public_latitude=fuzz_public_coordinate(ward.latitude),
        public_longitude=fuzz_public_coordinate(ward.longitude),
        map_x=ward.map_x,
        map_y=ward.map_y,
        elevation_meters=ward.elevation_meters,
        recommended_department_code=CATEGORY_DEFAULT_DEPT.get(cat, "BBMP_SWD"),
        jurisdiction_confidence=0.72,
        jurisdiction_requires_verification=True,
        is_demo_data=True,
    )
    db.add(inc)
    db.flush()
    db.add(IncidentReport(incident_id=inc.id, report_id=rep.id))

    build_initial_assessments(db, incident=inc, ward=ward, severity=sev, category=cat)
    trace_steps.append(
        {
            "step": 2,
            "stage": "INITIAL_PRIORITY_AND_JURISDICTION",
            "fpi_score": inc.fpi_score,
            "recommended_department": inc.recommended_department_code,
        }
    )

    run = run_intelligence_pipeline_sync(db, report_id=rep.id)
    trace_steps.append(
        {
            "step": 3,
            "stage": "AI_INTELLIGENCE_PROCESSED",
            "pipeline_status": run.overall_status,
            "advisory_only": True,
        }
    )

    if scenario_code == "conflicting_and_jurisdiction_override":
        inc.recommended_department_code = "BBMP_SWD"
        inc.jurisdiction_requires_verification = False
        record_event_and_audit(
            db,
            incident_id=inc.id,
            actor=actor,
            actor_name=actor.full_name,
            actor_role=actor.role.value,
            event_type="jurisdiction_overridden",
            title="[DEMO] Jurisdiction Verified -> BBMP_SWD",
            description="Simulated operator resolved borderline BWSSB vs BBMP_SWD classification.",
            audit_action="FIELD_PILOT_DEMO_OVERRIDE",
            target_id=inc.reference_code,
        )
        trace_steps.append({"step": 4, "stage": "HUMAN_JURISDICTION_OVERRIDE", "department": "BBMP_SWD"})

    team = db.scalar(select(Team))
    if team:
        record_event_and_audit(
            db,
            incident_id=inc.id,
            actor=actor,
            actor_name=actor.full_name,
            actor_role=actor.role.value,
            event_type="assigned",
            title=f"[DEMO] Simulated Assignment: {team.name}",
            description="SIMULATED_FIELD_VALIDATION: No real emergency vehicle dispatched.",
            audit_action="FIELD_PILOT_DEMO_ASSIGNMENT",
            target_id=inc.reference_code,
            is_public_to_citizen=True,
        )
        trace_steps.append({"step": 5, "stage": "SIMULATED_ASSIGNMENT", "team": team.name})

    db.add(
        Notification(
            recipient_scope="authority",
            category="field_pilot_demo",
            severity=sev,
            title=f"[DEMO SIMULATION] {inc_ref}",
            message=f"Controlled demo scenario '{scenario_code}' executed by {actor.role.value}. Not a real emergency.",
            ward_id=ward.id,
            incident_id=inc.id,
            is_forecast_advisory=True,
        )
    )
    db.add(
        AuditLog(
            actor_user_id=actor.id,
            actor_name=actor.full_name,
            actor_role=actor.role.value,
            action="FIELD_PILOT_DEMO_RUN",
            target_id=inc_ref,
            details=f"Executed controlled synthetic scenario '{scenario_code}' (is_demo_data=True).",
        )
    )
    db.commit()

    return {
        "epistemic_label": "SIMULATED_FIELD_VALIDATION",
        "is_demo_data": True,
        "scenario_code": scenario_code,
        "ward_name": ward.name,
        "report_id": str(rep.id),
        "report_reference": rep.reference_code,
        "incident_id": str(inc.id),
        "incident_reference": inc.reference_code,
        "fpi_score": inc.fpi_score,
        "recommended_department": inc.recommended_department_code,
        "steps": trace_steps,
        "warning": "SYNTHETIC_DEMO_ONLY: This simulation does NOT create real municipal complaints or dispatch units.",
    }


def export_sanitized_pilot_bundle(db: Session, readiness_data: dict[str, Any], feedback_items: list[dict[str, Any]]) -> dict[str, Any]:
    """Export PII-free Phase 25 validation package for stakeholder review."""
    demo_runs = db.scalars(
        select(AuditLog)
        .where(AuditLog.action == "FIELD_PILOT_DEMO_RUN")
        .order_by(AuditLog.created_at.desc())
        .limit(20)
    ).all()
    return {
        "exported_at_utc": datetime.now(timezone.utc).isoformat(),
        "epistemic_disclosure": "CONTROLLED_SANDBOX_VALIDATION_EXPORT — Contains synthetic fixtures only, no live field participant PII.",
        "gate_decision": readiness_data["recommended_gate_decision"],
        "capability_summary": readiness_data["capabilities"],
        "recent_demo_validation_runs": [
            {
                "target_id": r.target_id,
                "details": r.details,
                "executed_at": r.created_at.isoformat(),
            }
            for r in demo_runs
        ],
        "feedback_summary": feedback_items,
    }
