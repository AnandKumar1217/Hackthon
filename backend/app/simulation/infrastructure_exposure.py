from typing import Any

from sqlalchemy import select
from sqlalchemy.orm import Session

from app.models import GeospatialDataset, GeospatialFeature, InfrastructureExposure
from app.services.incident_service import haversine_meters


def evaluate_infrastructure_exposure(
    db: Session,
    *,
    job_id,
    scenario_id,
    zones: list[dict[str, Any]],
) -> dict[str, Any]:
    """
    Evaluate spatial intersection & proximity of authorized critical facilities to scenario zones.
    Protects sensitive utility infrastructure details from public callers.
    """
    facilities = db.scalars(
        select(GeospatialFeature).where(
            GeospatialFeature.feature_type.in_(
                ["hospital", "school", "fire_station", "critical_facility", "substation"]
            )
        )
    ).all()
    ds = db.scalar(
        select(GeospatialDataset).where(GeospatialDataset.dataset_key == "karnataka_critical_facilities")
    )

    if not facilities:
        return {
            "status": "UNAVAILABLE",
            "count": 0,
            "disclosure": "Critical facility exposure unavailable — no licensed/OSM facility nodes loaded locally.",
            "items": [],
        }

    records = []
    for fac in facilities:
        best_dist = 99999.0
        intersects = False
        for z in zones:
            d = haversine_meters(fac.latitude, fac.longitude, z["latitude"], z["longitude"])
            if d < best_dist:
                best_dist = d
            if d <= z["estimated_spread_radius_m"] and z["accumulation_tier"] in {"MODERATE", "HIGH", "EXTREME"}:
                intersects = True

        restricted = fac.feature_type in {"substation", "power_grid"}
        row = InfrastructureExposure(
            job_id=job_id,
            scenario_id=scenario_id,
            facility_id=fac.source_feature_id,
            facility_name=fac.name,
            facility_type=fac.feature_type,
            latitude=fac.latitude,
            longitude=fac.longitude,
            distance_meters=round(best_dist, 1),
            intersects_scenario_zone=intersects,
            assessment_confidence=0.62 if intersects else 0.48,
            data_source=ds.original_provider if ds else "OpenStreetMap Contributors (ODbL v1.0)",
            is_restricted_detail=restricted,
        )
        db.add(row)
        records.append(row)

    db.flush()
    return {
        "status": "AVAILABLE",
        "count": len(records),
        "intersecting_count": sum(1 for r in records if r.intersects_scenario_zone),
        "disclosure": "Spatial proximity against non-validated scenario zones only.",
        "items": [
            {
                "id": str(r.id),
                "facility_name": r.facility_name,
                "facility_type": r.facility_type,
                "distance_meters": r.distance_meters,
                "intersects_scenario_zone": r.intersects_scenario_zone,
                "assessment_confidence": r.assessment_confidence,
                "data_source": r.data_source,
                "is_restricted_detail": r.is_restricted_detail,
            }
            for r in records
        ],
    }
