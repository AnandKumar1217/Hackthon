"""
FLOODGUARD Phase 20 — Bengaluru Coordinate Reference System (CRS) Policy & Transforms.

Policy:
1. Canonical Interchange CRS: EPSG:4326 / OGC:CRS84 (WGS84, longitude-latitude decimal degrees in GeoJSON).
2. Canonical Projected Metric CRS for Bengaluru: EPSG:32643 (WGS 84 / UTM Zone 43N, central meridian 75E,
   covering 72E-78E; Bengaluru ~77.59E experiences < 0.04% linear scale distortion).
   Use EPSG:32643 for Euclidean distance, bounding width/height, setback buffers, and area in m^2.
3. Display / Tile Overlay CRS: EPSG:3857 (Web Mercator, metres; NEVER used for area calculations).
4. Source CRS Metadata: Always preserved alongside original values; degrees & metres must never mix.
"""
from dataclasses import dataclass
import math
from typing import Any


BENGALURU_CRS_POLICY: dict[str, Any] = {
    "interchange_crs": "EPSG:4326",
    "interchange_geojson_urn": "http://www.opengis.net/def/crs/OGC/1.3/CRS84",
    "recommended_projected_crs": "EPSG:32643",
    "projected_crs_name": "WGS 84 / UTM zone 43N",
    "projected_crs_rationale": (
        "Bengaluru lies at 77.35E-77.85E within UTM Zone 43N (72E-78E, central meridian 75E). "
        "Linear scale distortion stays below 0.04% across city wards, avoiding severe polar/Web Mercator (EPSG:3857) scale inflation."
    ),
    "axis_orders": {
        "CRS84 / GeoJSON": "(longitude, latitude) in decimal degrees",
        "EPSG:4326 (WGS84)": "API query/display uses latitude, longitude explicitly named; GeoJSON arrays use [longitude, latitude]",
        "EPSG:32643 (UTM 43N)": "(easting_m, northing_m) in metres; Bengaluru Easting ~760,000-805,000m, Northing ~1,415,000-1,465,000m",
        "EPSG:3857 (Web Mercator)": "(x_m, y_m) in metres (tile rendering only — prohibited for metric area/distance)",
    },
    "supported_crs_codes": ["EPSG:4326", "CRS84", "EPSG:32643", "EPSG:3857"],
}


CRS_ALIASES: dict[str, str] = {
    "EPSG:4326": "EPSG:4326",
    "WGS84": "EPSG:4326",
    "URN:OGC:DEF:CRS:EPSG::4326": "EPSG:4326",
    "HTTP://WWW.OPENGIS.NET/DEF/CRS/EPSG/0/4326": "EPSG:4326",
    "CRS84": "CRS84",
    "OGC:CRS84": "CRS84",
    "URN:OGC:DEF:CRS:OGC:1.3:CRS84": "CRS84",
    "HTTP://WWW.OPENGIS.NET/DEF/CRS/OGC/1.3/CRS84": "CRS84",
    "EPSG:32643": "EPSG:32643",
    "UTM_43N": "EPSG:32643",
    "URN:OGC:DEF:CRS:EPSG::32643": "EPSG:32643",
    "HTTP://WWW.OPENGIS.NET/DEF/CRS/EPSG/0/32643": "EPSG:32643",
    "EPSG:3857": "EPSG:3857",
    "WEB_MERCATOR": "EPSG:3857",
    "URN:OGC:DEF:CRS:EPSG::3857": "EPSG:3857",
    "HTTP://WWW.OPENGIS.NET/DEF/CRS/EPSG/0/3857": "EPSG:3857",
}

# WGS84 ellipsoid constants
_A = 6378137.0
_E2 = 0.00669437999014
_K0 = 0.9996
_ORIGIN_SHIFT = 20037508.342789244


@dataclass(frozen=True)
class TransformResult:
    x: float
    y: float
    target_crs: str
    unit: str
    source_crs: str


def normalize_crs_identifier(crs: str | None) -> str:
    raw = (crs or "EPSG:4326").strip().upper()
    canonical = CRS_ALIASES.get(raw)
    if not canonical:
        raise ValueError(
            f"Unsupported CRS identifier '{crs}'. Allowed codes: EPSG:4326, OGC:CRS84, EPSG:32643 (UTM 43N), EPSG:3857."
        )
    return canonical


def check_finite_and_unit_consistency(x: float, y: float, source_crs: str) -> str:
    """Prevent accidental mixing of decimal degrees and projected metres."""
    if not (math.isfinite(x) and math.isfinite(y)):
        raise ValueError("Non-finite (NaN or Inf) coordinate value rejected.")
    canonical = normalize_crs_identifier(source_crs)
    if canonical in {"EPSG:4326", "CRS84"}:
        # GeoJSON/CRS84 always expects (lon, lat). Detect obvious metre values passed as degrees!
        if abs(x) > 360.0 or abs(y) > 360.0:
            raise ValueError(
                f"Unit mismatch error: values ({x}, {y}) exceed geographic degree bounds for '{canonical}'. "
                "Did you pass projected metres (e.g., EPSG:32643) without specifying source CRS?"
            )
    else:
        # Projected metres (UTM 43N or Web Mercator). Reject small degree numbers mistaken for metres.
        if abs(x) < 180.0 and abs(y) < 180.0:
            raise ValueError(
                f"Unit mismatch error: values ({x}, {y}) look like decimal degrees, not metres required by '{canonical}'."
            )
    return canonical


def crs_to_wgs84_lon_lat(
    x: float,
    y: float,
    source_crs: str = "EPSG:4326",
    *,
    epsg4326_lat_first: bool = False,
) -> tuple[float, float]:
    """
    Convert any supported CRS coordinate pair into canonical GeoJSON (longitude, latitude) WGS84 degrees.
    Note: By default matches GeoJSON/CRS84 (x=lon, y=lat). Set epsg4326_lat_first=True when ingesting legacy ISO (lat, lon).
    """
    canonical = check_finite_and_unit_consistency(x, y, source_crs)

    if canonical in {"EPSG:4326", "CRS84"}:
        if epsg4326_lat_first and canonical == "EPSG:4326":
            lat, lon = float(x), float(y)
        else:
            lon, lat = float(x), float(y)
        if not (-180.0 <= lon <= 180.0 and -90.0 <= lat <= 90.0):
            raise ValueError(
                f"Coordinates out of WGS84 range (lon={lon}, lat={lat}). Verify axis order ([lon, lat] expected in GeoJSON)."
            )
        return round(lon, 7), round(lat, 7)

    if canonical == "EPSG:3857":
        lon = (x / _ORIGIN_SHIFT) * 180.0
        lat_merc = (y / _ORIGIN_SHIFT) * 180.0
        lat = 180.0 / math.pi * (2.0 * math.atan(math.exp(lat_merc * math.pi / 180.0)) - math.pi / 2.0)
        if not (-180.0 <= lon <= 180.0 and -85.06 <= lat <= 85.06):
            raise ValueError(f"Web Mercator coordinate out of valid domain: ({x}, {y}).")
        return round(lon, 7), round(lat, 7)

    if canonical == "EPSG:32643":
        if not (100000.0 <= x <= 900000.0 and 0.0 <= y <= 10000000.0):
            raise ValueError(f"UTM Zone 43N coordinate out of valid Easting/Northing domain: ({x}, {y}).")
        e1 = (1.0 - math.sqrt(1.0 - _E2)) / (1.0 + math.sqrt(1.0 - _E2))
        x_adj = x - 500000.0
        m_val = y / _K0
        mu = m_val / (_A * (1.0 - _E2 / 4.0 - 3.0 * (_E2 ** 2) / 64.0 - 5.0 * (_E2 ** 3) / 256.0))
        phi1 = (
            mu
            + (3.0 * e1 / 2.0 - 27.0 * (e1 ** 3) / 32.0) * math.sin(2.0 * mu)
            + (21.0 * (e1 ** 2) / 16.0 - 55.0 * (e1 ** 4) / 32.0) * math.sin(4.0 * mu)
            + (151.0 * (e1 ** 3) / 96.0) * math.sin(6.0 * mu)
        )
        ep2 = _E2 / (1.0 - _E2)
        c1 = ep2 * (math.cos(phi1) ** 2)
        t1 = math.tan(phi1) ** 2
        n1 = _A / math.sqrt(1.0 - _E2 * (math.sin(phi1) ** 2))
        r1 = _A * (1.0 - _E2) / ((1.0 - _E2 * (math.sin(phi1) ** 2)) ** 1.5)
        d_val = x_adj / (n1 * _K0)

        lat_rad = phi1 - (n1 * math.tan(phi1) / r1) * (
            (d_val ** 2) / 2.0
            - (5.0 + 3.0 * t1 + 10.0 * c1 - 4.0 * (c1 ** 2) - 9.0 * ep2) * (d_val ** 4) / 24.0
            + (61.0 + 90.0 * t1 + 298.0 * c1 + 45.0 * (t1 ** 2) - 252.0 * ep2 - 3.0 * (c1 ** 2))
            * (d_val ** 6)
            / 720.0
        )
        lon0 = math.radians(75.0)
        lon_rad = lon0 + (
            d_val
            - (1.0 + 2.0 * t1 + c1) * (d_val ** 3) / 6.0
            + (5.0 - 2.0 * c1 + 28.0 * t1 - 3.0 * (c1 ** 2) + 8.0 * ep2 + 24.0 * (t1 ** 2)) * (d_val ** 5) / 120.0
        ) / math.cos(phi1)
        return round(math.degrees(lon_rad), 7), round(math.degrees(lat_rad), 7)

    raise ValueError(f"Unsupported CRS '{source_crs}'.")


def wgs84_lon_lat_to_crs(lon: float, lat: float, target_crs: str = "EPSG:32643") -> TransformResult:
    """Project canonical WGS84 (lon, lat) decimal degrees into a target CRS (EPSG:4326, EPSG:32643, or EPSG:3857)."""
    if not (math.isfinite(lon) and math.isfinite(lat)):
        raise ValueError("Non-finite coordinate rejected.")
    if not (-180.0 <= lon <= 180.0 and -90.0 <= lat <= 90.0):
        raise ValueError(f"WGS84 out of range: lon={lon}, lat={lat}.")

    canonical = normalize_crs_identifier(target_crs)
    if canonical in {"EPSG:4326", "CRS84"}:
        return TransformResult(x=round(lon, 7), y=round(lat, 7), target_crs=canonical, unit="degrees", source_crs="EPSG:4326")

    if canonical == "EPSG:3857":
        clamped_lat = max(-85.05112878, min(85.05112878, lat))
        x = lon * _ORIGIN_SHIFT / 180.0
        y = math.log(math.tan((90.0 + clamped_lat) * math.pi / 360.0)) / (math.pi / 180.0)
        y = y * _ORIGIN_SHIFT / 180.0
        return TransformResult(x=round(x, 3), y=round(y, 3), target_crs="EPSG:3857", unit="metres", source_crs="EPSG:4326")

    if canonical == "EPSG:32643":
        lat_rad = math.radians(lat)
        lon_rad = math.radians(lon)
        lon0 = math.radians(75.0)
        ep2 = _E2 / (1.0 - _E2)

        sin_lat = math.sin(lat_rad)
        cos_lat = math.cos(lat_rad)
        tan_lat = math.tan(lat_rad)

        n_val = _A / math.sqrt(1.0 - _E2 * (sin_lat ** 2))
        t_val = tan_lat ** 2
        c_val = ep2 * (cos_lat ** 2)
        a_val = cos_lat * (lon_rad - lon0)

        m_val = _A * (
            (1.0 - _E2 / 4.0 - 3.0 * (_E2 ** 2) / 64.0 - 5.0 * (_E2 ** 3) / 256.0) * lat_rad
            - (3.0 * _E2 / 8.0 + 3.0 * (_E2 ** 2) / 32.0 + 45.0 * (_E2 ** 3) / 1024.0) * math.sin(2.0 * lat_rad)
            + (15.0 * (_E2 ** 2) / 256.0 + 45.0 * (_E2 ** 3) / 1024.0) * math.sin(4.0 * lat_rad)
            - (35.0 * (_E2 ** 3) / 3072.0) * math.sin(6.0 * lat_rad)
        )

        easting = 500000.0 + _K0 * n_val * (
            a_val
            + (1.0 - t_val + c_val) * (a_val ** 3) / 6.0
            + (5.0 - 18.0 * t_val + (t_val ** 2) + 72.0 * c_val - 58.0 * ep2) * (a_val ** 5) / 120.0
        )
        northing = _K0 * (
            m_val
            + n_val
            * tan_lat
            * (
                (a_val ** 2) / 2.0
                + (5.0 - t_val + 9.0 * c_val + 4.0 * (c_val ** 2)) * (a_val ** 4) / 24.0
                + (61.0 - 58.0 * t_val + (t_val ** 2) + 600.0 * c_val - 330.0 * ep2) * (a_val ** 6) / 720.0
            )
        )
        if lat < 0:
            northing += 10000000.0
        return TransformResult(x=round(easting, 3), y=round(northing, 3), target_crs="EPSG:32643", unit="metres", source_crs="EPSG:4326")

    raise ValueError(f"Unsupported target CRS '{target_crs}'.")


def polygon_area_sq_meters_utm43n(ring_lon_lat: list[list[float]]) -> float:
    """Project WGS84 linear ring into EPSG:32643 (metres) before shoelace area calculation — never computes planar degree^2."""
    if len(ring_lon_lat) < 4:
        return 0.0
    utm_pts = [wgs84_lon_lat_to_crs(pt[0], pt[1], "EPSG:32643") for pt in ring_lon_lat]
    area2 = 0.0
    for i in range(len(utm_pts) - 1):
        area2 += utm_pts[i].x * utm_pts[i + 1].y - utm_pts[i + 1].x * utm_pts[i].y
    return round(abs(area2) * 0.5, 2)
