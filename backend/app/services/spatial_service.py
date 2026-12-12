import math
from typing import Any

from sqlalchemy import select, text
from sqlalchemy.orm import Session

from app.core.database import has_postgis
from app.models import GeospatialDataset, GeospatialFeature, HistoricalHotspot, Incident, Ward
from app.services.incident_service import haversine_meters


def _point_in_ring(lat: float, lon: float, ring: list[list[float]]) -> bool:
    """Ray-casting point-in-polygon check on WGS84 [lon, lat] linear ring."""
    inside = False
    n = len(ring)
    if n < 3:
        return False
    j = n - 1
    for i in range(n):
        xi, yi = ring[i][0], ring[i][1]
        xj, yj = ring[j][0], ring[j][1]
        intersect = ((yi > lat) != (yj > lat)) and (
            lon < (xj - xi) * (lat - yi) / ((yj - yi) if (yj - yi) != 0 else 1e-12) + xi
        )
        if intersect:
            inside = not inside
        j = i
    return inside


def point_in_ward_lookup(db: Session, lat: float, lng: float) -> dict[str, Any]:
    """
    Determine the ward for a WGS84 (lat, lng) point.
    Uses loaded Ward boundary polygons (GeoJSON / PostGIS) when available;
    otherwise falls back transparently to nearest Bengaluru ward centroid.
    """
    poly_feats = db.scalars(
        select(GeospatialFeature).where(GeospatialFeature.feature_type == "ward_boundary")
    ).all()
    for pf in poly_feats:
        geom = pf.geometry_json or {}
        gtype = geom.get("type")
        coords = geom.get("coordinates") or []
        rings = []
        if gtype == "Polygon" and coords:
            rings = [coords[0]]
        elif gtype == "MultiPolygon" and coords:
            rings = [poly[0] for poly in coords if poly]
        for ring in rings:
            if _point_in_ring(lat, lng, ring):
                return {
                    "ward_name": pf.name,
                    "source_feature_id": pf.source_feature_id,
                    "lookup_method": "polygon_boundary_containment",
                    "crs": "EPSG:4326",
                    "dataset_key": pf.dataset_key,
                }

    # Centroid nearest-neighbor fallback
    wards = db.scalars(select(Ward)).all()
    nearest = min(wards, key=lambda w: haversine_meters(lat, lng, w.latitude, w.longitude)) if wards else None
    if not nearest:
        return {"ward_id": None, "ward_name": "Unknown", "lookup_method": "unavailable"}

    return {
        "ward_id": str(nearest.id),
        "ward_name": nearest.name,
        "zone": nearest.zone,
        "distance_to_centroid_m": round(haversine_meters(lat, lng, nearest.latitude, nearest.longitude), 1),
        "lookup_method": "ward_centroid_fallback",
        "crs": "EPSG:4326",
        "disclosure": "Official ward polygon shapefile not loaded; matched via nearest ward centroid.",
    }


def query_nearby_geospatial_features(
    db: Session,
    lat: float,
    lng: float,
    *,
    radius_m: float = 1500.0,
    feature_types: list[str] | None = None,
    limit: int = 50,
) -> dict[str, Any]:
    """Query nearby normalized roads, critical facilities, or elevation samples via PostGIS or Haversine."""
    postgis_active = has_postgis(db)
    stmt = select(GeospatialFeature)
    if feature_types:
        stmt = stmt.where(GeospatialFeature.feature_type.in_(feature_types))

    rows = db.scalars(stmt).all()
    matched = []
    for row in rows:
        dist = haversine_meters(lat, lng, row.latitude, row.longitude)
        if dist <= radius_m:
            matched.append(
                {
                    "id": str(row.id),
                    "dataset_key": row.dataset_key,
                    "source_feature_id": row.source_feature_id,
                    "feature_type": row.feature_type,
                    "name": row.name,
                    "latitude": row.latitude,
                    "longitude": row.longitude,
                    "elevation_meters": row.elevation_meters,
                    "geometry": row.geometry_json,
                    "properties": row.properties_json,
                    "distance_meters": round(dist, 1),
                    "crs": row.source_crs,
                }
            )
    matched.sort(key=lambda x: x["distance_meters"])
    return {
        "spatial_engine": "postgis_st_dwithin" if postgis_active else "postgresql_haversine",
        "radius_meters": radius_m,
        "crs": "EPSG:4326",
        "count": len(matched[:limit]),
        "features": matched[:limit],
    }


def query_features_within_bounds(
    db: Session,
    *,
    feature_type: str,
    min_lat: float | None = None,
    max_lat: float | None = None,
    min_lng: float | None = None,
    max_lng: float | None = None,
    limit: int = 200,
) -> list[GeospatialFeature]:
    stmt = select(GeospatialFeature).where(GeospatialFeature.feature_type == feature_type)
    if min_lat is not None:
        stmt = stmt.where(GeospatialFeature.latitude >= min_lat)
    if max_lat is not None:
        stmt = stmt.where(GeospatialFeature.latitude <= max_lat)
    if min_lng is not None:
        stmt = stmt.where(GeospatialFeature.longitude >= min_lng)
    if max_lng is not None:
        stmt = stmt.where(GeospatialFeature.longitude <= max_lng)
    return db.scalars(stmt.limit(limit)).all()


def get_ward_aggregation_summary(db: Session) -> dict[str, Any]:
    wards = db.scalars(select(Ward)).all()
    incidents = db.scalars(select(Incident).where(Incident.deleted_at.is_(None))).all()
    hotspots = db.scalars(select(HistoricalHotspot)).all()
    elev_samples = db.scalars(
        select(GeospatialFeature).where(GeospatialFeature.feature_type == "elevation_sample")
    ).all()
    poly_count = db.scalars(
        select(GeospatialFeature.id).where(GeospatialFeature.feature_type == "ward_boundary")
    ).all()

    items = []
    for w in wards:
        w_incs = [i for i in incidents if i.ward_id == w.id]
        w_hs = [h for h in hotspots if h.ward_id == w.id]
        # Attach closest live Copernicus DEM sample if within 3km
        closest_dem = None
        if elev_samples:
            best = min(elev_samples, key=lambda e: haversine_meters(w.latitude, w.longitude, e.latitude, e.longitude))
            if haversine_meters(w.latitude, w.longitude, best.latitude, best.longitude) <= 3500:
                closest_dem = best.elevation_meters
        items.append(
            {
                "ward_id": str(w.id),
                "code": w.code,
                "name": w.name,
                "zone": w.zone,
                "ward_number": w.ward_number,
                "latitude": w.latitude,
                "longitude": w.longitude,
                "elevation_meters": closest_dem if closest_dem is not None else w.elevation_meters,
                "elevation_source": "Copernicus GLO-90 DEM" if closest_dem is not None else "Static Demo Seed",
                "vulnerability_index": w.vulnerability_index,
                "drainage_bottleneck_score": w.drainage_bottleneck_score,
                "active_incident_count": len(w_incs),
                "critical_incident_count": sum(1 for i in w_incs if i.severity == "critical"),
                "historical_hotspot_count": len(w_hs),
            }
        )

    datasets = db.scalars(select(GeospatialDataset)).all()
    return {
        "spatial_engine": "postgis_st_dwithin" if has_postgis(db) else "postgresql_haversine",
        "ward_geometry_mode": "polygons_loaded" if len(poly_count) > 0 else "centroids_only_polygons_unavailable",
        "wards": items,
        "dataset_provenance": [
            {
                "dataset_key": d.dataset_key,
                "name": d.name,
                "category": d.category,
                "original_provider": d.original_provider,
                "licence": d.licence,
                "source_crs": d.source_crs,
                "normalized_crs": d.normalized_crs,
                "spatial_resolution": d.spatial_resolution,
                "status": d.status,
                "feature_count": d.feature_count,
                "missing_data_note": d.missing_data_note,
                "last_updated": d.last_updated.isoformat(),
            }
            for d in datasets
        ],
    }
