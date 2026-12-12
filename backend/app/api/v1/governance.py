"""
Phase 21 Governance, Privacy, Retention, Legal Hold, Security Incident & AI Oversight Router.
Mounted at /api/v1/governance/*.
"""
from datetime import datetime, timezone
import uuid

from fastapi import APIRouter, Depends, HTTPException, Query, Request, status
from pydantic import BaseModel, Field
from sqlalchemy import desc, select
from sqlalchemy.orm import Session

from app.core.database import get_db
from app.core.dependencies import get_current_user, require_roles
from app.governance.ai_and_readiness import (
    compute_india_regulatory_and_control_readiness,
    record_human_ai_override,
)
from app.governance.inventory import (
    DATA_CLASSIFICATIONS,
    DATA_INVENTORY_CATALOG,
    get_third_party_dataset_governance,
)
from app.governance.retention_and_holds import (
    ensure_retention_policies_seeded,
    evaluate_retention_policies,
    execute_deletion_request_review,
    get_user_granular_consents,
    record_granular_consent,
    submit_tracked_deletion_request,
)
from app.models import AuditLog, DeletionRequest, LegalHold, SecurityIncident, User, UserConsent, UserRole

router = APIRouter(prefix="/governance", tags=["Phase 21 Data Governance, Privacy & Responsible AI"])


@router.get("/inventory")
def get_data_inventory_and_licences(
    _actor: User = Depends(require_roles(UserRole.RESPONDER, UserRole.OPERATOR, UserRole.ADMIN)),
    db: Session = Depends(get_db),
):
    return {
        "classifications": list(DATA_CLASSIFICATIONS),
        "inventory": DATA_INVENTORY_CATALOG,
        "third_party_datasets": get_third_party_dataset_governance(db),
    }


@router.get("/regulatory-readiness")
def get_regulatory_readiness(
    _actor: User = Depends(require_roles(UserRole.OPERATOR, UserRole.ADMIN)),
    db: Session = Depends(get_db),
):
    return compute_india_regulatory_and_control_readiness(db)


@router.get("/overview")
def get_governance_trust_overview(
    _actor: User = Depends(require_roles(UserRole.OPERATOR, UserRole.ADMIN)),
    db: Session = Depends(get_db),
):
    policies = ensure_retention_policies_seeded(db)
    del_reqs = db.scalars(select(DeletionRequest).order_by(desc(DeletionRequest.requested_at)).limit(25)).all()
    holds = db.scalars(select(LegalHold).order_by(desc(LegalHold.created_at)).limit(25)).all()
    consents_summary = db.scalars(select(UserConsent).order_by(desc(UserConsent.granted_at)).limit(30)).all()
    recent_audits = db.scalars(select(AuditLog).order_by(desc(AuditLog.created_at)).limit(30)).all()
    readiness = compute_india_regulatory_and_control_readiness(db)

    return {
        "generated_at": datetime.now(timezone.utc).isoformat(),
        "classifications": list(DATA_CLASSIFICATIONS),
        "inventory": DATA_INVENTORY_CATALOG,
        "third_party_datasets": get_third_party_dataset_governance(db),
        "retention_policies": [
            {
                "policy_key": p.policy_key,
                "data_category": p.data_category,
                "classification": p.classification,
                "retention_days": p.retention_days,
                "anonymize_after_days": p.anonymize_after_days,
                "deletion_method": p.deletion_method,
                "owner_role": p.owner_role,
                "last_evaluated_at": p.last_evaluated_at.isoformat() if p.last_evaluated_at else None,
            }
            for p in policies
        ],
        "deletion_requests": [
            {
                "id": str(d.id),
                "user_id_prefix": str(d.user_id)[:8],
                "requester_role": d.requester_role,
                "status": d.status,
                "legal_hold_active": d.legal_hold_active,
                "hold_reason": d.hold_reason,
                "records_anonymized_count": d.records_anonymized_count,
                "requested_at": d.requested_at.isoformat(),
                "reviewed_at": d.reviewed_at.isoformat() if d.reviewed_at else None,
            }
            for d in del_reqs
        ],
        "legal_holds": [
            {
                "id": str(h.id),
                "target_type": h.target_type,
                "target_id": h.target_id,
                "reason": h.reason,
                "authorized_by_name": h.authorized_by_name,
                "is_active": h.is_active,
                "created_at": h.created_at.isoformat(),
            }
            for h in holds
        ],
        "recent_consents": [
            {
                "id": str(c.id),
                "user_id_prefix": str(c.user_id)[:8],
                "consent_type": c.consent_type,
                "policy_version": c.policy_version,
                "granted": c.granted,
                "granted_at": c.granted_at.isoformat(),
            }
            for c in consents_summary
        ],
        "recent_audit_logs": [
            {
                "id": str(a.id),
                "action": a.action,
                "actor_role": a.actor_role,
                "target_id": a.target_id,
                "details": a.details,
                "created_at": a.created_at.isoformat(),
            }
            for a in recent_audits
        ],
        **readiness,
    }


# ---------------------------------------------------------------------------
# Citizen / User Granular Consent & Tracked Deletion Workflows
# ---------------------------------------------------------------------------
class ConsentUpdateBody(BaseModel):
    consent_type: str
    granted: bool
    policy_version: str = Field(default="v2.0-phase21", max_length=32)


@router.get("/consents/me")
def read_my_consents(
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    return get_user_granular_consents(db, current_user)


@router.post("/consents/me")
def update_my_consent(
    payload: ConsentUpdateBody,
    request: Request,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    try:
        return record_granular_consent(
            db,
            user=current_user,
            consent_type=payload.consent_type,
            granted=payload.granted,
            policy_version=payload.policy_version,
            ip_address=request.client.host if request.client else None,
        )
    except ValueError as exc:
        raise HTTPException(status_code=422, detail=str(exc)) from exc


class DeletionRequestBody(BaseModel):
    reason: str = Field(default="Citizen privacy deletion request", max_length=400)


@router.post("/deletion-requests", status_code=status.HTTP_201_CREATED)
def submit_my_deletion_request(
    payload: DeletionRequestBody,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    return submit_tracked_deletion_request(db, user=current_user, reason=payload.reason)


class DeletionReviewBody(BaseModel):
    approve: bool


@router.post("/deletion-requests/{request_id}/review")
def review_deletion_request(
    request_id: uuid.UUID,
    payload: DeletionReviewBody,
    admin: User = Depends(require_roles(UserRole.ADMIN)),
    db: Session = Depends(get_db),
):
    try:
        return execute_deletion_request_review(db, request_id=request_id, approve=payload.approve, reviewer=admin)
    except ValueError as exc:
        raise HTTPException(status_code=422, detail=str(exc)) from exc


# ---------------------------------------------------------------------------
# Retention Policy Evaluation & Legal Holds
# ---------------------------------------------------------------------------
@router.post("/retention/evaluate")
def run_retention_evaluation(
    dry_run: bool = Query(default=True),
    admin: User = Depends(require_roles(UserRole.ADMIN)),
    db: Session = Depends(get_db),
):
    return evaluate_retention_policies(db, dry_run=dry_run, actor=admin)


class LegalHoldBody(BaseModel):
    target_type: str = Field(pattern="^(incident|report|user)$")
    target_id: str = Field(min_length=3, max_length=120)
    reason: str = Field(min_length=5, max_length=400)


@router.post("/legal-holds", status_code=status.HTTP_201_CREATED)
def create_legal_hold(
    payload: LegalHoldBody,
    actor: User = Depends(require_roles(UserRole.OPERATOR, UserRole.ADMIN)),
    db: Session = Depends(get_db),
):
    hold = LegalHold(
        target_type=payload.target_type,
        target_id=payload.target_id.strip(),
        reason=payload.reason.strip(),
        authorized_by_user_id=actor.id,
        authorized_by_name=actor.full_name,
        is_active=True,
    )
    db.add(hold)
    db.add(
        AuditLog(
            actor_user_id=actor.id,
            actor_name=actor.full_name,
            actor_role=actor.role.value,
            action="LEGAL_HOLD_APPLIED",
            target_id=hold.target_id,
            details=f"Applied {hold.target_type} hold: {hold.reason}",
        )
    )
    db.commit()
    return {"id": str(hold.id), "target_type": hold.target_type, "target_id": hold.target_id, "is_active": True}


@router.patch("/legal-holds/{hold_id}/release")
def release_legal_hold(
    hold_id: uuid.UUID,
    admin: User = Depends(require_roles(UserRole.ADMIN)),
    db: Session = Depends(get_db),
):
    hold = db.get(LegalHold, hold_id)
    if not hold:
        raise HTTPException(status_code=404, detail="Legal hold not found.")
    hold.is_active = False
    hold.released_at = datetime.now(timezone.utc)
    db.add(
        AuditLog(
            actor_user_id=admin.id,
            actor_name=admin.full_name,
            actor_role=admin.role.value,
            action="LEGAL_HOLD_RELEASED",
            target_id=hold.target_id,
            details="Released legal/safety hold.",
        )
    )
    db.commit()
    return {"id": str(hold.id), "is_active": False}


# ---------------------------------------------------------------------------
# AI Human Oversight Overrides & Security Incident Register
# ---------------------------------------------------------------------------
class AIOverrideBody(BaseModel):
    incident_id: uuid.UUID
    model_name: str = Field(min_length=2, max_length=120)
    model_version: str = Field(min_length=1, max_length=64)
    ai_recommendation: str = Field(min_length=2, max_length=160)
    human_decision: str = Field(min_length=2, max_length=160)
    override_reason_code: str
    justification: str = Field(min_length=8, max_length=600)


@router.post("/ai/overrides", status_code=status.HTTP_201_CREATED)
def log_ai_human_override(
    payload: AIOverrideBody,
    actor: User = Depends(require_roles(UserRole.RESPONDER, UserRole.OPERATOR, UserRole.ADMIN)),
    db: Session = Depends(get_db),
):
    try:
        return record_human_ai_override(
            db,
            incident_id=payload.incident_id,
            model_name=payload.model_name,
            model_version=payload.model_version,
            ai_recommendation=payload.ai_recommendation,
            human_decision=payload.human_decision,
            override_reason_code=payload.override_reason_code,
            justification=payload.justification,
            reviewer=actor,
        )
    except ValueError as exc:
        raise HTTPException(status_code=422, detail=str(exc)) from exc


class SecurityIncidentCreateBody(BaseModel):
    title: str = Field(min_length=4, max_length=220)
    severity: str = Field(pattern="^(critical|high|medium|low)$")
    affected_classification: str = Field(default="RESTRICTED")
    summary: str = Field(min_length=8, max_length=800)
    containment_actions: str = Field(default="Initial isolation active")


@router.get("/security-incidents")
def list_security_incidents(
    _actor: User = Depends(require_roles(UserRole.OPERATOR, UserRole.ADMIN)),
    db: Session = Depends(get_db),
):
    rows = db.scalars(select(SecurityIncident).order_by(desc(SecurityIncident.detected_at)).limit(50)).all()
    return [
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
        }
        for s in rows
    ]


@router.post("/security-incidents", status_code=status.HTTP_201_CREATED)
def create_security_incident(
    payload: SecurityIncidentCreateBody,
    actor: User = Depends(require_roles(UserRole.OPERATOR, UserRole.ADMIN)),
    db: Session = Depends(get_db),
):
    code = f"SEC-FG-{datetime.now(timezone.utc).strftime('%Y%m%d')}-{uuid.uuid4().hex[:4].upper()}"
    sec = SecurityIncident(
        incident_code=code,
        title=payload.title.strip(),
        severity=payload.severity,
        status="CONTAINED",
        affected_classification=payload.affected_classification,
        summary=payload.summary.strip(),
        containment_actions=payload.containment_actions.strip(),
        notification_assessment="Pending formal CERT-In 6-hour & DPDP breach significance assessment.",
        reported_by_name=actor.full_name,
    )
    db.add(sec)
    db.add(
        AuditLog(
            actor_user_id=actor.id,
            actor_name=actor.full_name,
            actor_role=actor.role.value,
            action="SECURITY_INCIDENT_LOGGED",
            target_id=code,
            details=f"Logged security incident ({payload.severity}): {payload.title[:80]}",
        )
    )
    db.commit()
    return {"id": str(sec.id), "incident_code": sec.incident_code, "status": sec.status}
