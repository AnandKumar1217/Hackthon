"""
Phase 18 Unified Emergency Operations Center (EOC) REST Router (`/api/v1/eoc/*`).
Strictly role-gated to authorized authority personnel (`RESPONDER`, `OPERATOR`, `ADMIN`).
"""
import uuid

from fastapi import APIRouter, Depends, HTTPException, Query, status
from pydantic import BaseModel, Field
from sqlalchemy.orm import Session

from app.core.database import get_db
from app.core.dependencies import require_roles
from app.models import Incident, User, UserRole
from app.operations.eoc_engine import (
    acknowledge_department_handoff,
    create_eoc_task,
    create_shift_handover,
    evaluate_operational_escalations,
    generate_situation_report,
    get_eoc_command_summary,
    list_eoc_tasks,
    manage_public_advisory_workflow,
    record_post_event_review,
    transfer_incident_department,
    update_eoc_task,
)

router = APIRouter(prefix="/eoc", tags=["Phase 18 Emergency Operations Center"])


@router.get("/overview")
def eoc_command_overview(
    ward_id: uuid.UUID | None = None,
    category: str | None = None,
    severity: str | None = None,
    status_filter: str | None = Query(default=None, alias="status"),
    department_code: str | None = None,
    hours_window: int | None = Query(default=None, ge=1, le=720),
    _user: User = Depends(require_roles(UserRole.RESPONDER, UserRole.OPERATOR, UserRole.ADMIN)),
    db: Session = Depends(get_db),
):
    return get_eoc_command_summary(
        db,
        ward_id=ward_id,
        category=category,
        severity=severity,
        status_filter=status_filter,
        department_code=department_code,
        hours_window=hours_window,
    )


class DepartmentTransferRequest(BaseModel):
    target_department_code: str = Field(min_length=2, max_length=40)
    reason: str = Field(min_length=4, max_length=600)


@router.post("/incidents/{incident_id}/transfer")
def transfer_responsibility(
    incident_id: uuid.UUID,
    payload: DepartmentTransferRequest,
    operator: User = Depends(require_roles(UserRole.OPERATOR, UserRole.ADMIN)),
    db: Session = Depends(get_db),
):
    inc = db.get(Incident, incident_id)
    if not inc or inc.deleted_at is not None:
        raise HTTPException(status_code=404, detail="Incident not found.")
    try:
        return transfer_incident_department(
            db,
            incident=inc,
            target_department_code=payload.target_department_code,
            reason=payload.reason,
            operator=operator,
        )
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc))


class HandoffAckRequest(BaseModel):
    department_code: str = Field(min_length=2, max_length=40)
    note: str = Field(default="", max_length=600)


@router.post("/incidents/{incident_id}/acknowledge")
def acknowledge_handoff(
    incident_id: uuid.UUID,
    payload: HandoffAckRequest,
    actor: User = Depends(require_roles(UserRole.RESPONDER, UserRole.OPERATOR, UserRole.ADMIN)),
    db: Session = Depends(get_db),
):
    inc = db.get(Incident, incident_id)
    if not inc or inc.deleted_at is not None:
        raise HTTPException(status_code=404, detail="Incident not found.")
    try:
        return acknowledge_department_handoff(
            db,
            incident=inc,
            department_code=payload.department_code,
            note=payload.note,
            actor=actor,
        )
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc))


class TaskCreateRequest(BaseModel):
    incident_id: uuid.UUID
    department_code: str
    task_type: str = Field(default="inspect_waterlogging")
    title: str = Field(min_length=4, max_length=200)
    priority: str = Field(default="high")
    resource_category: str | None = "field_inspection_team"
    team_id: uuid.UUID | None = None
    due_minutes: int | None = Field(default=45, ge=5, le=1440)


@router.get("/tasks")
def list_tasks(
    incident_id: uuid.UUID | None = None,
    _user: User = Depends(require_roles(UserRole.RESPONDER, UserRole.OPERATOR, UserRole.ADMIN)),
    db: Session = Depends(get_db),
):
    return {"tasks": list_eoc_tasks(db, incident_id=incident_id)}


@router.post("/tasks", status_code=status.HTTP_201_CREATED)
def create_task(
    payload: TaskCreateRequest,
    operator: User = Depends(require_roles(UserRole.OPERATOR, UserRole.ADMIN)),
    db: Session = Depends(get_db),
):
    inc = db.get(Incident, payload.incident_id)
    if not inc or inc.deleted_at is not None:
        raise HTTPException(status_code=404, detail="Incident not found.")
    try:
        return create_eoc_task(
            db,
            incident=inc,
            department_code=payload.department_code,
            task_type=payload.task_type,
            title=payload.title,
            priority=payload.priority,
            resource_category=payload.resource_category,
            team_id=payload.team_id,
            due_minutes=payload.due_minutes,
            actor=operator,
        )
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc))


class TaskUpdateRequest(BaseModel):
    status: str
    evidence_note: str | None = None
    completion_record: str | None = None


@router.patch("/tasks/{task_id}")
def update_task(
    task_id: str,
    payload: TaskUpdateRequest,
    actor: User = Depends(require_roles(UserRole.RESPONDER, UserRole.OPERATOR, UserRole.ADMIN)),
    db: Session = Depends(get_db),
):
    try:
        return update_eoc_task(
            db,
            task_id=task_id,
            new_status=payload.status,
            evidence_note=payload.evidence_note,
            completion_record=payload.completion_record,
            actor=actor,
        )
    except LookupError as exc:
        raise HTTPException(status_code=404, detail=str(exc))
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc))


@router.post("/escalations/evaluate")
def run_escalations(
    persist: bool = Query(default=True),
    cooldown_minutes: int = Query(default=30, ge=1, le=240),
    actor: User = Depends(require_roles(UserRole.OPERATOR, UserRole.ADMIN)),
    db: Session = Depends(get_db),
):
    return evaluate_operational_escalations(
        db,
        persist_notifications=persist,
        cooldown_minutes=cooldown_minutes,
        actor=actor,
    )


@router.get("/situation-report")
def get_situation_report(
    report_type: str = Query(default="current", pattern="^(current|shift_handover|ward_summary|post_event)$"),
    hours_window: int = Query(default=24, ge=1, le=720),
    ward_id: uuid.UUID | None = None,
    actor: User = Depends(require_roles(UserRole.RESPONDER, UserRole.OPERATOR, UserRole.ADMIN)),
    db: Session = Depends(get_db),
):
    return generate_situation_report(
        db,
        report_type=report_type,
        hours_window=hours_window,
        ward_id=ward_id,
        actor=actor,
    )


class ShiftHandoverRequest(BaseModel):
    outgoing_shift_label: str = Field(min_length=2, max_length=120)
    incoming_supervisor: str = Field(min_length=2, max_length=120)
    next_shift_priorities: list[str] = Field(default_factory=list)
    notes: str = Field(default="", max_length=1500)


@router.post("/handovers", status_code=status.HTTP_201_CREATED)
def log_shift_handover(
    payload: ShiftHandoverRequest,
    actor: User = Depends(require_roles(UserRole.OPERATOR, UserRole.ADMIN)),
    db: Session = Depends(get_db),
):
    return create_shift_handover(
        db,
        outgoing_shift_label=payload.outgoing_shift_label,
        incoming_supervisor=payload.incoming_supervisor,
        next_shift_priorities=payload.next_shift_priorities,
        notes=payload.notes,
        actor=actor,
    )


class PublicAdvisoryRequest(BaseModel):
    action: str = Field(pattern="^(draft|approve_publish|retract)$")
    advisory_id: str | None = None
    title: str | None = None
    message: str | None = None
    severity: str = Field(default="high")
    source_attribution: str = Field(default="EOC Operator Review")
    ward_id: uuid.UUID | None = None
    incident_id: uuid.UUID | None = None
    expires_hours: int = Field(default=6, ge=1, le=72)


@router.post("/advisories")
async def process_public_advisory(
    payload: PublicAdvisoryRequest,
    operator: User = Depends(require_roles(UserRole.OPERATOR, UserRole.ADMIN)),
    db: Session = Depends(get_db),
):
    try:
        return await manage_public_advisory_workflow(
            db,
            action=payload.action,
            advisory_id=payload.advisory_id,
            title=payload.title,
            message=payload.message,
            severity=payload.severity,
            source_attribution=payload.source_attribution,
            ward_id=payload.ward_id,
            incident_id=payload.incident_id,
            expires_hours=payload.expires_hours,
            actor=operator,
        )
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc))


class PostEventReviewRequest(BaseModel):
    documented_impact: str = Field(min_length=5, max_length=1000)
    response_delay_notes: str = Field(default="None noted", max_length=600)
    preventive_actions: list[str] = Field(default_factory=list)
    hotspot_recurrence_confirmed: bool = False


@router.post("/incidents/{incident_id}/post-event-review")
def log_post_event_review(
    incident_id: uuid.UUID,
    payload: PostEventReviewRequest,
    operator: User = Depends(require_roles(UserRole.OPERATOR, UserRole.ADMIN)),
    db: Session = Depends(get_db),
):
    inc = db.get(Incident, incident_id)
    if not inc or inc.deleted_at is not None:
        raise HTTPException(status_code=404, detail="Incident not found.")
    return record_post_event_review(
        db,
        incident=inc,
        documented_impact=payload.documented_impact,
        response_delay_notes=payload.response_delay_notes,
        preventive_actions=payload.preventive_actions,
        hotspot_recurrence_confirmed=payload.hotspot_recurrence_confirmed,
        actor=operator,
    )
