"""
Versioned Multi-Agency Incident Routing Engine.
Evaluates ward zone, category, severity, critical facility proximity, and team availability.
Maintains complete auditability, human override readiness, and strict anti-auto-dispatch controls.
"""
from datetime import datetime, timezone
from typing import Any
import uuid

from sqlalchemy import desc, select
from sqlalchemy.orm import Session

from app.models import AgencyRoutingRule, AuditLog, GeospatialFeature, Incident, Team, User, Ward
from app.services.incident_service import haversine_meters

DEFAULT_ROUTING_RULES: tuple[dict[str, Any], ...] = (
    {
        "rule_code": "R-SWD-CORE",
        "version": "1.0.0",
        "category": "drain_overflow",
        "zone": "ALL",
        "severity_min": "low",
        "target_department_code": "BBMP_SWD",
        "secondary_department_codes": ["BBMP_ROADS"],
        "escalation_department_code": "KSDMA_EOC",
        "priority_weight": 100,
        "notes": "Stormwater drain blockages & rajakaluve overflows route primarily to BBMP SWD.",
    },
    {
        "rule_code": "R-UNDERPASS-SAFETY",
        "version": "1.0.0",
        "category": "underpass_submersion",
        "zone": "ALL",
        "severity_min": "medium",
        "target_department_code": "BTP_TRAFFIC",
        "secondary_department_codes": ["BBMP_ROADS", "FIRE_RESCUE"],
        "escalation_department_code": "KSDMA_EOC",
        "priority_weight": 140,
        "notes": "Submerged underpasses require traffic diversion coordination & BBMP dewatering pumps.",
    },
    {
        "rule_code": "R-ROAD-WATERLOG",
        "version": "1.0.0",
        "category": "road_waterlogging",
        "zone": "ALL",
        "severity_min": "low",
        "target_department_code": "BBMP_ROADS",
        "secondary_department_codes": ["BBMP_SWD"],
        "escalation_department_code": "KSDMA_EOC",
        "priority_weight": 95,
        "notes": "Carriageway ponding routes to BBMP Roads with SWD inlet inspection support.",
    },
    {
        "rule_code": "R-POWER-HAZARD",
        "version": "1.0.0",
        "category": "electrical_hazard",
        "zone": "ALL",
        "severity_min": "low",
        "target_department_code": "BESCOM",
        "secondary_department_codes": ["FIRE_RESCUE", "BBMP_SWD"],
        "escalation_department_code": "KSDMA_EOC",
        "priority_weight": 150,
        "notes": "Floodwater near transformers/feeders requires immediate BESCOM utility coordination.",
    },
    {
        "rule_code": "R-DEFAULT-FALLBACK",
        "version": "1.0.0",
        "category": "*",
        "zone": "ALL",
        "severity_min": "low",
        "target_department_code": "BBMP_SWD",
        "secondary_department_codes": ["BBMP_ROADS"],
        "escalation_department_code": "KSDMA_EOC",
        "priority_weight": 10,
        "notes": "Baseline urban flood fallback when specialized category rule unavailable.",
    },
)

_SEV_RANK = {"low": 1, "medium": 2, "high": 3, "critical": 4}


def ensure_routing_rules_seeded(db: Session) -> list[AgencyRoutingRule]:
    existing = db.scalars(select(AgencyRoutingRule)).all()
    if not existing:
        now = datetime.now(timezone.utc)
        for r in DEFAULT_ROUTING_RULES:
            db.add(AgencyRoutingRule(**r, effective_from=now, official_verified=False, is_active=True))
        db.commit()
    return db.scalars(
        select(AgencyRoutingRule)
        .where(AgencyRoutingRule.is_active.is_(True))
        .order_by(desc(AgencyRoutingRule.priority_weight))
    ).all()


def evaluate_multi_agency_routing(
    db: Session,
    *,
    incident_id: uuid.UUID,
    actor: User | None = None,
) -> dict[str, Any]:
    inc = db.get(Incident, incident_id)
    if not inc:
        raise ValueError("Incident not found for routing evaluation.")

    rules = ensure_routing_rules_seeded(db)
    ward = db.get(Ward, inc.ward_id) if inc.ward_id else None
    ward_zone = ward.zone if ward else "ALL"
    now = datetime.now(timezone.utc)
    inc_sev_num = _SEV_RANK.get(inc.severity.lower(), 2)

    matched_rule: AgencyRoutingRule | None = None
    for rule in rules:
        eff_from = rule.effective_from if rule.effective_from.tzinfo else rule.effective_from.replace(tzinfo=timezone.utc)
        if eff_from > now:
            continue
        if rule.effective_to:
            eff_to = rule.effective_to if rule.effective_to.tzinfo else rule.effective_to.replace(tzinfo=timezone.utc)
            if now > eff_to:
                continue
        if rule.category not in {inc.category, "*"}:
            continue
        if rule.zone not in {ward_zone, "ALL"}:
            continue
        if inc_sev_num < _SEV_RANK.get(rule.severity_min.lower(), 1):
            continue
        matched_rule = rule
        break

    primary_dept = matched_rule.target_department_code if matched_rule else inc.recommended_department_code
    secondary = list(matched_rule.secondary_department_codes) if matched_rule else []
    escalation_dept = matched_rule.escalation_department_code if matched_rule else "KSDMA_EOC"

    # Proximity check to non-restricted civic infrastructure (hospitals / transit hubs within 1.5 km)
    features = db.scalars(select(GeospatialFeature)).all()
    nearby_civic: list[str] = []
    for f in features:
        props = f.properties_json if isinstance(f.properties_json, dict) else {}
        if props.get("is_restricted") or f.feature_type in {"substation", "power_grid"}:
            continue
        if f.feature_type in {"hospital", "critical_facility"} and haversine_meters(inc.latitude, inc.longitude, f.latitude, f.longitude) <= 1500.0:
            nearby_civic.append(f.name)

    if inc.severity.lower() in {"critical", "high"} or nearby_civic:
        if "FIRE_RESCUE" not in secondary and primary_dept != "FIRE_RESCUE":
            secondary.append("FIRE_RESCUE")

    available_teams = db.scalars(
        select(Team).where(Team.department_code == primary_dept, Team.status == "available")
    ).all()

    explanation = (
        f"Matched rule {matched_rule.rule_code}@v{matched_rule.version} for category='{inc.category}', "
        f"zone='{ward_zone}', severity='{inc.severity}' -> primary '{primary_dept}'. "
        + (f"Nearby civic facilities ({len(nearby_civic)}) escalated secondary coordination." if nearby_civic else "")
    ).strip()

    if actor:
        db.add(
            AuditLog(
                actor_user_id=actor.id,
                actor_name=actor.full_name,
                actor_role=actor.role.value,
                action="MULTI_AGENCY_ROUTING_EVALUATED",
                target_id=inc.reference_code,
                details=explanation,
            )
        )
        db.commit()

    return {
        "incident_id": str(inc.id),
        "incident_reference": inc.reference_code,
        "rule_code": matched_rule.rule_code if matched_rule else "FALLBACK",
        "rule_version": matched_rule.version if matched_rule else "1.0.0",
        "primary_department_code": primary_dept,
        "secondary_department_codes": secondary,
        "escalation_department_code": escalation_dept,
        "nearby_critical_facilities_count": len(nearby_civic),
        "available_demo_teams_in_primary": [t.code for t in available_teams],
        "auto_dispatch_executed": False,
        "requires_human_confirmation": True,
        "official_mapping_verified": matched_rule.official_verified if matched_rule else False,
        "explanation": explanation,
    }
