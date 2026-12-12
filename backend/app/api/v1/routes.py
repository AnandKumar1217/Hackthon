from fastapi import APIRouter, Depends, Request
from pydantic import BaseModel, Field
from sqlalchemy.orm import Session

from app.core.database import get_db
from app.core.dependencies import get_optional_user
from app.core.rate_limit import enforce_rate_limit
from app.models import User
from app.services.routing_service import alternate_route_service

router = APIRouter(prefix="/routes", tags=["Alternate Routing"])


class AlternateRouteRequest(BaseModel):
    start_lat: float = Field(ge=-90.0, le=90.0)
    start_lng: float = Field(ge=-180.0, le=180.0)
    dest_lat: float = Field(ge=-90.0, le=90.0)
    dest_lng: float = Field(ge=-180.0, le=180.0)


@router.get("/flood-zones")
def get_active_flood_avoid_zones(
    db: Session = Depends(get_db),
    _user: User | None = Depends(get_optional_user),
):
    """Return ~150 m GeoJSON polygons around active unresolved flood incidents (Danger)."""
    incidents = alternate_route_service.list_active_unresolved_incidents(db)
    avoid_zones_geojson, _ = alternate_route_service.build_avoid_zones_geojson(incidents)
    return {
        "avoid_radius_meters": 150,
        "incident_count": len(incidents),
        "avoid_zones_geojson": avoid_zones_geojson,
    }


@router.post("/alternate")
def compute_alternate_route(
    payload: AlternateRouteRequest,
    request: Request,
    db: Session = Depends(get_db),
    _user: User | None = Depends(get_optional_user),
):
    """
    Compute an OpenRouteService driving-car route avoiding ~150 m polygons
    around all active unresolved flood incidents.
    Never falls back to routing through flooded areas.
    """
    enforce_rate_limit(request, limit_override=30)
    return alternate_route_service.compute_alternate_route(
        db,
        start_lat=payload.start_lat,
        start_lng=payload.start_lng,
        dest_lat=payload.dest_lat,
        dest_lng=payload.dest_lng,
    )
