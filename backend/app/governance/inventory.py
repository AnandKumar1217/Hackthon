"""Programmatic Data Inventory, 6-Tier Data Classification, and Third-Party Licence Governance."""
from typing import Any

from sqlalchemy import select
from sqlalchemy.orm import Session

from app.models import DataSource

DATA_CLASSIFICATIONS: tuple[str, ...] = (
    "PUBLIC",
    "INTERNAL",
    "CONFIDENTIAL",
    "RESTRICTED",
    "PERSONAL_DATA",
    "SENSITIVE_OPERATIONAL_DATA",
)

DATA_INVENTORY_CATALOG: list[dict[str, Any]] = [
    {
        "category_key": "citizen_accounts",
        "title": "Citizen User Profiles & Credentials",
        "tables_or_stores": ["users", "refresh_tokens"],
        "classification": "PERSONAL_DATA",
        "purpose": "Account authentication, notification delivery, and abuse prevention.",
        "controller_or_owner": "Platform Operator / Pilot Host (Requires Formal Fiduciary Designation)",
        "processor": "FLOODGUARD FastAPI + PostgreSQL 16",
        "collection_method": "Voluntary citizen registration or ephemeral guest session.",
        "lawful_basis_to_review": "Consent (DPDP Act s.6) / Voluntary civic reporting",
        "access_permissions": "Owner (`/users/me`) and `ADMIN` only (`OPERATOR` blocked from citizen PII).",
        "retention_period": "Until erasure request or 365 days inactivity",
        "sharing_restrictions": "Never exposed in public APIs, OGC exports, CSV exports, or logs.",
        "deletion_procedure": "PII scrubbing via `/users/me/data` & tracked `DeletionRequest` workflow.",
    },
    {
        "category_key": "consent_ledger",
        "title": "Granular Consent & Withdrawal Records",
        "tables_or_stores": ["user_consents"],
        "classification": "CONFIDENTIAL",
        "purpose": "Verifiable consent timestamps, policy version, and withdrawal history.",
        "controller_or_owner": "Platform Data Protection Owner",
        "processor": "FLOODGUARD PostgreSQL 16",
        "collection_method": "Explicit UI checkboxes & privacy center toggles.",
        "lawful_basis_to_review": "Statutory consent notice accountability (requires legal sign-off)",
        "access_permissions": "Subject user & `ADMIN` / `OPERATOR` governance view (non-PII aggregates).",
        "retention_period": "1095 days (3 years minimum accountability ledger)",
        "sharing_restrictions": "Restricted to internal compliance audit.",
        "deletion_procedure": "Account links anonymized after retention expiry; withdrawal timestamps preserved.",
    },
    {
        "category_key": "citizen_flood_reports",
        "title": "Citizen Flood Reports & Coordinates",
        "tables_or_stores": ["citizen_reports"],
        "classification": "PERSONAL_DATA",
        "purpose": "Capturing geolocated urban flooding evidence for operator triage.",
        "controller_or_owner": "Authorized Municipal / EOC Pilot Partner",
        "processor": "FLOODGUARD FastAPI",
        "collection_method": "Citizen submission (GPS/manual pin + optional voice transcript).",
        "lawful_basis_to_review": "Explicit reporting consent + public emergency assistance (needs legal review)",
        "access_permissions": "Exact coords restricted to `RESPONDER`/`OPERATOR`/`ADMIN`; public sees fuzzed coords.",
        "retention_period": "365 days detailed address/name, anonymized thereafter unless Legal Hold active.",
        "sharing_restrictions": "Coarsened (`fuzz_public_coordinate` ~300m) for public maps & OGC endpoints.",
        "deletion_procedure": "Soft-delete + display-name/address redaction respecting active `LegalHold`.",
    },
    {
        "category_key": "uploaded_media_evidence",
        "title": "Uploaded Photos & Videos",
        "tables_or_stores": ["media_assets", "uploads/reports/", "uploads/reports_redacted/"],
        "classification": "CONFIDENTIAL",
        "purpose": "Visual verification of road waterlogging, drain overflow, or trapped hazards.",
        "controller_or_owner": "Authorized EOC Operations Custodian",
        "processor": "Local/S3-compatible Storage Backend + OpenCV Blur Pipeline",
        "collection_method": "Citizen camera/gallery upload (`POST /reports/{id}/media`).",
        "lawful_basis_to_review": "Explicit upload consent (NOT permitted for model training by default)",
        "access_permissions": "Owner + Authority roles via JWT or time-limited HMAC signed URL (`/media/{id}/signed-url`); access logged.",
        "retention_period": "180 days raw evidence (365 days under incident hold).",
        "sharing_restrictions": "EXIF GPS stripped; derived blurred preview generated separately; raw never public.",
        "deletion_procedure": "Cryptographic digest retained while storage object deleted after retention + no LegalHold.",
    },
    {
        "category_key": "incident_command_records",
        "title": "Verified Incidents, Assignments & Response Events",
        "tables_or_stores": ["incidents", "assignments", "response_events", "official_complaints", "eoc_tasks"],
        "classification": "SENSITIVE_OPERATIONAL_DATA",
        "purpose": "Coordinating verification, field dispatch, and interagency tracking.",
        "controller_or_owner": "Incident Command / Authorized Authority",
        "processor": "FLOODGUARD EOC Engine",
        "collection_method": "Operator review & responder field status updates.",
        "lawful_basis_to_review": "Official disaster-management coordination mandate",
        "access_permissions": "Authority roles (`RESPONDER`/`OPERATOR`/`ADMIN`); redacted public incident summaries only.",
        "retention_period": "1825 days (5 years institutional incident memory)",
        "sharing_restrictions": "Responder phone numbers never collected; sensitive asset coordinates excluded.",
        "deletion_procedure": "Archived & anonymized rather than deleted during operational/legal holds.",
    },
    {
        "category_key": "ai_assessments_and_overrides",
        "title": "AI Inference Runs, Risk Scores & Human Overrides",
        "tables_or_stores": ["ai_assessments", "risk_assessments", "ai_pipeline_runs", "ai_human_overrides"],
        "classification": "INTERNAL",
        "purpose": "Transparent decision-support, model accountability & human override audit.",
        "controller_or_owner": "Responsible AI Governance Owner",
        "processor": "FLOODGUARD Intelligence Engine",
        "collection_method": "Automated pipeline runs + mandatory human review override forms.",
        "lawful_basis_to_review": "Operational decision-support accountability",
        "access_permissions": "`RESPONDER`/`OPERATOR`/`ADMIN` (model metadata summary public read).",
        "retention_period": "1095 days",
        "sharing_restrictions": "Citizen raw images excluded from training corpora.",
        "deletion_procedure": "Immutable versioned history retained for safety auditability.",
    },
    {
        "category_key": "audit_and_security_logs",
        "title": "Security, Media Access & Governance Audit Logs",
        "tables_or_stores": ["audit_logs", "security_incidents", "interoperability_exchanges", "stdout JSON logs"],
        "classification": "RESTRICTED",
        "purpose": "Forensic traceability, RBAC verification & CERT-In readiness evidence.",
        "controller_or_owner": "Chief Information Security Officer / Platform Admin",
        "processor": "FLOODGUARD Security & Logging Layer (`sanitize_log_text`)",
        "collection_method": "Automatic middleware, export handlers, media gateways & security alerts.",
        "lawful_basis_to_review": "Security obligation & CERT-In 180-day log retention guidance",
        "access_permissions": "`OPERATOR`/`ADMIN` read (security incidents `ADMIN` write); zero secrets/phones/emails logged.",
        "retention_period": "365 days minimum (CERT-In baseline is >=180 days)",
        "sharing_restrictions": "Strictly internal; tamper-evident append-only policy recommended in prod.",
        "deletion_procedure": "Automated pruning only after expiry and zero active `SecurityIncident`/`LegalHold`.",
    },
    {
        "category_key": "critical_infrastructure_layers",
        "title": "Geospatial Features, Roads, Elevations & Critical Facilities",
        "tables_or_stores": ["geospatial_datasets", "geospatial_features", "historical_hotspots"],
        "classification": "SENSITIVE_OPERATIONAL_DATA",
        "purpose": "Spatial prioritization, terrain awareness & ward exposure overlays.",
        "controller_or_owner": "Spatial GIS Custodian",
        "processor": "FLOODGUARD Interoperability & Spatial Services",
        "collection_method": "Open-licensed datasets & verified GeoJSON/GeoPackage imports.",
        "lawful_basis_to_review": "Open data licences (ODbL, CC BY 4.0) / Authorized municipal GIS agreement",
        "access_permissions": "Non-restricted civic assets public-safe; `substation` & `power_grid` RESTRICTED to `OPERATOR`/`ADMIN`.",
        "retention_period": "Until superseded by newer delimitation or licence expiry",
        "sharing_restrictions": "Never redistribute restricted municipal utility files without redistribution permission.",
        "deletion_procedure": "Removed cleanly if source licence revoked.",
    },
    {
        "category_key": "backups_and_exports",
        "title": "Database Backups & Sanitized Operator Exports",
        "tables_or_stores": ["docs/operations/BACKUP_PROCEDURE", "CSV / GeoPackage Exports"],
        "classification": "RESTRICTED",
        "purpose": "Disaster recovery & offline institutional analysis.",
        "controller_or_owner": "Platform Reliability & Security Lead",
        "processor": "Encrypted pg_dump / S3 Bucket",
        "collection_method": "Scheduled DB snapshots & audited CSV/GPKG exports.",
        "lawful_basis_to_review": "Business continuity & public operational accountability",
        "access_permissions": "`ADMIN` for DB backups; `OPERATOR`/`ADMIN` for sanitized CSV/GPKG exports.",
        "retention_period": "30 days rolling encrypted backups (90 days archive ceiling).",
        "sharing_restrictions": "Backups encrypted at rest; exports carry `#` provenance disclaimers and zero PII.",
        "deletion_procedure": "Automatic lifecycle expiry on cloud snapshot storage.",
    },
    {
        "category_key": "public_transparency_summaries",
        "title": "Public Flood Maps, Ward Density & CAP Test Previews",
        "tables_or_stores": ["/analytics/public-summary", "/interoperability/ogc"],
        "classification": "PUBLIC",
        "purpose": "Transparent public situational awareness without PII exposure.",
        "controller_or_owner": "Public Communications Coordinator",
        "processor": "FLOODGUARD Public Serialization Layer",
        "collection_method": "Aggregated counts and generalized (`~300m` fuzzed) incident coordinates.",
        "lawful_basis_to_review": "Public safety transparency",
        "access_permissions": "Unauthenticated HTTP GET.",
        "retention_period": "Live operational window",
        "sharing_restrictions": "Strictly excludes phones, emails, home addresses, substations, and unverified alerts.",
        "deletion_procedure": "Synchronized automatically when parent incident is erased or held.",
    },
]


def get_third_party_dataset_governance(db: Session) -> list[dict[str, Any]]:
    sources = db.scalars(select(DataSource).order_by(DataSource.name)).all()
    items = []
    for s in sources:
        licence_low = (s.licence or "").lower()
        redistribution_note = (
            "Attribution mandatory; verify open-data share-alike (ODbL) terms."
            if ("odbl" in licence_low or "cc by" in licence_low)
            else "NO REDISTRIBUTION PERMITTED without explicit written government/utility agreement."
        )
        items.append(
            {
                "code": s.code,
                "name": s.name,
                "owner_provider": s.provider,
                "licence": s.licence,
                "permitted_usage": "Situational visualization & research reference only" if "n/a" not in licence_low else "Unconfigured",
                "redistribution_restriction": redistribution_note,
                "commercial_restriction": "Requires upstream API terms verification",
                "attribution_requirement": s.honesty_disclosure,
                "coverage_area": s.coverage_area,
                "update_frequency": s.update_frequency,
                "reliability_state": s.connection_state,
                "approval_status": (
                    "APPROVED_OPEN_SOURCE"
                    if s.connection_state == "CONNECTED"
                    else ("DEMO_FIXTURE_ONLY" if s.connection_state == "DEMO_ONLY" else "PENDING_INSTITUTIONAL_APPROVAL")
                ),
            }
        )
    return items
