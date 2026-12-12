"""
Controlled Smart City & Government Integration Simulator (STRICTLY SANDBOXED).
Physically blocks outbound calls to real government domains (.gov.in, ksndmc.org, bbmp.gov.in, imd.gov.in).
Every simulated response is stamped epically as SIMULATED / DEMO.
"""
from datetime import datetime, timezone
from typing import Any
from urllib.parse import urlparse
import uuid

from sqlalchemy.orm import Session

from app.government_gateway.events.outbox import dispatch_outbox_event, retry_outbox_event
from app.integrations.health import resilience_guard
from app.models import GovernmentGatewayAudit, Incident, OfficialComplaint, User
from app.security.guards import validate_outbound_url_ssrf

FORBIDDEN_REAL_DOMAINS: tuple[str, ...] = (
    "gov.in",
    "nic.in",
    "ksndmc.org",
    "opencity.in",
    "karnataka.gov.in",
    "bbmp.gov.in",
    "imd.gov.in",
)

SIMULATOR_SCENARIOS: tuple[str, ...] = (
    "complaint_acknowledgement",
    "department_acceptance",
    "responder_assignment",
    "road_closure_update",
    "api_timeout",
    "failed_webhook",
    "retry_recovery",
)


def assert_sandbox_target_isolated(target_url: str | None) -> None:
    """Reject any simulator target URL pointing to external government infrastructure or unsafe SSRF targets."""
    if not target_url:
        return
    validate_outbound_url_ssrf(target_url, allow_local_sandbox=True)
    parsed = urlparse(target_url)
    host = (parsed.hostname or "").lower()
    if host not in {"", "localhost", "127.0.0.1", "sandbox.floodguard.local"} or any(
        dom in host for dom in FORBIDDEN_REAL_DOMAINS
    ):
        raise ValueError(
            f"Simulator security block: external/government target host '{host}' is strictly prohibited inside sandbox simulator."
        )


def run_controlled_integration_simulation(
    db: Session,
    *,
    scenario: str,
    incident_id: uuid.UUID | None = None,
    target_url: str | None = None,
    actor: User,
) -> dict[str, Any]:
    assert_sandbox_target_isolated(target_url)
    if scenario not in SIMULATOR_SCENARIOS:
        raise ValueError(f"Unsupported simulator scenario '{scenario}'. Allowed: {', '.join(SIMULATOR_SCENARIOS)}.")

    inc = db.get(Incident, incident_id) if incident_id else None
    corr_id = f"sim-{uuid.uuid4().hex[:10]}"
    now = datetime.now(timezone.utc)

    if scenario == "complaint_acknowledgement":
        sim_ref = f"DEMO-SAHAAYA-ACK-{uuid.uuid4().hex[:6].upper()}"
        ev, _ = dispatch_outbox_event(
            db,
            event_type="official.acknowledgement_received",
            target_provider_code="smart_city_iccc_sandbox",
            payload={
                "demo_label": "SIMULATED_DEMO",
                "incident_reference": inc.reference_code if inc else "INC-DEMO",
                "simulated_external_docket": sim_ref,
                "warning": "SIMULATED acknowledgement ONLY — NOT a real BBMP Sahaaya ticket.",
            },
            idempotency_key=f"sim-ack-{uuid.uuid4().hex[:8]}",
            correlation_id=corr_id,
            is_simulated=True,
            actor=actor,
        )
        return {
            "epistemic_label": "SIMULATED_DEMO",
            "scenario": scenario,
            "simulated_external_docket": sim_ref,
            "outbox_event_id": str(ev.id),
            "message": f"[SIMULATED] Received mock municipal docket acknowledgement {sim_ref}.",
        }

    if scenario == "department_acceptance":
        ev, _ = dispatch_outbox_event(
            db,
            event_type="agency.recommended",
            target_provider_code="smart_city_iccc_sandbox",
            payload={
                "demo_label": "SIMULATED_DEMO",
                "department_code": inc.recommended_department_code if inc else "BBMP_SWD",
                "acceptance_status": "SIMULATED_ACCEPTED",
            },
            idempotency_key=f"sim-dept-{uuid.uuid4().hex[:8]}",
            correlation_id=corr_id,
            is_simulated=True,
            actor=actor,
        )
        return {
            "epistemic_label": "SIMULATED_DEMO",
            "scenario": scenario,
            "outbox_event_id": str(ev.id),
            "message": "[SIMULATED] Department control room accepted mock handoff notification.",
        }

    if scenario == "responder_assignment":
        ev, _ = dispatch_outbox_event(
            db,
            event_type="assignment.updated",
            target_provider_code="smart_city_iccc_sandbox",
            payload={"demo_label": "SIMULATED_DEMO", "unit_code": "SIM-QRT-BLR-01", "eta_minutes": 14},
            idempotency_key=f"sim-asn-{uuid.uuid4().hex[:8]}",
            correlation_id=corr_id,
            is_simulated=True,
            actor=actor,
        )
        return {
            "epistemic_label": "SIMULATED_DEMO",
            "scenario": scenario,
            "outbox_event_id": str(ev.id),
            "message": "[SIMULATED] Mock external dispatch team ETA 14m mirrored to sandbox.",
        }

    if scenario == "road_closure_update":
        ev, _ = dispatch_outbox_event(
            db,
            event_type="incident.status_changed",
            target_provider_code="smart_city_iccc_sandbox",
            payload={"demo_label": "SIMULATED_DEMO", "corridor": "Silk Board Underpass (SIMULATED)", "closure_state": "TEMPORARY_DIVERSION"},
            idempotency_key=f"sim-road-{uuid.uuid4().hex[:8]}",
            correlation_id=corr_id,
            is_simulated=True,
            actor=actor,
        )
        return {
            "epistemic_label": "SIMULATED_DEMO",
            "scenario": scenario,
            "outbox_event_id": str(ev.id),
            "message": "[SIMULATED] Road closure advisory emitted cleanly inside sandbox.",
        }

    if scenario == "api_timeout":
        opened = resilience_guard.record_failure("smart_city_iccc_sandbox")
        snap = resilience_guard.state_snapshot("smart_city_iccc_sandbox")
        db.add(
            GovernmentGatewayAudit(
                provider_code="smart_city_iccc_sandbox",
                operation="SIMULATED_API_TIMEOUT",
                correlation_id=corr_id,
                status="TIMEOUT_CIRCUIT_RECORDED",
                is_simulated=True,
                actor_user_id=actor.id,
                actor_role=actor.role.value,
                summary=f"[SIMULATED] Timeout recorded on circuit guard (state={snap['circuit_state']}).",
            )
        )
        db.commit()
        return {
            "epistemic_label": "SIMULATED_DEMO",
            "scenario": scenario,
            "circuit_opened": opened,
            "circuit_health": snap,
            "message": f"[SIMULATED] API timeout recorded (circuit={snap['circuit_state']}, failures={snap['consecutive_failures']}).",
        }

    if scenario == "failed_webhook":
        ev, _ = dispatch_outbox_event(
            db,
            event_type="critical.escalation_raised",
            target_provider_code="smart_city_iccc_sandbox",
            payload={"demo_label": "SIMULATED_DEMO", "escalation": "Underpass barrier alert"},
            idempotency_key=f"sim-fail-{uuid.uuid4().hex[:8]}",
            correlation_id=corr_id,
            simulate_failure=True,
            is_simulated=True,
            actor=actor,
        )
        return {
            "epistemic_label": "SIMULATED_DEMO",
            "scenario": scenario,
            "outbox_event_id": str(ev.id),
            "delivery_status": ev.delivery_status,
            "message": f"[SIMULATED] Webhook queued as {ev.delivery_status} ready for retry.",
        }

    # scenario == "retry_recovery"
    ev_fail, _ = dispatch_outbox_event(
        db,
        event_type="complaint.handoff_completed",
        target_provider_code="smart_city_iccc_sandbox",
        payload={"demo_label": "SIMULATED_DEMO", "retry_cycle": True},
        idempotency_key=f"sim-rec-{uuid.uuid4().hex[:8]}",
        correlation_id=corr_id,
        simulate_failure=True,
        is_simulated=True,
        actor=actor,
    )
    ev_ok = retry_outbox_event(db, event_id=ev_fail.id, recover_success=True, actor=actor)
    resilience_guard.record_success("smart_city_iccc_sandbox")
    return {
        "epistemic_label": "SIMULATED_DEMO",
        "scenario": scenario,
        "outbox_event_id": str(ev_ok.id),
        "initial_status": "FAILED_RETRYABLE",
        "final_status": ev_ok.delivery_status,
        "attempt_count": ev_ok.attempt_count,
        "message": f"[SIMULATED] Retry recovered delivery -> {ev_ok.delivery_status} (attempt #{ev_ok.attempt_count}).",
    }
