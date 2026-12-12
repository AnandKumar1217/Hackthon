from datetime import datetime, timezone
from typing import Any

from sqlalchemy import select
from sqlalchemy.orm import Session

from app.core.database import has_postgis
from app.models import GeospatialDataset, HistoricalHotspot, Incident, Ward
from app.services.incident_service import haversine_meters
from app.services.spatial_service import query_nearby_geospatial_features

DATASET_PROVENANCE: list[dict[str, Any]] = [
    {
        "dataset_id": "fg_bengaluru_wards_demo",
        "name": "Bengaluru Ward Centroids & Vulnerability Demo Table",
        "owner": "FLOODGUARD Phase 1/2 Synthetic Seed",
        "source": "Internal demonstration seed (derived from public BBMP ward names)",
        "licence": "Internal Demonstration Only",
        "coverage": "10 major Bengaluru flood-prone wards",
        "spatial_resolution": "Ward centroid point (approx.)",
        "last_updated": "2026-12-08T00:00:00Z",
        "data_freshness": "Static synthetic baseline",
        "permitted_usage": "UI/UX and architectural demonstration only",
        "connected": True,
    },
    {
        "dataset_id": "fg_historical_hotspots_demo",
        "name": "Bengaluru Chronic Waterlogging Hotspots (Reference Demo)",
        "owner": "FLOODGUARD Synthetic Seed",
        "source": "Synthetic urban flood planning reference",
        "licence": "Internal Demonstration Only",
        "coverage": "6 chronic corridors",
        "spatial_resolution": "Corridor point",
        "last_updated": "2026-12-08T00:00:00Z",
        "data_freshness": "Static synthetic baseline",
        "permitted_usage": "Advisory planning overlay only",
        "connected": True,
    },
    {
        "dataset_id": "osm_bbmp_roads_drains",
        "name": "Authoritative Road Network & Stormwater Drain Polylines",
        "owner": "BBMP / OpenStreetMap (Not Connected)",
        "source": "External GIS feed",
        "licence": "N/A — Not Connected",
        "coverage": "Unavailable",
        "spatial_resolution": "Unavailable",
        "last_updated": None,
        "data_freshness": "Not Connected",
        "permitted_usage": "Requires Phase 4 GIS ingestion",
        "connected": False,
    },
    {
        "dataset_id": "karnataka_critical_facilities",
        "name": "Licensed Hospitals, Schools & Electrical Substation Layer",
        "owner": "Karnataka GIS / Health Dept (Not Connected)",
        "source": "External registry",
        "licence": "N/A — Not Connected",
        "coverage": "Unavailable",
        "spatial_resolution": "Unavailable",
        "last_updated": None,
        "data_freshness": "Not Connected",
        "permitted_usage": "Requires authorized institutional data-sharing agreement",
        "connected": False,
    },
]


def analyze_incident_spatial_context(db: Session, incident: Incident) -> dict[str, Any]:
    ward = db.get(Ward, incident.ward_id)
    hotspots = db.scalars(select(HistoricalHotspot)).all()
    nearby_hotspots = []
    for hs in hotspots:
        dist = haversine_meters(incident.latitude, incident.longitude, hs.latitude, hs.longitude)
        if dist <= 2500:
            nearby_hotspots.append(
                {
                    "id": str(hs.id),
                    "name": hs.name,
                    "distance_meters": round(dist, 1),
                    "events_last_5_years": hs.events_last_5_years,
                    "risk_tier": hs.risk_tier,
                }
            )
    nearby_hotspots.sort(key=lambda x: x["distance_meters"])

    roads_nearby = query_nearby_geospatial_features(
        db, incident.latitude, incident.longitude, radius_m=600.0, feature_types=["road_segment"]
    )
    facilities_nearby = query_nearby_geospatial_features(
        db,
        incident.latitude,
        incident.longitude,
        radius_m=1500.0,
        feature_types=["hospital", "school", "fire_station", "critical_facility"],
    )
    live_datasets = db.scalars(select(GeospatialDataset)).all()
    provenance_rows = (
        [
            {
                "dataset_id": d.dataset_key,
                "name": d.name,
                "owner": d.original_provider,
                "licence": d.licence,
                "coverage": d.geographic_coverage,
                "spatial_resolution": d.spatial_resolution,
                "crs": d.normalized_crs,
                "last_updated": d.last_updated.isoformat(),
                "connected": d.status in {"CONNECTED", "PARTIAL"},
                "status": d.status,
                "missing_data_note": d.missing_data_note,
            }
            for d in live_datasets
        ]
        if live_datasets
        else DATASET_PROVENANCE
    )

    return {
        "analyzed_at": datetime.now(timezone.utc).isoformat(),
        "spatial_engine": "postgis_st_dwithin" if has_postgis(db) else "postgresql_haversine",
        "ward_context": {
            "ward_id": str(ward.id) if ward else None,
            "ward_name": ward.name if ward else "Unknown",
            "zone": ward.zone if ward else "Unknown",
            "vulnerability_index": ward.vulnerability_index if ward else None,
            "drainage_bottleneck_score": ward.drainage_bottleneck_score if ward else None,
        },
        "nearby_historical_hotspots": nearby_hotspots,
        "nearby_road_segments": roads_nearby["features"][:10],
        "nearby_critical_facilities": facilities_nearby["features"][:10],
        "road_segments_status": (
            f"Found {roads_nearby['count']} OSM road segment(s) within 600m (ODbL v1.0)."
            if roads_nearby["count"] > 0
            else "Exposure analysis unavailable — required geospatial dataset not connected."
        ),
        "critical_facilities_status": (
            f"Found {facilities_nearby['count']} public OSM emergency node(s) within 1.5km (ODbL v1.0)."
            if facilities_nearby["count"] > 0
            else "Exposure analysis unavailable — required geospatial dataset not connected."
        ),
        "dataset_provenance": provenance_rows,
    }
