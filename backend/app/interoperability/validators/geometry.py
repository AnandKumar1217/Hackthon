"""Strict GeoJSON & coordinate topology validator with CRS normalization."""
from typing import Any

from app.interoperability.transformations.crs import (
    crs_to_wgs84_lon_lat,
    normalize_crs_identifier,
    polygon_area_sq_meters_utm43n,
)


def _transform_coord_pair(pt: Any, source_crs: str, *, epsg4326_lat_first: bool = False) -> list[float]:
    if not isinstance(pt, (list, tuple)) or len(pt) < 2:
        raise ValueError(f"Coordinate must have at least [x, y]; got {pt!r}.")
    if not isinstance(pt[0], (int, float)) or not isinstance(pt[1], (int, float)):
        raise ValueError(f"Coordinate components must be numeric; got {pt!r}.")
    lon, lat = crs_to_wgs84_lon_lat(float(pt[0]), float(pt[1]), source_crs, epsg4326_lat_first=epsg4326_lat_first)
    return [lon, lat]


def validate_and_normalize_geometry(
    geometry: dict[str, Any] | None,
    *,
    source_crs: str = "EPSG:4326",
    epsg4326_lat_first: bool = False,
) -> dict[str, Any]:
    """
    Validate geometry non-emptiness, ring closure, coordinate range/units,
    and normalize into canonical GeoJSON (CRS84 [lon, lat] order).
    Returns dict with normalized geometry, centroid [lon, lat], metric area (for polygons), and steps.
    """
    if not isinstance(geometry, dict):
        raise ValueError("Geometry object is missing or not a JSON object.")
    gtype = geometry.get("type")
    coords = geometry.get("coordinates")
    canonical_src = normalize_crs_identifier(source_crs)

    if not gtype or coords is None:
        raise ValueError("Empty or malformed geometry: missing 'type' or 'coordinates'.")

    area_sq_m: float | None = None
    if gtype == "Point":
        norm_pt = _transform_coord_pair(coords, canonical_src, epsg4326_lat_first=epsg4326_lat_first)
        normalized = {"type": "Point", "coordinates": norm_pt}
        centroid = norm_pt
    elif gtype == "LineString":
        if not isinstance(coords, list) or len(coords) < 2:
            raise ValueError("LineString requires at least 2 vertices.")
        norm_line = [_transform_coord_pair(p, canonical_src, epsg4326_lat_first=epsg4326_lat_first) for p in coords]
        normalized = {"type": "LineString", "coordinates": norm_line}
        centroid = [
            round(sum(p[0] for p in norm_line) / len(norm_line), 7),
            round(sum(p[1] for p in norm_line) / len(norm_line), 7),
        ]
    elif gtype == "Polygon":
        if not isinstance(coords, list) or not coords:
            raise ValueError("Polygon geometry has empty rings.")
        norm_rings = []
        for r_idx, ring in enumerate(coords):
            if not isinstance(ring, list) or len(ring) < 4:
                raise ValueError(f"Polygon ring {r_idx} must contain at least 4 coordinates (closed linear ring).")
            nring = [_transform_coord_pair(p, canonical_src, epsg4326_lat_first=epsg4326_lat_first) for p in ring]
            if nring[0] != nring[-1]:
                raise ValueError(f"Polygon ring {r_idx} is not closed (first vertex != last vertex).")
            area_check = polygon_area_sq_meters_utm43n(nring)
            if r_idx == 0 and area_check <= 0.0:
                raise ValueError("Degenerate Polygon exterior ring with zero metric area.")
            if r_idx == 0:
                area_sq_m = area_check
            norm_rings.append(nring)
        ext = norm_rings[0][:-1]
        centroid = [
            round(sum(p[0] for p in ext) / len(ext), 7),
            round(sum(p[1] for p in ext) / len(ext), 7),
        ]
        normalized = {"type": "Polygon", "coordinates": norm_rings}
    elif gtype == "MultiPolygon":
        if not isinstance(coords, list) or not coords:
            raise ValueError("MultiPolygon geometry is empty.")
        norm_polys = []
        total_area = 0.0
        for p_idx, poly in enumerate(coords):
            if not isinstance(poly, list) or not poly:
                raise ValueError(f"MultiPolygon member {p_idx} is empty.")
            norm_rings = []
            for r_idx, ring in enumerate(poly):
                if not isinstance(ring, list) or len(ring) < 4:
                    raise ValueError(f"MultiPolygon[{p_idx}] ring {r_idx} must contain >= 4 positions.")
                nring = [_transform_coord_pair(p, canonical_src, epsg4326_lat_first=epsg4326_lat_first) for p in ring]
                if nring[0] != nring[-1]:
                    raise ValueError(f"MultiPolygon[{p_idx}] ring {r_idx} is not closed.")
                a_m2 = polygon_area_sq_meters_utm43n(nring)
                if r_idx == 0:
                    total_area += a_m2
                norm_rings.append(nring)
            norm_polys.append(norm_rings)
        ext0 = norm_polys[0][0][:-1]
        centroid = [
            round(sum(p[0] for p in ext0) / len(ext0), 7),
            round(sum(p[1] for p in ext0) / len(ext0), 7),
        ]
        area_sq_m = round(total_area, 2)
        normalized = {"type": "MultiPolygon", "coordinates": norm_polys}
    else:
        raise ValueError(f"Unsupported GeoJSON geometry type '{gtype}'. Supported: Point, LineString, Polygon, MultiPolygon.")

    return {
        "geometry": normalized,
        "centroid_lon_lat": centroid,
        "area_sq_meters_utm43n": area_sq_m,
        "source_crs": canonical_src,
        "normalized_crs": "EPSG:4326",
        "transformation_applied": canonical_src != "EPSG:4326" or epsg4326_lat_first,
    }
