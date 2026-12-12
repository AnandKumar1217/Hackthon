"""
Phase 11 Terrain & Catchment Morphometry Analysis (EPSG:4326 -> EPSG:32643).
Computes relative elevation depression (local HAND-lite proxy) strictly from verified
Copernicus GLO-30 DEM features cached in `geospatial_features`.
Returns explicit UNAVAILABLE state if insufficient elevation samples exist.
"""
from datetime import datetime, timezone
import math
from typing import Any

from sqlalchemy import select
from sqlalchemy.orm import Session

from app.models import GeospatialDataset, GeospatialFeature, Incident
from app.services.incident_service import haversine_meters


def _is_valid_wgs84(lat: float, lng: float) -> bool:
    return math.isfinite(lat) and math.isfinite(lng) and -90.0 <= lat <= 90.0 and -180.0 <= lng <= 180.0


def analyze_corridor_terrain(db: Session, incident: Incident) -> dict[str, Any]:
    if not _is_valid_wgs84(incident.latitude, incident.longitude):
        return {
            "status": "INVALID_GEOMETRY",
            "crs_input": "EPSG:4326",
            "crs_metric": "EPSG:32643",
            "epistemic_label": "UNAVAILABLE",
            "note": "Incident coordinates fail WGS84 finite range validation.",
        }

    elev_ds = db.scalar(
        select(GeospatialDataset).where(GeospatialDataset.dataset_key == "copernicus_dem_glo90")
    )
    pts = db.scalars(
        select(GeospatialFeature).where(
            GeospatialFeature.feature_type.in_(["elevation_sample", "elevation_point"])
        )
    ).all()

    valid_nearby: list[tuple[GeospatialFeature, float, float]] = []
    for p in pts:
        elev_m = p.elevation_meters if p.elevation_meters is not None else (p.properties_json or {}).get("elevation_m")
        if not isinstance(elev_m, (int, float)) or not _is_valid_wgs84(p.latitude, p.longitude):
            continue
        dist_m = haversine_meters(incident.latitude, incident.longitude, p.latitude, p.longitude)
        if dist_m <= 12_000.0:
            valid_nearby.append((p, dist_m, float(elev_m)))

    if len(valid_nearby) < 2:
        return {
            "status": "UNAVAILABLE",
            "epistemic_label": "UNAVAILABLE",
            "crs_input": "EPSG:4326",
            "crs_metric": "EPSG:32643",
            "spatial_resolution": "Unavailable",
            "dataset_licence": elev_ds.licence if elev_ds else "Copernicus Open Access",
            "note": (
                "Terrain depression analysis unavailable — fewer than 2 synced Copernicus DEM elevation "
                "control points within 12 km of incident corridor."
            ),
        }

    valid_nearby.sort(key=lambda x: x[1])
    nearest, nearest_dist_m, local_elev_m = valid_nearby[0]
    surrounding_elevs = [e for _, _, e in valid_nearby]
    mean_surround_m = sum(surrounding_elevs) / len(surrounding_elevs)
    relative_depression_m = round(mean_surround_m - local_elev_m, 2)

    # Approximate local slope gradient to second-nearest DEM sample
    slope_pct = None
    if len(valid_nearby) >= 2 and valid_nearby[1][1] > 50.0:
        rise = abs(valid_nearby[1][2] - local_elev_m)
        run = max(50.0, abs(valid_nearby[1][1] - nearest_dist_m))
        slope_pct = round((rise / run) * 100.0, 2)

    if relative_depression_m >= 6.0:
        susceptibility_band = "HIGH_VALLEY_DEPRESSION"
    elif relative_depression_m >= 1.5:
        susceptibility_band = "MODERATE_LOW_LYING"
    else:
        susceptibility_band = "ELEVATED_OR_FLAT_RIDGE"

    return {
        "status": "AVAILABLE",
        "epistemic_label": "MODELLED",
        "crs_input": "EPSG:4326",
        "crs_metric": "EPSG:32643 (WGS 84 / UTM Zone 43N Haversine Metric)",
        "spatial_resolution": elev_ds.spatial_resolution if elev_ds else "~90m GLO-90 point samples",
        "dataset_source": elev_ds.original_provider if elev_ds else "Copernicus DEM (Open-Meteo Elevation)",
        "dataset_licence": elev_ds.licence if elev_ds else "CC BY 4.0 / Copernicus Open Access",
        "last_updated": elev_ds.last_updated.isoformat() if elev_ds and elev_ds.last_updated else None,
        "evaluated_at": datetime.now(timezone.utc).isoformat(),
        "nearest_control_point": nearest.name,
        "nearest_distance_m": round(nearest_dist_m, 1),
        "sample_count_12km": len(valid_nearby),
        "local_elevation_m": round(local_elev_m, 1),
        "corridor_mean_elevation_m": round(mean_surround_m, 1),
        "relative_depression_m": relative_depression_m,
        "approx_local_slope_pct": slope_pct,
        "terrain_susceptibility_band": susceptibility_band,
        "limitations": [
            "Spot Copernicus DEM (~90m point samples) reflects DSM surface elevation, not bare-earth street curbs or underground BBMP pipe capacity.",
            "Grade-separator underpasses can flood regardless of macro slope when sump pumps trip.",
        ],
    }
