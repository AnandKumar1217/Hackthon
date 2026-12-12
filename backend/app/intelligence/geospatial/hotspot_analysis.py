from sqlalchemy import select
from sqlalchemy.orm import Session

from app.models import HistoricalHotspot, Incident
from app.services.incident_service import haversine_meters


def compute_hotspot_proximity_score(db: Session, incident: Incident) -> dict:
    hotspots = db.scalars(select(HistoricalHotspot)).all()
    closest = None
    min_dist = float("inf")
    for hs in hotspots:
        dist = haversine_meters(incident.latitude, incident.longitude, hs.latitude, hs.longitude)
        if dist < min_dist:
            min_dist = dist
            closest = hs

    if closest and min_dist <= 1500:
        proximity_score = max(40, min(95, int(round(95 - (min_dist / 1500.0) * 45))))
        return {
            "nearest_hotspot_name": closest.name,
            "distance_meters": round(min_dist, 1),
            "proximity_score": proximity_score,
            "events_last_5_years": closest.events_last_5_years,
        }

    return {
        "nearest_hotspot_name": None,
        "distance_meters": None,
        "proximity_score": 30,
        "events_last_5_years": 0,
    }
