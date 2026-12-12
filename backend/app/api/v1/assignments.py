from datetime import datetime, timezone
import uuid

from fastapi import APIRouter, Depends, HTTPException, Query, status
from pydantic import BaseModel, Field
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.core.database import get_db
from app.core.dependencies import require_roles
from app.models import Assignment, Incident, Team, User, UserRole
from app.services.incident_service import record_event_and_audit, sync_reports_status
from app.services.ws_manager import ws_manager

router = APIRouter(tags=["Teams & Assignments"])


class CreateAssignmentBody(BaseModel):
    incident_id: uuid.UUID
    team_id: uuid.UUID
    notes: str | None = None
    eta_minutes: int = Field(default=15, ge=1, le=360)


@router.get("/teams")
def list_teams(
    _user: User = Depends(require_roles(UserRole.RESPONDER, UserRole.OPERATOR, UserRole.ADMIN)),
    db: Session = Depends(get_db),
):
    teams = db.scalars(select(Team).order_by(Team.name)).all()
    return [
        {
            "id": str(t.id),
            "code": t.code,
            "name": t.name,
            "department_id": str(t.department_id),
            "department_code": t.department_code,
            "vehicle_id": t.vehicle_id,
            "crew_size": t.crew_size,
            "equipment": t.equipment,
            "base_ward_id": str(t.base_ward_id) if t.base_ward_id else None,
            "status": t.status,
            "active_incident_id": str(t.active_incident_id) if t.active_incident_id else None,
            "latitude": t.latitude,
            "longitude": t.longitude,
            "map_x": t.map_x,
            "map_y": t.map_y,
        }
        for t in teams
    ]


@router.get("/assignments")
def list_assignments(
    limit: int = Query(default=100, ge=1, le=200),
    offset: int = Query(default=0, ge=0),
    _user: User = Depends(require_roles(UserRole.RESPONDER, UserRole.OPERATOR, UserRole.ADMIN)),
    db: Session = Depends(get_db),
):
    rows = db.scalars(select(Assignment).order_by(Assignment.assigned_at.desc()).limit(limit).offset(offset)).all()
    return [
        {
            "id": str(a.id),
            "incident_id": str(a.incident_id),
            "team_id": str(a.team_id),
            "department_code": a.department_code,
            "assigned_by_name": a.assigned_by_name,
            "eta_minutes": a.eta_minutes,
            "status": a.status,
            "notes": a.notes,
            "assigned_at": a.assigned_at.isoformat(),
            "completed_at": a.completed_at.isoformat() if a.completed_at else None,
        }
        for a in rows
    ]


@router.post("/assignments", status_code=status.HTTP_201_CREATED)
async def create_assignment(
    payload: CreateAssignmentBody,
    operator: User = Depends(require_roles(UserRole.OPERATOR, UserRole.ADMIN)),
    db: Session = Depends(get_db),
):
    inc = db.get(Incident, payload.incident_id)
    team = db.get(Team, payload.team_id)
    if not inc or not team:
        raise HTTPException(status_code=404, detail="Incident or team not found.")

    # Mark any prior active assignment for this team as reassigned
    prior_team_assignments = db.scalars(
        select(Assignment).where(Assignment.team_id == team.id, Assignment.status == "active")
    ).all()
    prev_id = None
    for pa in prior_team_assignments:
        pa.status = "reassigned"
        pa.completed_at = datetime.now(timezone.utc)
        prev_id = pa.id

    asn = Assignment(
        incident_id=inc.id,
        team_id=team.id,
        department_code=team.department_code,
        assigned_by_user_id=operator.id,
        assigned_by_name=operator.full_name,
        eta_minutes=payload.eta_minutes,
        status="active",
        notes=payload.notes,
        reassigned_from_assignment_id=prev_id,
    )
    db.add(asn)
    team.status = "dispatched"
    team.active_incident_id = inc.id
    if inc.status != "RESPONSE_IN_PROGRESS":
        inc.status = "ASSIGNED"
    inc.updated_at = datetime.now(timezone.utc)

    sync_reports_status(db, inc.id, inc.status)
    record_event_and_audit(
        db,
        incident_id=inc.id,
        actor=operator,
        actor_name=operator.full_name,
        actor_role=operator.role.value,
        event_type="team_assigned",
        title=f"{team.name} Assigned",
        description=payload.notes or f"Assigned {team.name} (ETA {payload.eta_minutes}m).",
        audit_action="TEAM_ASSIGNED",
        target_id=inc.reference_code,
    )
    db.commit()
    db.refresh(asn)
    await ws_manager.broadcast_event(
        "incident.assigned",
        {"incident_id": str(inc.id), "assignment_id": str(asn.id), "team_id": str(team.id)},
        authority_only=True,
    )
    return {
        "id": str(asn.id),
        "incident_id": str(asn.incident_id),
        "team_id": str(asn.team_id),
        "status": asn.status,
        "assigned_at": asn.assigned_at.isoformat(),
    }
