import uuid

from fastapi import APIRouter, Depends, HTTPException, Query
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.core.database import get_db
from app.core.dependencies import get_optional_user
from app.models import Department, Incident, User, Ward
from app.services.incident_service import CATEGORY_DEFAULT_DEPT

router = APIRouter(tags=["Jurisdictions & Departments"])


@router.get("/departments")
def list_departments(db: Session = Depends(get_db)):
    rows = db.scalars(select(Department).order_by(Department.code)).all()
    return [
        {
            "id": str(d.id),
            "code": d.code,
            "name": d.name,
            "short_name": d.short_name,
            "responsibilities": d.responsibilities,
            "sla_minutes": d.sla_minutes,
            "official_mapping_verified": d.official_mapping_verified,
        }
        for d in rows
    ]


@router.get("/jurisdictions/recommend")
def recommend_jurisdiction(
    category: str | None = None,
    ward_id: uuid.UUID | None = None,
    incident_id: uuid.UUID | None = None,
    _user: User | None = Depends(get_optional_user),
    db: Session = Depends(get_db),
):
    if incident_id:
        inc = db.get(Incident, incident_id)
        if not inc:
            raise HTTPException(status_code=404, detail="Incident not found.")
        category = inc.category
        ward_id = inc.ward_id

    dept_code = CATEGORY_DEFAULT_DEPT.get(category or "", "BBMP_SWD")
    dept = db.scalar(select(Department).where(Department.code == dept_code))
    ward = db.get(Ward, ward_id) if ward_id else None

    official_verified = bool(dept and dept.official_mapping_verified)
    notice = (
        None
        if official_verified
        else "Jurisdiction recommendation requires verification."
    )

    return {
        "recommended_department_code": dept_code,
        "department_name": dept.name if dept else dept_code,
        "ward_name": ward.name if ward else None,
        "ward_zone": ward.zone if ward else None,
        "official_mapping_verified": official_verified,
        "requires_verification": not official_verified,
        "notice": notice or "Official mapping verified.",
        "advisory_message": "Jurisdiction recommendation requires verification." if not official_verified else None,
    }
