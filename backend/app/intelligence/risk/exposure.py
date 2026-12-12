from typing import Any

from sqlalchemy.orm import Session

from app.intelligence.geospatial.spatial_analysis import analyze_incident_spatial_context
from app.models import Incident, Ward


def analyze_exposure(db: Session, incident: Incident) -> dict[str, Any]:
    spatial = analyze_incident_spatial_context(db, incident)
    ward = db.get(Ward, incident.ward_id)

    # Note: Do NOT fabricate road/school/hospital/exact population counts!
    # Only ward-level synthetic demonstration baseline exists; licensed facility & census grids are unavailable.
    if not ward:
        return {
            "exposure_available": False,
            "status_message": "Exposure analysis unavailable — required geospatial dataset not connected.",
            "exposure_range_min": 0,
            "exposure_range_max": 0,
            "exposure_score": 40,
            "spatial_context": spatial,
        }

    # Approximate ward-corridor band (never exact person counts)
    sev_factor = {"critical": 1.0, "high": 0.65, "medium": 0.35, "low": 0.15}.get(incident.severity, 0.4)
    base = int(ward.population_estimate * 0.015 * sev_factor)
    range_min = max(100, int(round(base * 0.75, -1)))
    range_max = max(range_min + 250, int(round(base * 1.25, -1)))
    exposure_score = min(96, max(20, int(round((range_max / 2500.0) * 100))))

    return {
        "exposure_available": False,
        "status_message": (
            "Exposure analysis unavailable — required geospatial dataset not connected "
            "(licensed road network, hospital/school GIS, and micro-census datasets missing). "
            "Showing coarse ward-level demonstration band only."
        ),
        "exposure_range_min": range_min,
        "exposure_range_max": range_max,
        "exposure_band_label": f"Approx. {range_min:,}–{range_max:,} commuters/residents (coarse demo band, unvalidated)",
        "exposure_score": exposure_score,
        "spatial_context": spatial,
    }
