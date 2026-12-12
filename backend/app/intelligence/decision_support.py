"""
Phase 15 Response Decision Support Engine.
Produces explainable, human-in-the-loop operator recommendations anchored to real DB records.
STRICT GUARDRAIL: Advisory only — NEVER auto-dispatches units, closes grievances, or certifies road safety.
"""
from datetime import datetime, timezone
from typing import Any

from sqlalchemy import select
from sqlalchemy.orm import Session

from app.intelligence.temporal import analyze_incident_temporal_context
from app.models import (
    AIAssessment,
    DuplicateSuggestion,
    GeospatialFeature,
    Incident,
    RiskAssessment,
    Ward,
)
from app.services.incident_service import haversine_meters

RESTRICTED_PUBLIC_INFRA = {"substation", "power_grid"}


def generate_operator_recommendations(db: Session, incident: Incident) -> dict[str, Any]:
    now = datetime.now(timezone.utc)
    ward = db.get(Ward, incident.ward_id)
    latest_ai = db.scalar(
        select(AIAssessment)
        .where(AIAssessment.incident_id == incident.id)
        .order_by(AIAssessment.version_number.desc())
    )
    latest_risk = db.scalar(
        select(RiskAssessment)
        .where(RiskAssessment.incident_id == incident.id)
        .order_by(RiskAssessment.version_number.desc())
    )
    pending_dups = db.scalars(
        select(DuplicateSuggestion).where(
            DuplicateSuggestion.operator_decision == "pending",
            (DuplicateSuggestion.source_incident_id == incident.id)
            | (DuplicateSuggestion.candidate_incident_id == incident.id),
        )
    ).all()
    temporal = analyze_incident_temporal_context(db, incident)

    # Check nearby critical facilities & road segments from GeospatialFeature store
    features = db.scalars(
        select(GeospatialFeature).where(
            GeospatialFeature.feature_type.in_(["critical_facility", "hospital", "school", "road_segment"])
        )
    ).all()
    nearby_facilities: list[dict[str, Any]] = []
    nearby_roads: list[dict[str, Any]] = []
    for f in features:
        props = f.properties_json if isinstance(f.properties_json, dict) else {}
        cat = str(props.get("category") or f.feature_type or "").lower()
        is_restricted = bool(props.get("is_restricted", False))
        if is_restricted or cat in RESTRICTED_PUBLIC_INFRA:
            continue
        dist_m = haversine_meters(incident.latitude, incident.longitude, f.latitude, f.longitude)
        if f.feature_type == "road_segment" and dist_m <= 600.0:
            nearby_roads.append({"name": f.name, "distance_meters": round(dist_m, 1)})
        elif f.feature_type != "road_segment" and dist_m <= 1200.0:
            nearby_facilities.append(
                {"name": f.name, "category": cat or f.feature_type, "distance_meters": round(dist_m, 1)}
            )

    recommendations: list[dict[str, Any]] = []
    stale_sources = temporal["staleness"]["unavailable_external_telemetry"]
    freshness_summary = (
        f"Incident updated {temporal['observed_timeline']['minutes_since_last_update']}m ago; "
        f"{len(stale_sources)} external feeds disconnected/stale ({', '.join(stale_sources[:4])})."
    )

    # 1. Urgent review recommendation
    if (
        incident.severity == "critical"
        or (latest_risk and latest_risk.emergency_override_applied)
        or incident.fpi_score >= 75
    ) and incident.status in {"REPORTED", "UNDER_REVIEW"}:
        recommendations.append(
            {
                "recommendation_type": "review_urgent_incident",
                "priority": "URGENT",
                "title": "Immediate Human Verification Required",
                "reason": (
                    f"Incident {incident.reference_code} carries FPI {incident.fpi_score}/100 ({incident.rank_band}) "
                    + ("with emergency life-safety override active." if (latest_risk and latest_risk.emergency_override_applied) else f"and severity '{incident.severity}'.")
                ),
                "supporting_evidence": [
                    f"Incident {incident.reference_code}",
                    f"RiskAssessment v{latest_risk.version_number if latest_risk else 1}",
                ],
                "confidence": round(float(latest_ai.confidence_score), 2) if latest_ai else 0.5,
                "data_freshness": freshness_summary,
                "limitations": "AI triage scores are uncalibrated demonstration weights; human review holds final authority.",
                "suggested_human_action": "Open Evidence Review, verify citizen submission details, and assign QRT if validated.",
                "requires_human_approval": True,
            }
        )

    # 2. Overdue unacknowledged SLA recommendation
    if temporal["staleness"]["is_unacknowledged_overdue"] or temporal["staleness"]["is_stale_incident"]:
        recommendations.append(
            {
                "recommendation_type": "review_overdue_response",
                "priority": "HIGH",
                "title": "Review Overdue / Stale Incident SLA",
                "reason": (
                    f"Elapsed time ({temporal['observed_timeline']['age_minutes']} min) exceeds ward SLA target "
                    f"({temporal['staleness']['ward_sla_target_minutes']} min) or lacks updates for >120 min."
                ),
                "supporting_evidence": [f"Ward {ward.code if ward else 'unknown'} SLA ledger"],
                "confidence": 0.92,
                "data_freshness": freshness_summary,
                "limitations": "SLA timer reflects synthetic/pilot database timestamps rather than external CAD telemetry.",
                "suggested_human_action": "Confirm status with field unit or log updated response milestone in Timeline.",
                "requires_human_approval": True,
            }
        )

    # 3. Conflicting evidence investigation
    if temporal["conflicting_evidence"]["has_conflicts"]:
        recommendations.append(
            {
                "recommendation_type": "investigate_conflicting_reports",
                "priority": "HIGH",
                "title": "Investigate Conflicting Citizen / Vision Signals",
                "reason": "; ".join(c["detail"] for c in temporal["conflicting_evidence"]["conflicts"]),
                "supporting_evidence": [c["conflict_type"] for c in temporal["conflicting_evidence"]["conflicts"]],
                "confidence": round(float(latest_ai.confidence_score), 2) if latest_ai else 0.45,
                "data_freshness": freshness_summary,
                "limitations": "Current CV heuristics are prone to wet-asphalt reflection traps (4/4 synthetic FPs) and night glare.",
                "suggested_human_action": "Inspect original citizen photo via signed URL and check verbatim EN/KN/TE/HI text.",
                "requires_human_approval": True,
            }
        )

    # 4. Duplicate merge suggestion
    if pending_dups:
        best = max(pending_dups, key=lambda d: d.similarity_score)
        recommendations.append(
            {
                "recommendation_type": "merge_likely_duplicates",
                "priority": "MEDIUM",
                "title": f"Review {len(pending_dups)} Likely Duplicate / Related Candidate(s)",
                "reason": (
                    f"Top candidate ({best.match_classification}, similarity {best.similarity_score}, "
                    f"{round(best.distance_meters, 1)}m apart): {', '.join(best.reasons_json[:2])}."
                ),
                "supporting_evidence": [f"DuplicateSuggestion {best.id}"],
                "confidence": round(float(best.similarity_score), 2),
                "data_freshness": freshness_summary,
                "limitations": "Geo/text proximity alone can match distinct hazards on parallel streets; inspect evidence before merging.",
                "suggested_human_action": "Confirm merge cleanly in Duplicate Review (preserves all original citizen reports).",
                "requires_human_approval": True,
            }
        )

    # 5. Jurisdiction verification recommendation
    if incident.jurisdiction_requires_verification:
        recommendations.append(
            {
                "recommendation_type": "verify_jurisdiction",
                "priority": "MEDIUM",
                "title": f"Verify Lead Department ({incident.recommended_department_code})",
                "reason": (
                    f"Rule router proposed '{incident.recommended_department_code}' "
                    f"(confidence {round(incident.jurisdiction_confidence, 2)}); official municipal boundary verification pending."
                ),
                "supporting_evidence": [f"Category '{incident.category}' rule map"],
                "confidence": round(float(incident.jurisdiction_confidence), 2),
                "data_freshness": freshness_summary,
                "limitations": "Official BBMP SWD vs BWSSB vs BTP boundary MoU not integrated yet.",
                "suggested_human_action": "Confirm or override lead department in Jurisdiction view prior to Mode B complaint prep.",
                "requires_human_approval": True,
            }
        )

    # 6. Request additional evidence if photo unclear or absent
    quality = latest_ai.quality_json if latest_ai else {}
    if not quality or quality.get("is_blurry") or quality.get("is_low_light") or quality.get("is_corrupted"):
        recommendations.append(
            {
                "recommendation_type": "request_additional_evidence",
                "priority": "LOW",
                "title": "Request Safer / Clearer Follow-Up Evidence",
                "reason": "Attached photo is missing, blurry, low-light, or flagged by visual quality gate.",
                "supporting_evidence": [f"Quality flags: blurry={quality.get('is_blurry')}, low_light={quality.get('is_low_light')}"],
                "confidence": 0.78,
                "data_freshness": freshness_summary,
                "limitations": "Citizens must never be asked to approach deep water or active traffic to re-photograph.",
                "suggested_human_action": "Dispatch nearby field unit for safe inspection or send safe-distance photo request.",
                "requires_human_approval": True,
            }
        )

    # 7 & 8. Critical facility & road proximity checks
    if nearby_facilities:
        recommendations.append(
            {
                "recommendation_type": "check_critical_infrastructure",
                "priority": "MEDIUM",
                "title": f"Check {len(nearby_facilities)} Nearby Public Facility(ies)",
                "reason": "Registered hospitals/schools/facilities sit within 1,200m of reported coordinates.",
                "supporting_evidence": [f"{f['name']} ({f['distance_meters']}m)" for f in nearby_facilities[:3]],
                "confidence": 0.7,
                "data_freshness": freshness_summary,
                "limitations": "Facility coverage depends on cached OSM / ingested geospatial datasets; incomplete registry possible.",
                "suggested_human_action": "Verify access-road clearance for nearby essential facilities.",
                "requires_human_approval": True,
            }
        )

    if nearby_roads:
        recommendations.append(
            {
                "recommendation_type": "review_affected_roads",
                "priority": "MEDIUM",
                "title": f"Review {len(nearby_roads)} Nearby Road Segment(s)",
                "reason": "Mapped road centerlines fall within 600m of reported waterlogging.",
                "supporting_evidence": [f"{r['name']} ({r['distance_meters']}m)" for r in nearby_roads[:3]],
                "confidence": 0.68,
                "data_freshness": freshness_summary,
                "limitations": "Unobserved road segments are NEVER certified safe; OSM Overpass coverage may be partial.",
                "suggested_human_action": "Coordinate traffic diversion assessment with BTP if carriageway blockage confirmed.",
                "requires_human_approval": True,
            }
        )

    return {
        "incident_id": str(incident.id),
        "reference_code": incident.reference_code,
        "generated_at": now.isoformat(),
        "policy_notice": (
            "Human-in-the-loop Decision Support ONLY. AI never dispatches emergency units, closes complaints, or declares roads safe."
        ),
        "recommendation_count": len(recommendations),
        "recommendations": recommendations,
    }
