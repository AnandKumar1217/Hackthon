from sqlalchemy import select, text
from sqlalchemy.orm import Session

from app.core.database import has_postgis
from app.models import Incident
from app.services.incident_service import haversine_meters


def find_nearby_incidents_for_clustering(
    db: Session,
    *,
    latitude: float,
    longitude: float,
    exclude_incident_id,
    max_distance_meters: float = 600.0,
) -> list[tuple[Incident, float]]:
    if has_postgis(db):
        rows = db.scalars(
            select(Incident).where(
                Incident.deleted_at.is_(None),
                Incident.id != exclude_incident_id,
                Incident.status.notin_(["CLOSED", "REJECTED"]),
                text(
                    "ST_DWithin(geom, ST_SetSRID(ST_MakePoint(:lng, :lat), 4326)::geography, :rad)"
                ).bindparams(lng=longitude, lat=latitude, rad=max_distance_meters),
            )
        ).all()
        return [
            (inc, haversine_meters(latitude, longitude, inc.latitude, inc.longitude))
            for inc in rows
        ]

    candidates = db.scalars(
        select(Incident).where(
            Incident.deleted_at.is_(None),
            Incident.id != exclude_incident_id,
            Incident.status.notin_(["CLOSED", "REJECTED"]),
        )
    ).all()
    results: list[tuple[Incident, float]] = []
    for inc in candidates:
        dist = haversine_meters(latitude, longitude, inc.latitude, inc.longitude)
        if dist <= max_distance_meters:
            results.append((inc, dist))
    results.sort(key=lambda pair: pair[1])
    return results
