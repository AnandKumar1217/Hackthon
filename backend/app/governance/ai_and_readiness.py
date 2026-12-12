"""Responsible AI Governance, Structured Human Override Audits, Security Incidents & India Regulatory Readiness."""
from datetime import datetime, timezone
from typing import Any
import uuid

from sqlalchemy import desc, select
from sqlalchemy.orm import Session

from app.intelligence.models.governance import compute_model_governance_summary
from app.models import AIHumanOverride, AuditLog, Incident, SecurityIncident, User

EPISTEMIC_LABELS: tuple[str, ...] = (
    "OBSERVED",
    "CITIZEN_REPORTED",
    "VERIFIED",
    "AI_ESTIMATED",
    "MODELLED",
    "HISTORICAL",
    "SIMULATED",
)

ALLOWED_OVERRIDE_REASON_CODES: tuple[str, ...] = (
    "EVIDENCE_INCOMPLETE",
    "LOCAL_CONTEXT_OVERRIDE",
    "FALSE_POSITIVE_IMAGE",
    "LOW_CONFIDENCE_SAFETY_PRIORITY",
    "JURISDICTION_CORRECTION",
    "OTHER",
)

ALL_ELEVEN_AI_CAPABILITIES: list[dict[str, Any]] = [
    {
        "capability": "Image Classification & Flood Scene Triage",
        "model_ref": "flood-image-classifier@1.0.0-cv",
        "epistemic_tag": "AI_ESTIMATED",
        "human_review_required": True,
        "limitations": "Cannot establish water depth (cm) or current velocity; weak under heavy glare/night blur.",
    },
    {
        "capability": "Evidence Quality & Screenshot/Blur Screening",
        "model_ref": "image-quality-guard@1.0.0",
        "epistemic_tag": "AI_ESTIMATED",
        "human_review_required": True,
        "limitations": "Heuristic sharpness/exposure screening; never auto-rejects immediate danger reports.",
    },
    {
        "capability": "Duplicate Report & Spatiotemporal Clustering",
        "model_ref": "spatiotemporal-clusterer@1.1.0",
        "epistemic_tag": "AI_ESTIMATED",
        "human_review_required": True,
        "limitations": "Suggested merges preserve all original reports; require operator confirmation.",
    },
    {
        "capability": "Life-Safety Severity Estimation",
        "model_ref": "severity-rules-engine@2.0",
        "epistemic_tag": "AI_ESTIMATED",
        "human_review_required": True,
        "limitations": "Credible immediate danger triggers human escalation regardless of low confidence.",
    },
    {
        "capability": "Ward & Facility Exposure Estimation",
        "model_ref": "geospatial-exposure@1.0",
        "epistemic_tag": "MODELLED",
        "human_review_required": True,
        "limitations": "Proximity exposure != physical structural damage; coarse census population anchors only.",
    },
    {
        "capability": "Flood Priority Index (FPI v2)",
        "model_ref": "fpi-weighted-index@2.0",
        "epistemic_tag": "AI_ESTIMATED",
        "human_review_required": True,
        "limitations": "Never assigns unequal life-safety value based on neighborhood income or demographics.",
    },
    {
        "capability": "Jurisdiction & Department Routing Recommendation",
        "model_ref": "jurisdiction-router@1.0",
        "epistemic_tag": "AI_ESTIMATED",
        "human_review_required": True,
        "limitations": "Ward boundaries use centroid fallback until official BBMP polygon GIS bundle is loaded.",
    },
    {
        "capability": "Response Action Recommendations (Advisory)",
        "model_ref": "decision-support-advisory@1.0",
        "epistemic_tag": "AI_ESTIMATED",
        "human_review_required": True,
        "limitations": "AI never auto-dispatches response units or closes complaints.",
    },
    {
        "capability": "Multilingual Citizen Text Triage (EN/KN/TE/HI)",
        "model_ref": "multilingual-triage@1.0",
        "epistemic_tag": "CITIZEN_REPORTED",
        "human_review_required": True,
        "limitations": "Rule-guided keyword/lexicon normalization; vernacular idioms reviewed by operators.",
    },
    {
        "capability": "3D Digital Twin & Flood Scenario Simulation",
        "model_ref": "digital-twin-scenario@1.0",
        "epistemic_tag": "SIMULATED",
        "human_review_required": True,
        "limitations": "Illustrative elevation/rainfall scenarios — NOT calibrated EPA SWMM hydraulic flood prediction.",
    },
    {
        "capability": "Grounded Operational AI Assistant",
        "model_ref": "grounded-rag-assistant@1.0",
        "epistemic_tag": "AI_ESTIMATED",
        "human_review_required": True,
        "limitations": "Deterministic DB retrieval with citations; blocks future rainfall speculation & citizen PII.",
    },
]


def record_human_ai_override(
    db: Session,
    *,
    incident_id: uuid.UUID,
    model_name: str,
    model_version: str,
    ai_recommendation: str,
    human_decision: str,
    override_reason_code: str,
    justification: str,
    reviewer: User,
) -> dict[str, Any]:
    if override_reason_code not in ALLOWED_OVERRIDE_REASON_CODES:
        raise ValueError(
            f"Invalid override_reason_code '{override_reason_code}'. Allowed: {', '.join(ALLOWED_OVERRIDE_REASON_CODES)}."
        )
    inc = db.get(Incident, incident_id)
    if not inc:
        raise ValueError("Incident not found for human override.")
    if len(justification.strip()) < 8:
        raise ValueError("Human override requires meaningful written justification (>= 8 characters).")

    row = AIHumanOverride(
        incident_id=inc.id,
        model_name=model_name.strip(),
        model_version=model_version.strip(),
        ai_recommendation=ai_recommendation.strip(),
        human_decision=human_decision.strip(),
        override_reason_code=override_reason_code,
        justification=justification.strip(),
        reviewer_user_id=reviewer.id,
        reviewer_name=reviewer.full_name,
        reviewer_role=reviewer.role.value,
    )
    db.add(row)
    db.add(
        AuditLog(
            actor_user_id=reviewer.id,
            actor_name=reviewer.full_name,
            actor_role=reviewer.role.value,
            action="AI_HUMAN_OVERRIDE_RECORDED",
            target_id=inc.reference_code,
            details=f"Human overrode {model_name}@{model_version} [{override_reason_code}]: {ai_recommendation} -> {human_decision}",
        )
    )
    db.commit()
    return {
        "override_id": str(row.id),
        "incident_reference": inc.reference_code,
        "override_reason_code": row.override_reason_code,
        "reviewer_role": row.reviewer_role,
        "created_at": row.created_at.isoformat(),
    }


def compute_india_regulatory_and_control_readiness(db: Session) -> dict[str, Any]:
    """
    Evaluate actual technical controls against Indian regulatory frameworks honestly.
    Never claims statutory legal certification without qualified legal review.
    """
    controls = [
        {
            "control_id": "GOV-DPDP-01",
            "framework": "DPDP Act, 2023 (Consent & Purpose Limitation)",
            "applicability": "Confirmed if processing citizen digital personal data; exact Rule thresholds require legal review.",
            "status": "REVIEW_REQUIRED",
            "evidence": "Granular consents (`user_consents`), withdrawal auditing, optional analytics separated from reporting.",
            "gap": "Pending official Data Fiduciary notice wording sign-off by qualified Indian privacy counsel.",
            "owner": "Legal Counsel & Product Lead",
        },
        {
            "control_id": "GOV-DPDP-02",
            "framework": "DPDP Act, 2023 (Erasure & Legal Hold Balance)",
            "applicability": "Confirmed principle; municipal statutory retention precedence requires legal review.",
            "status": "COMPLIANT_CONTROL_VERIFIED",
            "evidence": "Self-service `/users/me/data`, tracked `deletion_requests`, and `legal_holds` blocking premature erasure.",
            "gap": "Schedule periodic external cron trigger for automated `retention/evaluate` in hosted production.",
            "owner": "Platform Admin",
        },
        {
            "control_id": "GOV-PRIV-03",
            "framework": "Location & Uploaded Media Privacy",
            "applicability": "Platform Privacy Architecture",
            "status": "COMPLIANT_CONTROL_VERIFIED",
            "evidence": "EXIF stripping, HMAC signed media URLs (`/media/{id}/signed-url`), `MEDIA_ACCESSED` audit logs, derived blurred preview copy, and public ~300m coordinate fuzzing.",
            "gap": "Haar/region blur obfuscation is best-effort rather than formal courtroom-grade PII anonymization guarantee.",
            "owner": "Privacy Engineering",
        },
        {
            "control_id": "GOV-CERTIN-04",
            "framework": "IT Act 2000 & CERT-In Directions (Log Retention & Incident Handling)",
            "applicability": "Requires legal/CISO determination based on intermediary/gov-pilot entity classification.",
            "status": "REVIEW_REQUIRED",
            "evidence": "`security_incidents` register, `sanitize_log_text` log scrubber, 365-day audit retention policy, NTP/UTC timestamps.",
            "gap": "Automated 6-hour CERT-In external incident reporting integration is manual procedural runbook, not automated API.",
            "owner": "CISO / Incident Commander",
        },
        {
            "control_id": "GOV-SEC-05",
            "framework": "Privileged Account & MFA Readiness",
            "applicability": "Public-sector operator security baseline",
            "status": "GAP_IDENTIFIED",
            "evidence": "Argon2id password hashing, JWT short TTL + refresh rotation, RBAC (`RESPONDER`/`OPERATOR`/`ADMIN`), PII redaction in `/users`.",
            "gap": "Hardware/TOTP Second-Factor (MFA) enforcement for `ADMIN`/`OPERATOR` logins is currently documented as deployment prerequisite, not enforced inside local password login.",
            "owner": "Security Engineering",
        },
        {
            "control_id": "GOV-AI-06",
            "framework": "Responsible AI Oversight & Anti-Autonomy Guardrails",
            "applicability": "Safety-critical decision-support governance",
            "status": "COMPLIANT_CONTROL_VERIFIED",
            "evidence": "AI never auto-dispatches teams, issues CAP `Actual` broadcasts, or auto-closes incidents; structured `ai_human_overrides` ledger active.",
            "gap": "Field calibration ECE requires >=200 adjudicated Bengaluru monsoon images.",
            "owner": "AI Governance Lead",
        },
        {
            "control_id": "GOV-GEO-07",
            "framework": "National Geospatial Policy & Third-Party Dataset Licensing",
            "applicability": "Geospatial open data & municipal GIS sharing",
            "status": "REVIEW_REQUIRED",
            "evidence": "Phase 20 CRS policy (`EPSG:4326`/`EPSG:32643`), `interoperability_exchanges` licence tracking, restricted substation redaction.",
            "gap": "Official BBMP SWD `.inp` & ward polygons pending signed municipal MOU.",
            "owner": "GIS & Partnerships Lead",
        },
    ]

    model_gov = compute_model_governance_summary(db)
    recent_overrides = db.scalars(
        select(AIHumanOverride).order_by(desc(AIHumanOverride.created_at)).limit(20)
    ).all()
    sec_incidents = db.scalars(
        select(SecurityIncident).order_by(desc(SecurityIncident.detected_at)).limit(20)
    ).all()

    return {
        "generated_at": datetime.now(timezone.utc).isoformat(),
        "legal_disclaimer": (
            "Technical governance & readiness evidence ONLY — NOT formal DPDP legal compliance certification, "
            "ISO 27001 accreditation, or independent Responsible-AI audit sign-off."
        ),
        "readiness_checklist": controls,
        "epistemic_labels": list(EPISTEMIC_LABELS),
        "ai_capabilities_governance": ALL_ELEVEN_AI_CAPABILITIES,
        "model_registry_summary": model_gov,
        "structured_human_overrides": [
            {
                "id": str(o.id),
                "incident_id": str(o.incident_id),
                "model_name": o.model_name,
                "model_version": o.model_version,
                "ai_recommendation": o.ai_recommendation,
                "human_decision": o.human_decision,
                "override_reason_code": o.override_reason_code,
                "justification": o.justification,
                "reviewer_role": o.reviewer_role,
                "created_at": o.created_at.isoformat(),
            }
            for o in recent_overrides
        ],
        "security_incidents": [
            {
                "id": str(s.id),
                "incident_code": s.incident_code,
                "title": s.title,
                "severity": s.severity,
                "status": s.status,
                "affected_classification": s.affected_classification,
                "summary": s.summary,
                "containment_actions": s.containment_actions,
                "notification_assessment": s.notification_assessment,
                "detected_at": s.detected_at.isoformat(),
                "resolved_at": s.resolved_at.isoformat() if s.resolved_at else None,
            }
            for s in sec_incidents
        ],
    }
