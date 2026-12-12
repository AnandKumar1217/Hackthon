"""
Phase 22 Smart City & Government Integration Gateway Router.
Mounted at /api/v1/government-gateway/*.
Never exposes real secrets or allows demo users to trigger real government APIs.
"""
from datetime import datetime, timezone
from typing import Any
import uuid

from fastapi import APIRouter, Depends, HTTPException, Query, status
from pydantic import BaseModel, Field
from sqlalchemy import desc, select
from sqlalchemy.orm import Session

from app.core.database import get_db
from app.core.dependencies import require_roles
from app.government_gateway.core.registry import (
    EXTENDED_ROLE_MATRIX,
    INTEGRATION_READINESS_STATES,
    get_stakeholder_capability_matrix,
)
from app.government_gateway.events.outbox import dispatch_outbox_event, retry_outbox_event
from app.government_gateway.routing.engine import ensure_routing_rules_seeded, evaluate_multi_agency_routing
from app.government_gateway.simulator.engine import SIMULATOR_SCENARIOS, run_controlled_integration_simulation
from app.models import (
    AgencyRoutingRule,
    AuditLog,
    GovernmentGatewayAudit,
    Incident,
    IntegrationOutboxEvent,
    OfficialComplaint,
    User,
    UserRole,
)

router = APIRouter(prefix="/government-gateway", tags=["Phase 22 Smart City & Government Gateway"])


@router.get("/stakeholders")
def list_stakeholder_capabilities(
    _actor: User = Depends(require_roles(UserRole.RESPONDER, UserRole.OPERATOR, UserRole.ADMIN)),
):
    return {
        "readiness_states": list(INTEGRATION_READINESS_STATES),
        "role_matrix": EXTENDED_ROLE_MATRIX,
        "stakeholders": get_stakeholder_capability_matrix(),
        "disclosure": (
            "Integration readiness assessment ONLY — does NOT represent active government partnerships, "
            "MOUs, or live statutory dispatch connections."
        ),
    }


@router.get("/overview")
def get_government_gateway_overview(
    _actor: User = Depends(require_roles(UserRole.OPERATOR, UserRole.ADMIN)),
    db: Session = Depends(get_db),
):
    rules = ensure_routing_rules_seeded(db)
    complaints = db.scalars(select(OfficialComplaint).order_by(desc(OfficialComplaint.created_at)).limit(25)).all()
    events = db.scalars(select(IntegrationOutboxEvent).order_by(desc(IntegrationOutboxEvent.created_at)).limit(30)).all()
    audits = db.scalars(select(GovernmentGatewayAudit).order_by(desc(GovernmentGatewayAudit.created_at)).limit(30)).all()

    return {
        "generated_at": datetime.now(timezone.utc).isoformat(),
        "readiness_states": list(INTEGRATION_READINESS_STATES),
        "role_matrix": EXTENDED_ROLE_MATRIX,
        "stakeholders": get_stakeholder_capability_matrix(),
        "simulator_scenarios": list(SIMULATOR_SCENARIOS),
        "routing_rules": [
            {
                "id": str(r.id),
                "rule_code": r.rule_code,
                "version": r.version,
                "category": r.category,
                "zone": r.zone,
                "severity_min": r.severity_min,
                "target_department_code": r.target_department_code,
                "secondary_department_codes": r.secondary_department_codes,
                "escalation_department_code": r.escalation_department_code,
                "priority_weight": r.priority_weight,
                "official_verified": r.official_verified,
                "effective_from": r.effective_from.isoformat(),
            }
            for r in rules
        ],
        "complaint_handoffs": [
            {
                "id": str(c.id),
                "incident_id": str(c.incident_id),
                "package_reference": c.package_reference,
                "external_reference_id": c.external_reference_id,
                "gateway_name": c.gateway_name,
                "integration_status": c.integration_status,
                "submission_mode": c.submission_mode,
                "department_code": c.department_code,
                "status": c.status,
                "updated_at": c.updated_at.isoformat(),
            }
            for c in complaints
        ],
        "outbox_events": [
            {
                "id": str(e.id),
                "idempotency_key": e.idempotency_key,
                "correlation_id": e.correlation_id,
                "event_type": e.event_type,
                "target_provider_code": e.target_provider_code,
                "delivery_status": e.delivery_status,
                "attempt_count": e.attempt_count,
                "max_attempts": e.max_attempts,
                "last_error": e.last_error,
                "is_simulated": e.is_simulated,
                "created_at": e.created_at.isoformat(),
            }
            for e in events
        ],
        "gateway_audits": [
            {
                "id": str(a.id),
                "provider_code": a.provider_code,
                "operation": a.operation,
                "correlation_id": a.correlation_id,
                "status": a.status,
                "is_simulated": a.is_simulated,
                "actor_role": a.actor_role,
                "summary": a.summary,
                "created_at": a.created_at.isoformat(),
            }
            for a in audits
        ],
    }


# ---------------------------------------------------------------------------
# Versioned Multi-Agency Routing
# ---------------------------------------------------------------------------
@router.get("/routing/rules")
def list_routing_rules(
    _actor: User = Depends(require_roles(UserRole.RESPONDER, UserRole.OPERATOR, UserRole.ADMIN)),
    db: Session = Depends(get_db),
):
    rules = ensure_routing_rules_seeded(db)
    return [
        {
            "id": str(r.id),
            "rule_code": r.rule_code,
            "version": r.version,
            "category": r.category,
            "zone": r.zone,
            "severity_min": r.severity_min,
            "target_department_code": r.target_department_code,
            "secondary_department_codes": r.secondary_department_codes,
            "escalation_department_code": r.escalation_department_code,
            "priority_weight": r.priority_weight,
            "official_verified": r.official_verified,
            "effective_from": r.effective_from.isoformat(),
        }
        for r in rules
    ]


class RoutingRuleCreateBody(BaseModel):
    rule_code: str = Field(min_length=3, max_length=64)
    version: str = Field(min_length=1, max_length=24)
    category: str = Field(min_length=1, max_length=64)
    zone: str = Field(default="ALL", max_length=64)
    severity_min: str = Field(default="low", pattern="^(low|medium|high|critical)$")
    target_department_code: str = Field(min_length=2, max_length=48)
    secondary_department_codes: list[str] = Field(default_factory=list)
    escalation_department_code: str | None = "KSDMA_EOC"
    priority_weight: int = Field(default=120, ge=1, le=500)
    notes: str = Field(default="")


@router.post("/routing/rules", status_code=status.HTTP_201_CREATED)
def create_routing_rule_version(
    payload: RoutingRuleCreateBody,
    actor: User = Depends(require_roles(UserRole.OPERATOR, UserRole.ADMIN)),
    db: Session = Depends(get_db),
):
    existing = db.scalar(
        select(AgencyRoutingRule).where(
            AgencyRoutingRule.rule_code == payload.rule_code,
            AgencyRoutingRule.version == payload.version,
        )
    )
    if existing:
        raise HTTPException(status_code=409, detail="Routing rule_code + version already exists.")
    rule = AgencyRoutingRule(
        rule_code=payload.rule_code.strip(),
        version=payload.version.strip(),
        category=payload.category.strip(),
        zone=payload.zone.strip(),
        severity_min=payload.severity_min,
        target_department_code=payload.target_department_code.strip(),
        secondary_department_codes=payload.secondary_department_codes,
        escalation_department_code=payload.escalation_department_code,
        priority_weight=payload.priority_weight,
        official_verified=False,
        is_active=True,
        notes=payload.notes.strip(),
    )
    db.add(rule)
    db.add(
        AuditLog(
            actor_user_id=actor.id,
            actor_name=actor.full_name,
            actor_role=actor.role.value,
            action="ROUTING_RULE_CREATED",
            target_id=f"{rule.rule_code}@v{rule.version}",
            details=f"Added routing rule {rule.rule_code}@v{rule.version} -> {rule.target_department_code}.",
        )
    )
    db.commit()
    return {"id": str(rule.id), "rule_code": rule.rule_code, "version": rule.version}


class RoutingRecommendBody(BaseModel):
    incident_id: uuid.UUID


@router.post("/routing/recommend")
def recommend_agencies_for_incident(
    payload: RoutingRecommendBody,
    actor: User = Depends(require_roles(UserRole.RESPONDER, UserRole.OPERATOR, UserRole.ADMIN)),
    db: Session = Depends(get_db),
):
    try:
        return evaluate_multi_agency_routing(db, incident_id=payload.incident_id, actor=actor)
    except ValueError as exc:
        raise HTTPException(status_code=404, detail=str(exc)) from exc


# ---------------------------------------------------------------------------
# Level 3 Manual Handoff Packet (Separation of Internal vs External IDs)
# ---------------------------------------------------------------------------
@router.get("/complaints/{complaint_id}/handoff-packet")
def get_manual_complaint_handoff_packet(
    complaint_id: uuid.UUID,
    _actor: User = Depends(require_roles(UserRole.OPERATOR, UserRole.ADMIN)),
    db: Session = Depends(get_db),
):
    comp = db.get(OfficialComplaint, complaint_id)
    if not comp:
        raise HTTPException(status_code=404, detail="Complaint package not found.")
    inc = db.get(Incident, comp.incident_id)
    return {
        "handoff_level": "LEVEL_3_MANUAL_HANDOFF" if not comp.external_reference_id else "LEVEL_2_ASSISTED_CONFIRMED",
        "internal_incident_id": str(comp.incident_id),
        "internal_incident_reference": inc.reference_code if inc else None,
        "internal_package_reference": comp.package_reference,
        "external_government_complaint_id": comp.external_reference_id,
        "external_submission_confirmed": bool(comp.external_reference_id),
        "official_destination_portal": "https://sahaaya.bbmpgov.in/",
        "department_code": comp.department_code,
        "title": comp.title,
        "summary": comp.summary,
        "payload_snapshot": comp.payload_snapshot,
        "disclosure": (
            "External submission has NOT been confirmed in BBMP Sahaaya; submit manually and record docket ID separately."
            if not comp.external_reference_id
            else f"Operator recorded assisted confirmation docket '{comp.external_reference_id}'."
        ),
    }


# ---------------------------------------------------------------------------
# Event Outbox & Sandbox Simulator
# ---------------------------------------------------------------------------
class EventDispatchBody(BaseModel):
    event_type: str
    target_provider_code: str = "smart_city_iccc_sandbox"
    payload: dict[str, Any] = Field(default_factory=dict)
    idempotency_key: str = Field(min_length=4, max_length=128)
    correlation_id: str | None = None
    simulate_failure: bool = False


@router.post("/events/dispatch", status_code=status.HTTP_201_CREATED)
def dispatch_gateway_event(
    payload: EventDispatchBody,
    actor: User = Depends(require_roles(UserRole.OPERATOR, UserRole.ADMIN)),
    db: Session = Depends(get_db),
):
    try:
        ev, deduplicated = dispatch_outbox_event(
            db,
            event_type=payload.event_type,
            target_provider_code=payload.target_provider_code,
            payload=payload.payload,
            idempotency_key=payload.idempotency_key,
            correlation_id=payload.correlation_id,
            simulate_failure=payload.simulate_failure,
            is_simulated=(payload.target_provider_code == "smart_city_iccc_sandbox"),
            actor=actor,
        )
    except ValueError as exc:
        raise HTTPException(status_code=422, detail=str(exc)) from exc
    return {
        "id": str(ev.id),
        "idempotency_key": ev.idempotency_key,
        "correlation_id": ev.correlation_id,
        "deduplicated": deduplicated,
        "delivery_status": ev.delivery_status,
        "hmac_signature": ev.hmac_signature,
        "payload_sanitized": ev.payload_json,
    }


@router.post("/events/{event_id}/retry")
def retry_gateway_event(
    event_id: uuid.UUID,
    force_dead_letter: bool = Query(default=False),
    actor: User = Depends(require_roles(UserRole.OPERATOR, UserRole.ADMIN)),
    db: Session = Depends(get_db),
):
    try:
        ev = retry_outbox_event(db, event_id=event_id, force_dead_letter=force_dead_letter, actor=actor)
    except ValueError as exc:
        raise HTTPException(status_code=404, detail=str(exc)) from exc
    return {
        "id": str(ev.id),
        "delivery_status": ev.delivery_status,
        "attempt_count": ev.attempt_count,
        "last_error": ev.last_error,
    }


class SimulatorRunBody(BaseModel):
    scenario: str
    incident_id: uuid.UUID | None = None
    target_url: str | None = None


@router.post("/simulator/run")
def run_integration_simulator(
    payload: SimulatorRunBody,
    actor: User = Depends(require_roles(UserRole.OPERATOR, UserRole.ADMIN)),
    db: Session = Depends(get_db),
):
    try:
        return run_controlled_integration_simulation(
            db,
            scenario=payload.scenario,
            incident_id=payload.incident_id,
            target_url=payload.target_url,
            actor=actor,
        )
    except ValueError as exc:
        raise HTTPException(status_code=422, detail=str(exc)) from exc
