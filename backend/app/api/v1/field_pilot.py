"""
Phase 25 Controlled Field Pilot Readiness, Demo Scenario Runner & Feedback API.
Mounted at /api/v1/field-pilot/*.
Strictly enforces backend RBAC; every demo action is tagged as synthetic & non-emergency.
"""
from typing import Literal

from fastapi import APIRouter, Depends, HTTPException, status
from pydantic import BaseModel, Field
from sqlalchemy.orm import Session

from app.core.database import get_db
from app.core.dependencies import get_current_user, require_roles
from app.field_pilot import (
    DEMO_VALIDATION_SCENARIOS,
    FEEDBACK_CATEGORIES,
    export_sanitized_pilot_bundle,
    get_pilot_readiness_audit,
    list_pilot_feedback,
    run_controlled_demo_scenario,
    submit_pilot_feedback,
    update_pilot_feedback_status,
)
from app.models import User, UserRole

router = APIRouter(prefix="/field-pilot", tags=["Phase 25 Field Pilot & Validation"])


@router.get("/overview")
def read_field_pilot_overview(
    _actor: User = Depends(require_roles(UserRole.RESPONDER, UserRole.OPERATOR, UserRole.ADMIN)),
    db: Session = Depends(get_db),
):
    return {
        **get_pilot_readiness_audit(db),
        "demo_scenarios": DEMO_VALIDATION_SCENARIOS,
        "feedback_categories": list(FEEDBACK_CATEGORIES),
        "feedback_items": list_pilot_feedback(),
    }


class DemoRunBody(BaseModel):
    scenario_code: str = Field(min_length=3, max_length=64)


@router.post("/demo/run", status_code=status.HTTP_201_CREATED)
def trigger_controlled_demo_scenario(
    body: DemoRunBody,
    actor: User = Depends(require_roles(UserRole.OPERATOR, UserRole.ADMIN)),
    db: Session = Depends(get_db),
):
    try:
        return run_controlled_demo_scenario(db, scenario_code=body.scenario_code, actor=actor)
    except ValueError as exc:
        raise HTTPException(status_code=422, detail=str(exc)) from exc


@router.get("/export")
def export_field_pilot_validation_report(
    _actor: User = Depends(require_roles(UserRole.OPERATOR, UserRole.ADMIN)),
    db: Session = Depends(get_db),
):
    audit = get_pilot_readiness_audit(db)
    return export_sanitized_pilot_bundle(db, audit, list_pilot_feedback())


class FeedbackCreateBody(BaseModel):
    category: str
    severity: Literal["critical", "high", "medium", "low"] = "medium"
    title: str = Field(min_length=4, max_length=160)
    reproduction_steps: str = Field(min_length=6, max_length=600)


@router.post("/feedback", status_code=status.HTTP_201_CREATED)
def create_pilot_feedback_item(
    body: FeedbackCreateBody,
    actor: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    try:
        return submit_pilot_feedback(
            db,
            category=body.category,
            severity=body.severity,
            title=body.title,
            reproduction_steps=body.reproduction_steps,
            actor=actor,
        )
    except ValueError as exc:
        raise HTTPException(status_code=422, detail=str(exc)) from exc


class FeedbackStatusBody(BaseModel):
    status: Literal["OPEN", "IN_TRIAGE", "FIXED", "WONT_FIX"]


@router.patch("/feedback/{feedback_id}")
def patch_pilot_feedback_status(
    feedback_id: str,
    body: FeedbackStatusBody,
    actor: User = Depends(require_roles(UserRole.OPERATOR, UserRole.ADMIN)),
    db: Session = Depends(get_db),
):
    item = update_pilot_feedback_status(db, feedback_id=feedback_id, new_status=body.status, actor=actor)
    if not item:
        raise HTTPException(status_code=404, detail="Feedback item not found.")
    return item
