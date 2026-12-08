import uuid

from fastapi import APIRouter, Depends, HTTPException, status
from sqlalchemy import func, select
from sqlalchemy.orm import Session

from app.core.database import get_db
from app.core.dependencies import require_roles
from app.models import Incident, IncidentEvidence, OfficialComplaint, User, UserRole
from app.schemas import ComplaintPrepareRequest, ComplaintSubmitRequest
from app.services.incident_service import record_event_and_audit

router = APIRouter(prefix="/complaints", tags=["Complaint Gateway"])


def _serialize_complaint(c: OfficialComplaint) -> dict:
    return {
        "id": str(c.id),
        "incident_id": str(c.incident_id),
        "package_reference": c.package_reference,
        "external_reference_id": c.external_reference_id,
        "gateway_name": c.gateway_name,
        "integration_status": c.integration_status,
        "department_code": c.department_code,
        "title": c.title,
        "summary": c.summary,
        "evidence_count": c.evidence_count,
        "status": c.status,
        "created_by_name": c.created_by_name,
        "created_at": c.created_at.isoformat(),
        "updated_at": c.updated_at.isoformat(),
        "disclosure": (
            "BBMP Sahaaya integration is NOT CONNECTED. Packet is prepared for assisted submission only."
        ),
    }


@router.post("/prepare", status_code=status.HTTP_201_CREATED)
def prepare_complaint(
    payload: ComplaintPrepareRequest,
    operator: User = Depends(require_roles(UserRole.OPERATOR, UserRole.ADMIN)),
    db: Session = Depends(get_db),
):
    inc = db.get(Incident, payload.incident_id)
    if not inc:
        raise HTTPException(status_code=404, detail="Incident not found.")

    ev_count = (
        db.scalar(
            select(func.count())
            .select_from(IncidentEvidence)
            .where(IncidentEvidence.incident_id == inc.id)
        )
        or 0
    )
    pkg_count = db.scalar(select(func.count()).select_from(OfficialComplaint)) or 0
    pkg_ref = f"CMP-PKG-2026-{8840 + int(pkg_count)}"

    complaint = OfficialComplaint(
        incident_id=inc.id,
        package_reference=pkg_ref,
        external_reference_id=None,
        gateway_name=payload.gateway_name,
        integration_status="NOT_CONNECTED",
        department_code=payload.department_code,
        title=payload.title.strip(),
        summary=payload.summary.strip(),
        payload_snapshot={
            "incident_reference": inc.reference_code,
            "ward_id": str(inc.ward_id),
            "address_label": inc.address_label,
            "severity": inc.severity,
            "fpi_score": inc.fpi_score,
        },
        evidence_count=int(ev_count),
        status="PREPARED",
        created_by_name=operator.full_name,
    )
    db.add(complaint)
    db.flush()

    record_event_and_audit(
        db,
        incident_id=inc.id,
        actor=operator,
        actor_name=operator.full_name,
        actor_role=operator.role.value,
        event_type="complaint_prepared",
        title=f"Complaint Packet Prepared ({pkg_ref})",
        description=f"Prepared assisted-submission packet for {payload.department_code}. External gateway NOT CONNECTED.",
        audit_action="COMPLAINT_PREPARED",
        target_id=pkg_ref,
        is_public_to_citizen=False,
    )
    db.commit()
    db.refresh(complaint)
    return _serialize_complaint(complaint)


@router.get("")
def list_complaints(
    _user: User = Depends(require_roles(UserRole.OPERATOR, UserRole.ADMIN)),
    db: Session = Depends(get_db),
):
    rows = db.scalars(select(OfficialComplaint).order_by(OfficialComplaint.created_at.desc())).all()
    return [_serialize_complaint(c) for c in rows]


@router.get("/{complaint_id}")
def get_complaint(
    complaint_id: uuid.UUID,
    _user: User = Depends(require_roles(UserRole.OPERATOR, UserRole.ADMIN)),
    db: Session = Depends(get_db),
):
    c = db.get(OfficialComplaint, complaint_id)
    if not c:
        raise HTTPException(status_code=404, detail="Complaint package not found.")
    return _serialize_complaint(c)


@router.post("/{complaint_id}/submit")
def submit_complaint_assisted(
    complaint_id: uuid.UUID,
    payload: ComplaintSubmitRequest,
    operator: User = Depends(require_roles(UserRole.OPERATOR, UserRole.ADMIN)),
    db: Session = Depends(get_db),
):
    """
    Assisted submission workflow:
    Because no authorized BBMP Sahaaya API connection exists, this endpoint NEVER simulates
    official government submission. If an operator manually obtained an external reference ID
    via assisted portal filing, it records that reference; otherwise it returns 503 with
    integration_status=NOT_CONNECTED.
    """
    c = db.get(OfficialComplaint, complaint_id)
    if not c:
        raise HTTPException(status_code=404, detail="Complaint package not found.")

    if not payload.external_reference_id or not payload.external_reference_id.strip():
        raise HTTPException(
            status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
            detail=(
                "External BBMP Sahaaya API integration is NOT CONNECTED. "
                "Use assisted manual filing and record the official external_reference_id once issued."
            ),
        )

    c.external_reference_id = payload.external_reference_id.strip()
    c.status = "ASSISTED_RECORDED"
    record_event_and_audit(
        db,
        incident_id=c.incident_id,
        actor=operator,
        actor_name=operator.full_name,
        actor_role=operator.role.value,
        event_type="complaint_prepared",
        title=f"External Complaint Reference Recorded ({c.external_reference_id})",
        description=payload.assisted_notes or "Operator recorded manually filed external reference ID.",
        audit_action="COMPLAINT_EXTERNAL_REF_RECORDED",
        target_id=c.package_reference,
        is_public_to_citizen=False,
    )
    db.commit()
    db.refresh(c)
    return _serialize_complaint(c)
