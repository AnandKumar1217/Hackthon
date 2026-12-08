from fastapi import APIRouter, Depends, Query
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.core.database import get_db
from app.models import Ward

router = APIRouter(prefix="/wards", tags=["Bengaluru Wards"])


@router.get("")
def list_wards(
    zone: str | None = Query(default=None),
    db: Session = Depends(get_db),
):
    stmt = select(Ward)
    if zone:
        stmt = stmt.where(Ward.zone == zone)
    rows = db.scalars(stmt.order_by(Ward.vulnerability_index.desc())).all()
    return [
        {
            "id": str(w.id),
            "code": w.code,
            "name": w.name,
            "zone": w.zone,
            "ward_number": w.ward_number,
            "population_estimate": w.population_estimate,
            "vulnerability_index": w.vulnerability_index,
            "drainage_bottleneck_score": w.drainage_bottleneck_score,
            "latitude": w.latitude,
            "longitude": w.longitude,
            "map_x": w.map_x,
            "map_y": w.map_y,
            "elevation_meters": w.elevation_meters,
            "sla_target_minutes": w.sla_target_minutes,
        }
        for w in rows
    ]
