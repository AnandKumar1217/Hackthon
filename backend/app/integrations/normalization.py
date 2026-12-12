from datetime import datetime, timedelta, timezone
import math
from typing import Any

from sqlalchemy import select
from sqlalchemy.orm import Session

from app.models import NormalizedObservation


# ---------------------------------------------------------------------------
# Coordinate Reference System (CRS) Transformations -> WGS84 (EPSG:4326)
# ---------------------------------------------------------------------------
def crs_to_wgs84(x: float, y: float, source_crs: str = "EPSG:4326") -> tuple[float, float]:
    """
    Transform coordinates from documented projected/geographic CRS into WGS84 (latitude, longitude).
    Expects geographic inputs as (lon, lat) or projected inputs as (easting_m, northing_m).
    Returns (latitude, longitude).
    """
    crs = (source_crs or "EPSG:4326").strip().upper()
    if crs in {"EPSG:4326", "WGS84", "CRS84"}:
        lon, lat = x, y
        validate_wgs84(lat, lon)
        return round(lat, 6), round(lon, 6)

    if crs in {"EPSG:3857", "WEB_MERCATOR"}:
        origin_shift = 20037508.342789244
        lon = (x / origin_shift) * 180.0
        lat = (y / origin_shift) * 180.0
        lat = 180.0 / math.pi * (2.0 * math.atan(math.exp(lat * math.pi / 180.0)) - math.pi / 2.0)
        validate_wgs84(lat, lon)
        return round(lat, 6), round(lon, 6)

    if crs in {"EPSG:32643", "UTM_43N"}:
        # WGS84 UTM Zone 43N (central meridian 75 deg E — official UTM zone covering Bengaluru 77.5E)
        k0 = 0.9996
        a = 6378137.0
        e2 = 0.00669437999014
        e1 = (1.0 - math.sqrt(1.0 - e2)) / (1.0 + math.sqrt(1.0 - e2))
        x_adj = x - 500000.0
        y_adj = y
        M = y_adj / k0
        mu = M / (a * (1.0 - e2 / 4.0 - 3.0 * (e2 ** 2) / 64.0 - 5.0 * (e2 ** 3) / 256.0))
        phi1 = (
            mu
            + (3.0 * e1 / 2.0 - 27.0 * (e1 ** 3) / 32.0) * math.sin(2.0 * mu)
            + (21.0 * (e1 ** 2) / 16.0 - 55.0 * (e1 ** 4) / 32.0) * math.sin(4.0 * mu)
            + (151.0 * (e1 ** 3) / 96.0) * math.sin(6.0 * mu)
        )
        ep2 = e2 / (1.0 - e2)
        C1 = ep2 * (math.cos(phi1) ** 2)
        T1 = math.tan(phi1) ** 2
        N1 = a / math.sqrt(1.0 - e2 * (math.sin(phi1) ** 2))
        R1 = a * (1.0 - e2) / ((1.0 - e2 * (math.sin(phi1) ** 2)) ** 1.5)
        D = x_adj / (N1 * k0)

        lat_rad = phi1 - (N1 * math.tan(phi1) / R1) * (
            (D ** 2) / 2.0
            - (5.0 + 3.0 * T1 + 10.0 * C1 - 4.0 * (C1 ** 2) - 9.0 * ep2) * (D ** 4) / 24.0
            + (61.0 + 90.0 * T1 + 298.0 * C1 + 45.0 * (T1 ** 2) - 252.0 * ep2 - 3.0 * (C1 ** 2))
            * (D ** 6)
            / 720.0
        )
        lon0 = math.radians(75.0)
        lon_rad = lon0 + (
            D
            - (1.0 + 2.0 * T1 + C1) * (D ** 3) / 6.0
            + (5.0 - 2.0 * C1 + 28.0 * T1 - 3.0 * (C1 ** 2) + 8.0 * ep2 + 24.0 * (T1 ** 2)) * (D ** 5) / 120.0
        ) / math.cos(phi1)
        lat = math.degrees(lat_rad)
        lon = math.degrees(lon_rad)
        validate_wgs84(lat, lon)
        return round(lat, 6), round(lon, 6)

    raise ValueError(f"Unsupported source CRS '{source_crs}'. Add explicit transformation before ingest.")


def validate_wgs84(lat: float, lon: float) -> None:
    if not (-90.0 <= lat <= 90.0 and -180.0 <= lon <= 180.0):
        raise ValueError(f"Coordinates out of WGS84 range: ({lat}, {lon})")
    if math.isnan(lat) or math.isnan(lon):
        raise ValueError("NaN coordinate value rejected.")


def is_in_bengaluru_bbox(lat: float, lon: float) -> bool:
    return 12.75 <= lat <= 13.20 and 77.35 <= lon <= 77.85


# ---------------------------------------------------------------------------
# Unit Normalization
# ---------------------------------------------------------------------------
def normalize_unit(value: float, from_unit: str, measurement_type: str) -> tuple[float, str]:
    u = (from_unit or "").strip().lower()
    if measurement_type in {"rain", "rainfall", "precipitation", "rain_mm", "precipitation_mm"}:
        if u in {"mm", "mm/hr", "mm/h"}:
            return round(float(value), 3), u
        if u in {"cm"}:
            return round(float(value) * 10.0, 3), "mm"
        if u in {"in", "inch", "inches"}:
            return round(float(value) * 25.4, 3), "mm"
        if u in {"m", "meter", "meters"}:
            return round(float(value) * 1000.0, 3), "mm"
    if measurement_type in {"temperature", "temperature_c"}:
        if u in {"c", "°c", "celsius"}:
            return round(float(value), 2), "°C"
        if u in {"k", "kelvin"}:
            return round(float(value) - 273.15, 2), "°C"
        if u in {"f", "°f", "fahrenheit"}:
            return round((float(value) - 32.0) * 5.0 / 9.0, 2), "°C"
    if measurement_type in {"wind_speed", "wind_speed_kmh"}:
        if u in {"km/h", "kmh"}:
            return round(float(value), 2), "km/h"
        if u in {"m/s", "mps"}:
            return round(float(value) * 3.6, 2), "km/h"
    if measurement_type in {"water_level", "water_level_cm"}:
        if u in {"m", "meter", "meters"}:
            return round(float(value) * 100.0, 2), "cm"
        if u in {"cm"}:
            return round(float(value), 2), "cm"
        if u in {"mm"}:
            return round(float(value) / 10.0, 2), "cm"
    return round(float(value), 3), from_unit or "unit"


def parse_utc_timestamp(ts: str | datetime) -> datetime:
    if isinstance(ts, datetime):
        return ts.astimezone(timezone.utc) if ts.tzinfo else ts.replace(tzinfo=timezone.utc)
    text = str(ts).strip()
    if text.endswith("Z"):
        text = text[:-1] + "+00:00"
    elif "T" in text and "+" not in text and "-" not in text[10:]:
        text = text + "+00:00"
    dt = datetime.fromisoformat(text)
    return dt.astimezone(timezone.utc) if dt.tzinfo else dt.replace(tzinfo=timezone.utc)


def compute_quality_status(
    observation_time: datetime,
    stale_after_minutes: int,
    quality_override: str | None = None,
) -> tuple[str, str]:
    now = datetime.now(timezone.utc)
    age_min = (now - observation_time).total_seconds() / 60.0
    if quality_override in {"SIMULATED", "DEGRADED"}:
        return quality_override, f"Age {int(max(0, age_min))}m ({quality_override})"
    if age_min > stale_after_minutes and observation_time < now:
        return "STALE", f"Stale ({int(age_min)}m old; threshold {stale_after_minutes}m)"
    if observation_time > now:
        lead_hrs = max(0, int((observation_time - now).total_seconds() / 3600.0))
        return "VALID", f"Forecast +{lead_hrs}h"
    return "VALID", f"Fresh ({int(max(0, age_min))}m ago)"


def upsert_normalized_observations(
    db: Session,
    items: list[dict[str, Any]],
    stale_after_minutes: int = 120,
) -> tuple[int, int]:
    """Validate, normalize, deduplicate, and insert observations while preserving raw traceability."""
    inserted = 0
    skipped = 0
    now = datetime.now(timezone.utc)
    for raw in items:
        required = ["source_id", "source_observation_id", "measurement_type", "value", "unit", "latitude", "longitude", "observation_time"]
        if any(k not in raw or raw[k] is None for k in required):
            skipped += 1
            continue
        source_crs = raw.get("source_crs", "EPSG:4326")
        lat, lon = crs_to_wgs84(float(raw["longitude"]), float(raw["latitude"]), source_crs) if source_crs == "EPSG:4326" else crs_to_wgs84(float(raw["x"]), float(raw["y"]), source_crs)
        val, unit = normalize_unit(float(raw["value"]), str(raw["unit"]), str(raw["measurement_type"]))
        obs_time = parse_utc_timestamp(raw["observation_time"])
        quality_status, _ = compute_quality_status(
            obs_time,
            stale_after_minutes=stale_after_minutes,
            quality_override=raw.get("quality_status"),
        )

        exists = db.scalar(
            select(NormalizedObservation.id).where(
                NormalizedObservation.source_id == raw["source_id"],
                NormalizedObservation.source_observation_id == str(raw["source_observation_id"]),
                NormalizedObservation.measurement_type == str(raw["measurement_type"]),
                NormalizedObservation.observation_time == obs_time,
            )
        )
        if exists:
            skipped += 1
            continue

        row = NormalizedObservation(
            source_id=str(raw["source_id"]),
            source_observation_id=str(raw["source_observation_id"]),
            observation_kind=str(raw.get("observation_kind", "actual_observation")),
            measurement_type=str(raw["measurement_type"]),
            value=val,
            unit=unit,
            latitude=lat,
            longitude=lon,
            location_name=str(raw.get("location_name", "Bengaluru")),
            ward_id=raw.get("ward_id"),
            observation_time=obs_time,
            ingestion_time=now,
            expires_at=obs_time + timedelta(minutes=stale_after_minutes),
            quality_status=quality_status,
            provenance_json=raw.get("provenance_json", {}),
            raw_source_ref=str(raw.get("raw_source_ref", "")),
            raw_payload_json=raw.get("raw_payload_json", {}),
            sensor_metadata_json=raw.get("sensor_metadata_json", {}),
        )
        db.add(row)
        inserted += 1
    db.flush()
    return inserted, skipped
