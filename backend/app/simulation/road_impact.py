from datetime import datetime, timezone
from typing import Any

from sqlalchemy import select
from sqlalchemy.orm import Session

from app.models import GeospatialDataset, GeospatialFeature, Incident, IncidentReport, RoadImpactAssessment
from app.services.incident_service import haversine_meters


def evaluate_road_impacts(
    db: Session,
    *,
    job_id,
    scenario_id,
    zones: list[dict[str, Any]],
    incidents: list[Incident],
) -> dict[str, Any]:
    """
    Evaluate road accessibility strictly using loaded GeoJSON/OSM road segments.
    Clearly separates CONFIRMED_CLOSURE, REPORTED_WATERLOGGING, MODELLED_POTENTIAL_IMPACT,
    and UNVERIFIED_CONDITION. Never invents road segments or certifies flooded routes safe.
    """
    roads = db.scalars(
        select(GeospatialFeature).where(GeospatialFeature.feature_type == "road_segment")
    ).all()
    road_ds = db.scalar(
        select(GeospatialDataset).where(GeospatialDataset.dataset_key == "osm_bbmp_roads_drains")
    )

    if not roads:
        return {
            "status": "UNAVAILABLE",
            "count": 0,
            "disclosure": (
                "Road accessibility analysis unavailable — required OSM / BBMP road network dataset is not connected. "
                "Never certifies roads safe without ground evidence."
            ),
            "items": [],
        }

    records = []
    for road in roads:
        classification = "UNVERIFIED_CONDITION"
        advisory = "No active incident or high modelled zone overlap detected (NOT a road-safety certification)."
        min_dist = 99999.0

        # Check active observed incidents first (highest precedence over simulation!)
        for inc in incidents:
            d = haversine_meters(road.latitude, road.longitude, inc.latitude, inc.longitude)
            min_dist = min(min_dist, d)
            if d <= 160.0 and inc.status in {"VERIFIED", "UNDER_REVIEW", "ASSIGNED", "RESPONSE_IN_PROGRESS"}:
                classification = "CONFIRMED_CLOSURE" if inc.severity == "critical" else "REPORTED_WATERLOGGING"
                advisory = f"Adjacent active incident {inc.reference_code} ({inc.status}). Avoid unsafe routing."
                break
            elif d <= 220.0:
                classification = "REPORTED_WATERLOGGING"
                advisory = f"Nearby unverified citizen report {inc.reference_code} ({round(d)}m)."

        # If not triggered by incident, check non-validated scenario zone intersection
        if classification == "UNVERIFIED_CONDITION":
            for z in zones:
                if z["accumulation_tier"] in {"HIGH", "EXTREME"}:
                    zd = haversine_meters(road.latitude, road.longitude, z["latitude"], z["longitude"])
                    if zd <= z["estimated_spread_radius_m"]:
                        classification = "MODELLED_POTENTIAL_IMPACT"
                        min_dist = round(zd, 1)
                        advisory = (
                            f"Inside non-validated scenario zone {z['ward_name']} ({z['accumulation_tier']}). "
                            "Modelled advisory only — field verification required."
                        )
                        break

        row = RoadImpactAssessment(
            job_id=job_id,
            scenario_id=scenario_id,
            road_feature_id=road.source_feature_id,
            road_name=road.name,
            impact_classification=classification,
            latitude=road.latitude,
            longitude=road.longitude,
            distance_meters=round(min_dist if min_dist < 99990 else 0.0, 1),
            data_source=road_ds.original_provider if road_ds else "OSM Overpass (ODbL v1.0)",
            advisory_note=advisory,
        )
        db.add(row)
        records.append(row)

    db.flush()
    return {
        "status": "AVAILABLE",
        "count": len(records),
        "disclosure": "Distinguishes observed/verified reports from non-validated scenario impact. Safe routing not inferred.",
        "items": [
            {
                "id": str(r.id),
                "road_name": r.road_name,
                "impact_classification": r.impact_classification,
                "distance_meters": r.distance_meters,
                "data_source": r.data_source,
                "advisory_note": r.advisory_note,
            }
            for r in records
        ],
    }


def compute_live_road_accessibility(db: Session) -> dict[str, Any]:
    """
    Phase 11 Standalone Safety-First Road Accessibility Endpoint.
    Returns timestamped corridor accessibility assessments combining active observed incidents
    and OSM road segments (`EPSG:4326` -> metric Haversine meters).
    CRITICAL SAFETY RULE: Never declares an un-reported street 'SAFE'. Unaffected/unobserved segments
    remain explicitly UNOBSERVED_CONDITION with uncertainty disclosures.
    """
    now = datetime.now(timezone.utc)
    roads = db.scalars(
        select(GeospatialFeature).where(GeospatialFeature.feature_type == "road_segment")
    ).all()
    road_ds = db.scalar(
        select(GeospatialDataset).where(GeospatialDataset.dataset_key == "osm_bbmp_roads_drains")
    )
    active_incidents = db.scalars(
        select(Incident).where(Incident.status.notin_(["CLOSED", "REJECTED", "RESOLVED"]))
    ).all()

    if not roads:
        return {
            "status": "UNAVAILABLE",
            "epistemic_label": "UNAVAILABLE",
            "crs": "EPSG:4326 (metric buffer Haversine m)",
            "evaluated_at": now.isoformat(),
            "safety_disclosure": (
                "Road accessibility analysis unavailable — OSM / BBMP road segments not synced. "
                "Never infer safe road passage from absence of reports."
            ),
            "corridors": [],
        }

    items = []
    for road in roads:
        state = "UNOBSERVED_CONDITION"
        matched_incidents: list[str] = []
        min_dist = 99999.0
        freshest_age_mins = None
        note = "No active flood incident within 220m buffer (NOT a road safety guarantee)."

        for inc in active_incidents:
            d = haversine_meters(road.latitude, road.longitude, inc.latitude, inc.longitude)
            if d <= 220.0:
                matched_incidents.append(inc.reference_code)
                min_dist = min(min_dist, d)
                age_m = round(max(0.0, (now - inc.created_at).total_seconds() / 60.0), 1)
                freshest_age_mins = age_m if freshest_age_mins is None else min(freshest_age_mins, age_m)
                if d <= 160.0 and inc.status in {"VERIFIED", "UNDER_REVIEW", "ASSIGNED", "RESPONSE_IN_PROGRESS"}:
                    state = "CONFIRMED_IMPACTED" if inc.severity == "critical" else "REPORTED_WATERLOGGING"
                    note = f"Matched incident {inc.reference_code} ({inc.status}, {round(d)}m away). Avoid unsafe traversal."
                elif state == "UNOBSERVED_CONDITION":
                    state = "CAUTION_NEARBY_UNVERIFIED"
                    note = f"Unverified report {inc.reference_code} {round(d)}m away — caution advised."

        items.append(
            {
                "road_feature_id": road.source_feature_id,
                "road_name": road.name,
                "latitude": road.latitude,
                "longitude": road.longitude,
                "accessibility_state": state,
                "evidence_incident_ids": matched_incidents,
                "nearest_incident_m": round(min_dist, 1) if matched_incidents else None,
                "data_freshness_minutes": freshest_age_mins,
                "uncertainty_note": note,
            }
        )

    items.sort(
        key=lambda x: (
            0
            if x["accessibility_state"] == "CONFIRMED_IMPACTED"
            else 1
            if x["accessibility_state"] == "REPORTED_WATERLOGGING"
            else 2
            if x["accessibility_state"] == "CAUTION_NEARBY_UNVERIFIED"
            else 3
        )
    )

    return {
        "status": "AVAILABLE",
        "epistemic_label": "OBSERVED",
        "crs": "EPSG:4326 (metric buffer via Haversine EPSG:32643 approximation)",
        "dataset_source": road_ds.original_provider if road_ds else "OSM Overpass (ODbL v1.0)",
        "dataset_licence": road_ds.licence if road_ds else "ODbL v1.0",
        "evaluated_at": now.isoformat(),
        "total_corridors_evaluated": len(items),
        "impacted_count": sum(1 for x in items if x["accessibility_state"] != "UNOBSERVED_CONDITION"),
        "safety_disclosure": (
            "Corridors without incident overlap are strictly marked UNOBSERVED_CONDITION. "
            "Never assume a corridor is passable without field or BTP Traffic confirmation."
        ),
        "corridors": items,
    }
