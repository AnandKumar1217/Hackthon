"""RFC 7946 GeoJSON & OGC API - Features v1.0 Core + Part 2 CRS Serializer."""
from datetime import datetime, timezone
from typing import Any

from sqlalchemy import select
from sqlalchemy.orm import Session

from app.interoperability.transformations.crs import wgs84_lon_lat_to_crs
from app.models import GeospatialFeature, HistoricalHotspot, Incident, Ward

OGC_COLLECTIONS: list[dict[str, Any]] = [
    {
        "id": "bengaluru_wards",
        "title": "Bengaluru Ward Anchors & Boundaries",
        "description": "Public-safe administrative ward points/polygons; switches automatically between centroid anchors and mounted polygons.",
        "itemType": "feature",
        "crs": [
            "http://www.opengis.net/def/crs/OGC/1.3/CRS84",
            "http://www.opengis.net/def/crs/EPSG/0/4326",
            "http://www.opengis.net/def/crs/EPSG/0/32643",
        ],
    },
    {
        "id": "flood_incidents_public",
        "title": "FLOODGUARD Public-Safe Flood Incidents",
        "description": "Approximate public flood incident locations (coarsened/non-PII; excludes citizen phone numbers and private media).",
        "itemType": "feature",
        "crs": [
            "http://www.opengis.net/def/crs/OGC/1.3/CRS84",
            "http://www.opengis.net/def/crs/EPSG/0/4326",
            "http://www.opengis.net/def/crs/EPSG/0/32643",
        ],
    },
    {
        "id": "historical_hotspots",
        "title": "Historical Flood Hotspot Reference Corridors",
        "description": "Synthetic/reference historical waterlogging corridors for situational benchmark display.",
        "itemType": "feature",
        "crs": [
            "http://www.opengis.net/def/crs/OGC/1.3/CRS84",
            "http://www.opengis.net/def/crs/EPSG/0/4326",
            "http://www.opengis.net/def/crs/EPSG/0/32643",
        ],
    },
    {
        "id": "osm_and_civic_features",
        "title": "Normalized OpenCivic & Geospatial Layer Features",
        "description": "Non-restricted civic facilities, roads, and mounted ward polygons; strictly redacts substations & power_grid assets.",
        "itemType": "feature",
        "crs": [
            "http://www.opengis.net/def/crs/OGC/1.3/CRS84",
            "http://www.opengis.net/def/crs/EPSG/0/4326",
            "http://www.opengis.net/def/crs/EPSG/0/32643",
        ],
    },
]


def _reproject_coords(coords: Any, target_crs: str) -> Any:
    if target_crs in {"EPSG:4326", "CRS84"}:
        return coords
    if isinstance(coords, (list, tuple)) and coords and isinstance(coords[0], (int, float)):
        tr = wgs84_lon_lat_to_crs(float(coords[0]), float(coords[1]), target_crs)
        return [tr.x, tr.y]
    return [_reproject_coords(c, target_crs) for c in coords]


def _project_geometry(geom: dict[str, Any], target_crs: str) -> dict[str, Any]:
    if target_crs in {"EPSG:4326", "CRS84"}:
        return geom
    return {"type": geom["type"], "coordinates": _reproject_coords(geom["coordinates"], target_crs)}


def _in_bbox(lon: float, lat: float, bbox: tuple[float, float, float, float] | None) -> bool:
    if not bbox:
        return True
    min_x, min_y, max_x, max_y = bbox
    return min_x <= lon <= max_x and min_y <= lat <= max_y


def build_geojson_collection(
    db: Session,
    *,
    collection_id: str,
    bbox: tuple[float, float, float, float] | None = None,
    since_dt: datetime | None = None,
    until_dt: datetime | None = None,
    target_crs: str = "EPSG:4326",
    limit: int = 50,
    offset: int = 0,
    include_non_public_restricted: bool = False,
) -> tuple[dict[str, Any], int]:
    """Query one collection cleanly, strip PII/restricted assets, filter bbox/time, and serialize as RFC 7946 FeatureCollection."""
    features: list[dict[str, Any]] = []

    if collection_id == "bengaluru_wards":
        poly_rows = db.scalars(select(GeospatialFeature).where(GeospatialFeature.feature_type == "ward_boundary")).all()
        if poly_rows:
            for r in poly_rows:
                if not _in_bbox(r.longitude, r.latitude, bbox):
                    continue
                geom = r.geometry_json or {"type": "Point", "coordinates": [r.longitude, r.latitude]}
                features.append(
                    {
                        "type": "Feature",
                        "id": str(r.id),
                        "geometry": _project_geometry(geom, target_crs),
                        "properties": {
                            "source_feature_id": r.source_feature_id,
                            "name": r.name,
                            "dataset_key": r.dataset_key,
                            "source_crs": r.source_crs,
                            "geometry_mode": "polygon_boundary",
                        },
                    }
                )
        else:
            wards = db.scalars(select(Ward).order_by(Ward.code)).all()
            for w in wards:
                if not _in_bbox(w.longitude, w.latitude, bbox):
                    continue
                features.append(
                    {
                        "type": "Feature",
                        "id": str(w.id),
                        "geometry": _project_geometry({"type": "Point", "coordinates": [w.longitude, w.latitude]}, target_crs),
                        "properties": {
                            "ward_code": w.code,
                            "name": w.name,
                            "zone": w.zone,
                            "elevation_meters": w.elevation_meters,
                            "source_crs": "EPSG:4326",
                            "geometry_mode": "centroid_anchor_only",
                        },
                    }
                )

    elif collection_id == "flood_incidents_public":
        incs = db.scalars(select(Incident).where(Incident.deleted_at.is_(None)).order_by(Incident.created_at.desc())).all()
        for inc in incs:
            lon = float(inc.public_longitude if inc.public_longitude is not None else round(inc.longitude, 3))
            lat = float(inc.public_latitude if inc.public_latitude is not None else round(inc.latitude, 3))
            if not _in_bbox(lon, lat, bbox):
                continue
            ct = inc.created_at if inc.created_at.tzinfo else inc.created_at.replace(tzinfo=timezone.utc)
            if since_dt and ct < since_dt:
                continue
            if until_dt and ct > until_dt:
                continue
            features.append(
                {
                    "type": "Feature",
                    "id": inc.reference_code,
                    "geometry": _project_geometry({"type": "Point", "coordinates": [lon, lat]}, target_crs),
                    "properties": {
                        "reference_code": inc.reference_code,
                        "category": inc.category,
                        "severity": inc.severity,
                        "status": inc.status,
                        "fpi_score": inc.fpi_score,
                        "rank_band": inc.rank_band,
                        "created_at": ct.isoformat(),
                        "is_demo_data": inc.is_demo_data,
                        "privacy_mode": "APPROXIMATE_PUBLIC_COORDINATE",
                    },
                }
            )

    elif collection_id == "historical_hotspots":
        rows = db.scalars(select(HistoricalHotspot)).all()
        for h in rows:
            if not _in_bbox(h.longitude, h.latitude, bbox):
                continue
            features.append(
                {
                    "type": "Feature",
                    "id": h.code,
                    "geometry": _project_geometry({"type": "Point", "coordinates": [h.longitude, h.latitude]}, target_crs),
                    "properties": {
                        "code": h.code,
                        "name": h.name,
                        "historical_event_count": h.historical_event_count,
                        "severity_label": h.severity_label,
                        "epistemic_label": "HISTORICAL_DEMO_REFERENCE",
                    },
                }
            )

    elif collection_id == "osm_and_civic_features":
        rows = db.scalars(select(GeospatialFeature).order_by(GeospatialFeature.created_at.desc())).all()
        for f in rows:
            props = f.properties_json if isinstance(f.properties_json, dict) else {}
            if not include_non_public_restricted:
                cat = str(props.get("category") or f.feature_type or "").lower()
                if props.get("is_restricted") or cat in {"substation", "power_grid"}:
                    continue
            if not _in_bbox(f.longitude, f.latitude, bbox):
                continue
            geom = f.geometry_json if isinstance(f.geometry_json, dict) and f.geometry_json.get("type") else {
                "type": "Point",
                "coordinates": [f.longitude, f.latitude],
            }
            features.append(
                {
                    "type": "Feature",
                    "id": f"{f.dataset_key}:{f.source_feature_id}",
                    "geometry": _project_geometry(geom, target_crs),
                    "properties": {
                        "dataset_key": f.dataset_key,
                        "source_feature_id": f.source_feature_id,
                        "feature_type": f.feature_type,
                        "name": f.name,
                        "elevation_meters": f.elevation_meters,
                        "source_crs": f.source_crs,
                    },
                }
            )
    else:
        raise KeyError(f"Unknown OGC collection '{collection_id}'.")

    total = len(features)
    sliced = features[offset : offset + limit]
    payload: dict[str, Any] = {
        "type": "FeatureCollection",
        "numberMatched": total,
        "numberReturned": len(sliced),
        "timeStamp": datetime.now(timezone.utc).isoformat(),
        "crs_metadata": {
            "output_crs": target_crs,
            "axis_order": "(easting_m, northing_m)" if target_crs in {"EPSG:32643", "EPSG:3857"} else "(longitude, latitude)",
            "provenance_note": "Includes synthetic/demo fixtures where tagged; official government redistribution requires authorization.",
        },
        "features": sliced,
    }
    return payload, total
