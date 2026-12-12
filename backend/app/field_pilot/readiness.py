"""
Honest Phase 25 Pilot Readiness Classification, Candidate Bengaluru Evaluation & Stop Conditions.
Never presents a UI workflow or synthetic fixture test as a real-world field trial.
"""
from datetime import datetime, timezone
from typing import Any

from sqlalchemy import func, select
from sqlalchemy.orm import Session

from app.core.config import get_settings
from app.models import DataSource, Incident, Ward

READINESS_CLASSIFICATIONS: tuple[str, ...] = (
    "IMPLEMENTED_AND_VERIFIED",
    "IMPLEMENTED_NOT_FULLY_VERIFIED",
    "DEMONSTRATION_ONLY",
    "SIMULATED",
    "PLANNED",
    "BLOCKED",
)

PILOT_STOP_CONDITIONS: list[dict[str, str]] = [
    {
        "code": "STOP-SAFETY-01",
        "trigger": "Any field tester advised or observed entering floodwater, active traffic lanes, or downed electrical hazards.",
        "action": "Immediate halt of field tasks; reinforce safety disclaimer & remote dry-curb observation protocol.",
    },
    {
        "code": "STOP-PRIVACY-02",
        "trigger": "Unredacted citizen phone number, home address, or raw face/plate media exposed to unauthorized role.",
        "action": "Suspend pilot environment immediately, revoke signed URLs/tokens, execute Phase 24 Security IR Playbook.",
    },
    {
        "code": "STOP-CONFUSION-03",
        "trigger": "Simulated/demo alert or unvalidated forecast mistaken by operators or citizens as official BBMP/IMD emergency command.",
        "action": "Pause scenario runner, strengthen modal warning & vernacular Kannada/English disclaimers.",
    },
    {
        "code": "STOP-AVAILABILITY-04",
        "trigger": "Backend report persistence failure > 2% or Citizen App offline queue loss during controlled test.",
        "action": "Halt validation session, inspect DB timeout / queue telemetry, run backup parity drill before resuming.",
    },
]


def get_candidate_bengaluru_areas(db: Session) -> list[dict[str, Any]]:
    """
    Evaluate candidate Bengaluru pilot wards transparently without inventing field survey results
    or claiming official municipal site approval.
    """
    wards = {w.code: w for w in db.scalars(select(Ward)).all()}
    return [
        {
            "ward_code": "ward-150",
            "name": "Bellandur / Munnekolala Corridor",
            "seeded_in_platform": "ward-150" in wards,
            "evaluation_status": "CANDIDATE_PENDING_GROUND_VERIFICATION",
            "rationale": "Frequent urban waterlogging corridor cited in civic reports near Bellandur–ORR drains; requires verified drainage boundary & safe curb-side observation points before selection.",
            "known_data_gaps": [
                "Municipal stormwater drain (.inp) geometry is NOT integrated.",
                "Munnekolala micro-drain elevations require local survey/Copernicus DEM cross-check; suitability is not assumed.",
            ],
        },
        {
            "ward_code": "ward-151",
            "name": "Koramangala 4th Block",
            "seeded_in_platform": "ward-151" in wards,
            "evaluation_status": "CANDIDATE_DRY_RUN_PREFERRED",
            "rationale": "Compact paved pedestrian grid suited for dry-weather / light-rain UX walk-throughs with low pedestrian hazard.",
            "known_data_gaps": [
                "Local street-level flood gauge sensors are OFFLINE / NOT_CONNECTED.",
            ],
        },
        {
            "ward_code": "ward-110",
            "name": "Sampangi Rama Nagar / KR Circle Underpass",
            "seeded_in_platform": "ward-110" in wards,
            "evaluation_status": "EXCLUDED_FOR_PHYSICAL_FIELD_TESTS",
            "rationale": "High-traffic underpass hazard makes live pedestrian photography unsafe; restricted strictly to synthetic/tabletop operator simulation.",
            "known_data_gaps": [
                "No real CCTV feed or water-depth ultrasonic sensor connected.",
            ],
        },
    ]


def get_pilot_readiness_audit(db: Session) -> dict[str, Any]:
    settings = get_settings()
    ds_rows = db.scalars(select(DataSource)).all()
    not_connected_count = sum(1 for s in ds_rows if s.connection_state in {"NOT_CONNECTED", "NOT_CONFIGURED"})
    incident_count = db.scalar(select(func.count()).select_from(Incident).where(Incident.deleted_at.is_(None))) or 0

    capabilities = [
        {
            "capability": "Citizen Report Submission, Offline Queue & Idempotency",
            "classification": "IMPLEMENTED_AND_VERIFIED",
            "evidence": "Verified in automated pytest suites (Phases 2, 14, 23, 24) and Citizen Web export.",
            "pilot_blocker": False,
        },
        {
            "capability": "Authority Triage, Duplicate Review, Merge/Split & Audit Logs",
            "classification": "IMPLEMENTED_AND_VERIFIED",
            "evidence": "Verified E2E with RBAC enforcement, timeline sync, and WebSocket push notifications.",
            "pilot_blocker": False,
        },
        {
            "capability": "Zero-Trust RBAC, BOLA Protection, SVG XSS & SSRF Guards",
            "classification": "IMPLEMENTED_AND_VERIFIED",
            "evidence": "Verified in test_phase24_security.py; SPA localStorage cookie migration (FG-SEC-05) & TOTP MFA (FG-SEC-06) remain open for production.",
            "pilot_blocker": False,
        },
        {
            "capability": "Citizen App Localization (English/Kannada/Hindi UI + Partial Map Labels)",
            "classification": "IMPLEMENTED_NOT_FULLY_VERIFIED",
            "evidence": "Home/Report/Profile support EN/KN/HI; FloodMapScreen filter chips and Onboarding slides contain remaining English strings; Telugu UI bundle PLANNED.",
            "pilot_blocker": False,
        },
        {
            "capability": "AI Vision Classifier & Flood Priority Index (FPI v2)",
            "classification": "IMPLEMENTED_NOT_FULLY_VERIFIED",
            "evidence": "Evaluated only on n=24 synthetic image fixtures; requires >=200 adjudicated Bengaluru street photos & expert weight calibration before operational trust.",
            "pilot_blocker": True,
        },
        {
            "capability": "3D Digital Twin & Flood Scenario Simulator",
            "classification": "SIMULATED",
            "evidence": "Runs DemonstrationScenarioEngine conceptual runoff proxy; certified EPA SWMM drain models absent.",
            "pilot_blocker": False,
        },
        {
            "capability": "Controlled Demonstration & Scenario Runner",
            "classification": "DEMONSTRATION_ONLY",
            "evidence": "Synthetic scenario runner creates clearly labelled SIMULATED_FIELD_VALIDATION records.",
            "pilot_blocker": False,
        },
        {
            "capability": "Live BBMP Sahaaya Ticket Submission & KSNDMC Gauge Feeds",
            "classification": "BLOCKED",
            "evidence": f"{not_connected_count}/{len(ds_rows)} registered data sources disconnected; requires formal municipal MOU & API credentials.",
            "pilot_blocker": True,
        },
        {
            "capability": "Human Participant Field Usability & Ethics Board Clearance",
            "classification": "PLANNED",
            "evidence": "Zero real citizen interviews or physical street trials conducted yet; pending institutional review.",
            "pilot_blocker": True,
        },
    ]

    return {
        "generated_at": datetime.now(timezone.utc).isoformat(),
        "real_pilot_executed": False,
        "recommended_gate_decision": "CONDITIONAL_TABLETOP_AND_SANDBOX_DRY_RUN_ONLY",
        "gate_rationale": (
            "Platform core workflows, offline queue, RBAC security, and reliability controls are IMPLEMENTED_AND_VERIFIED "
            "for a closed synthetic/tabletop dry-run. Real public citizen deployment remains BLOCKED pending: "
            "(1) institutional municipal authorization & IRB/consent approval, (2) >=200 local Bengaluru image/FPI calibration, "
            "(3) HttpOnly cookie & privileged MFA hardening, and (4) complete Kannada/Telugu localization coverage."
        ),
        "environment": settings.ENVIRONMENT,
        "active_incidents_in_db": incident_count,
        "classifications": list(READINESS_CLASSIFICATIONS),
        "capabilities": capabilities,
        "candidate_areas": get_candidate_bengaluru_areas(db),
        "stop_conditions": PILOT_STOP_CONDITIONS,
        "proposed_targets_vs_measured": [
            {
                "metric": "Citizen Report Submission Completion Rate",
                "proposed_field_target": ">= 90% in < 45s",
                "measured_controlled_status": "SYNTHETIC_API_VERIFIED (human UX timings NOT_TESTED yet)",
            },
            {
                "metric": "Low-Confidence Immediate Danger Safety Override",
                "proposed_field_target": "100% surfaced for operator triage",
                "measured_controlled_status": "VERIFIED in FPI engine & Phase 25 synthetic scenario",
            },
            {
                "metric": "AI Classification Field Precision / Recall",
                "proposed_field_target": ">= 0.85 on adjudicated Bengaluru test set",
                "measured_controlled_status": "NOT_TESTED on real Bengaluru photographs (synthetic n=24 only)",
            },
            {
                "metric": "Backup & Restore RTO (Seeded Ephemeral Baseline)",
                "proposed_field_target": "<= 60 minutes (pilot DB tier)",
                "measured_controlled_status": "12.26s measured on isolated pgserver drill (Phase 23)",
            },
        ],
    }
