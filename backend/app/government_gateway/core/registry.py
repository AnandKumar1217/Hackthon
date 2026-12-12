"""
Stakeholder Capability Assessment Registry & Least-Privilege Role Boundary Definitions.
Never claims official partnerships, approvals, or live municipal connections without verifiable evidence.
"""
from typing import Any

from app.core.config import get_settings
from app.integrations.health import resilience_guard

INTEGRATION_READINESS_STATES: tuple[str, ...] = (
    "AUTHORIZED_AND_CONNECTED",
    "AUTHORIZED_BUT_NOT_CONNECTED",
    "PUBLIC_DATA_ONLY",
    "ASSISTED_HANDOFF",
    "MOCK_ADAPTER",
    "ACCESS_PENDING",
    "NOT_AVAILABLE",
    "ERROR",
)

EXTENDED_ROLE_MATRIX: dict[str, dict[str, Any]] = {
    "CITIZEN": {
        "backing_enum": "CITIZEN",
        "scope": "Self-service flood reporting, public ward maps, personal reports & consent toggles",
        "government_privileges": False,
        "pii_visibility": "Own profile only",
    },
    "RESPONDER": {
        "backing_enum": "RESPONDER",
        "scope": "Field incident acknowledgements, route warnings & ward analytics reads",
        "government_privileges": False,
        "pii_visibility": "Assigned incident coordinates only",
    },
    "OPERATOR": {
        "backing_enum": "OPERATOR",
        "scope": "Verification queue, assisted grievance prep/confirmation, routing overrides & sandbox simulator",
        "government_privileges": False,
        "pii_visibility": "Incident context; blocked from /users citizen PII list",
    },
    "DEPARTMENT_ADMIN": {
        "backing_enum": "OPERATOR (scoped via user.department_id)",
        "scope": "Departmental team coordination & handoff acceptance inside own department boundary",
        "government_privileges": False,
        "pii_visibility": "Departmental incidents only",
    },
    "PLATFORM_ADMIN": {
        "backing_enum": "ADMIN",
        "scope": "System RBAC, legal holds, retention execution & platform health",
        "government_privileges": False,
        "pii_visibility": "Full administrative governance audit",
    },
    "INTEGRATION_ADMIN": {
        "backing_enum": "ADMIN + External Key/Signing Config",
        "scope": "Credential rotation, gateway routing rule versions, webhook recovery & adapter circuit breakers",
        "government_privileges": False,
        "pii_visibility": "Integration audit & redacted payloads",
    },
}


def get_stakeholder_capability_matrix() -> list[dict[str, Any]]:
    settings = get_settings()
    imd_configured = bool(settings.IMD_API_KEY and settings.IMD_JWT_TOKEN)
    ksndmc_configured = bool(settings.KSNDMC_API_URL and settings.KSNDMC_API_TOKEN)
    sahaaya_configured = bool(settings.SAHAAYA_API_URL and settings.SAHAAYA_API_KEY)

    return [
        {
            "provider_code": "bbmp_sahaaya",
            "system_name": "BBMP Sahaaya 2.0 Citizen Grievance Portal",
            "organization_owner": "Bruhat Bengaluru Mahanagara Palike (BBMP)",
            "documented_purpose": "Official Bengaluru civic complaint registration & docket tracking portal.",
            "workflow_category": "Municipal Complaint Handoff",
            "official_access_mechanism": "Web portal / official mobile app (no documented open public REST API).",
            "readiness_status": "AUTHORIZED_BUT_NOT_CONNECTED" if sahaaya_configured else "ASSISTED_HANDOFF",
            "auth_requirements": "Institutional MOU + Mutual TLS / OAuth2 API credentials.",
            "licence_and_redistribution": "Municipal grievance data; manual assisted reference IDs never imply official automated portal sync.",
            "floodguard_use_case": "Level 2 Assisted Submission packet prep + Level 3 downloadable summary + external docket recording.",
            "blockers": "Direct REST API unverified & unauthorized; requires formal BBMP IT Directorate approval.",
            "circuit_health": resilience_guard.state_snapshot("bbmp_sahaaya"),
        },
        {
            "provider_code": "ksndmc_trgs",
            "system_name": "KSNDMC Telemetric Rain Gauge Network & Megha Sandesha",
            "organization_owner": "Karnataka State Natural Disaster Monitoring Centre (KSNDMC) / IISc",
            "documented_purpose": "15-minute ward rainfall telemetry, lake-level alerts & flood forecasting in Bengaluru.",
            "workflow_category": "Rainfall & Hydrology Telemetry",
            "official_access_mechanism": "Public consumer portal/app; no open third-party API documented.",
            "readiness_status": "AUTHORIZED_BUT_NOT_CONNECTED" if ksndmc_configured else "ACCESS_PENDING",
            "auth_requirements": "Government of Karnataka institutional MoU & bearer/VPN credentials.",
            "licence_and_redistribution": "Institutional restriction; consumer portal scraping prohibited.",
            "floodguard_use_case": "Co-verifying citizen flood reports against real-time 15-min rainfall totals.",
            "blockers": "Pending formal institutional authorization from KSNDMC.",
            "circuit_health": resilience_guard.state_snapshot("ksndmc_trgs"),
        },
        {
            "provider_code": "varunamitra_megha",
            "system_name": "Varunamitra 24x7 Helpline & Consumer Flood Alerts",
            "organization_owner": "KSNDMC",
            "documented_purpose": "State weather helpline & app-bound localized advisories.",
            "workflow_category": "Public Advisory & Rainfall Context",
            "official_access_mechanism": "Helpline telephone & consumer mobile application only.",
            "readiness_status": "NOT_AVAILABLE",
            "auth_requirements": "Internal agency systems only.",
            "licence_and_redistribution": "Non-redistributable consumer ecosystem.",
            "floodguard_use_case": "Surface verified helpline reference in Citizen App without impersonating live dispatch.",
            "blockers": "No public programmatic integration interface.",
            "circuit_health": resilience_guard.state_snapshot("varunamitra_megha"),
        },
        {
            "provider_code": "imd_mausam_api",
            "system_name": "IMD Mausam City Weather & Nowcast Platform",
            "organization_owner": "India Meteorological Department (Ministry of Earth Sciences)",
            "documented_purpose": "Official station observations (Bengaluru 43295), warnings & nowcasts.",
            "workflow_category": "Meteorological Agency",
            "official_access_mechanism": "Documented IMD API Management Portal (`api.imd.gov.in`).",
            "readiness_status": "AUTHORIZED_BUT_NOT_CONNECTED" if imd_configured else "ACCESS_PENDING",
            "auth_requirements": "Account registration + static IP whitelist + API Key + JWT Bearer Token.",
            "licence_and_redistribution": "IMD Non-Commercial Attribution Policy.",
            "floodguard_use_case": "Station rainfall verification & district warning correlation.",
            "blockers": "Awaiting static IP registration & IMD API credentials in deployment environment.",
            "circuit_health": resilience_guard.state_snapshot("imd_mausam_api"),
        },
        {
            "provider_code": "bbmp_ward_swd_gis",
            "system_name": "BBMP Ward Delimitation & Stormwater Drain (Rajakaluve) GIS",
            "organization_owner": "BBMP / KGIS / OpenCity CivicDataLab",
            "documented_purpose": "Official ward polygons & primary/secondary SWD network topology.",
            "workflow_category": "Municipal GIS & Infrastructure",
            "official_access_mechanism": "OpenCity CKAN (Cloudflare-gated HTTP 403 for bots) or KGIS/BBMP signed shapefile export.",
            "readiness_status": "PUBLIC_DATA_ONLY",
            "auth_requirements": "Manual open-data download mount (`bbmp_wards.geojson`) or municipal GIS share.",
            "licence_and_redistribution": "CC BY 4.0 / ODbL-1.0 (OpenCity) or Restricted Municipal GIS.",
            "floodguard_use_case": "Accurate polygon-containment routing & EPA SWMM drain exposure.",
            "blockers": "Automated OpenCity CKAN portal blocked by Cloudflare anti-bot; official SWD `.inp` pipes unavailable.",
            "circuit_health": resilience_guard.state_snapshot("opencity_bbmp_wards"),
        },
        {
            "provider_code": "ksdma_district_dm",
            "system_name": "KSDMA / Bengaluru Urban DDMA Incident Coordination",
            "organization_owner": "Karnataka State Disaster Management Authority",
            "documented_purpose": "Inter-agency emergency escalation, relief orchestration & CAP statutory alerts.",
            "workflow_category": "Emergency Management & Alerting",
            "official_access_mechanism": "Authorized state EOC / NDMA CAP channels only.",
            "readiness_status": "ACCESS_PENDING",
            "auth_requirements": "Restricted government agency onboarding & CAP signing certificate.",
            "licence_and_redistribution": "Official emergency authority control only.",
            "floodguard_use_case": "Structured OASIS CAP v1.2 Situation Report & Critical Escalation interchange.",
            "blockers": "Pending institutional onboarding; FLOODGUARD sends Test/Exercise CAP envelopes only.",
            "circuit_health": resilience_guard.state_snapshot("ksdma_district_dm"),
        },
        {
            "provider_code": "btp_traffic_closures",
            "system_name": "Bengaluru Traffic Police (BTP) Road Closures & Underpasses",
            "organization_owner": "Bengaluru City Police (Traffic Division)",
            "documented_purpose": "Traffic advisories, jammed underpass closures & diversion routes.",
            "workflow_category": "Traffic & Road Management",
            "official_access_mechanism": "Public advisories / ASTraM smart traffic ecosystem (no open third-party API).",
            "readiness_status": "NOT_AVAILABLE",
            "auth_requirements": "Official police/smart-city API agreement required.",
            "licence_and_redistribution": "Authority advisories only.",
            "floodguard_use_case": "Corroborating `underpass_submersion` incidents with verified traffic diversions.",
            "blockers": "No authorized third-party machine feed connected; uses explicit incident evidence.",
            "circuit_health": resilience_guard.state_snapshot("btp_traffic_closures"),
        },
        {
            "provider_code": "smart_city_iccc_sandbox",
            "system_name": "Bengaluru Smart City ICCC & Fire/Emergency Integration Simulator",
            "organization_owner": "FLOODGUARD Controlled Sandbox",
            "documented_purpose": "Verify idempotent webhooks, complaint acknowledgements & circuit breakers safely.",
            "workflow_category": "Sandbox & Resilience Testing",
            "official_access_mechanism": "In-process / local sandbox endpoints ONLY (real `.gov.in` domains blocked).",
            "readiness_status": "MOCK_ADAPTER",
            "auth_requirements": "Operator / Integration Admin RBAC + HMAC-SHA256 webhook verification.",
            "licence_and_redistribution": "Internal Synthetic Test Simulator (`SIMULATED_DEMO`).",
            "floodguard_use_case": "Demonstrating & validating integration handoffs without contacting government servers.",
            "blockers": "None in sandbox; production switch requires official agency endpoints.",
            "circuit_health": resilience_guard.state_snapshot("smart_city_iccc_sandbox"),
        },
    ]
