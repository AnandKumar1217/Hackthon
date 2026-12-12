"""Bridge normalizing OGC SensorThings v1.1 Observation push payloads into FLOODGUARD schema."""
from datetime import datetime, timezone
from typing import Any

from app.integrations.normalization import parse_utc_timestamp, validate_wgs84
from app.integrations.provenance import build_source_provenance


def normalize_sensorthings_push(payload: dict[str, Any]) -> dict[str, Any]:
    """Validate an OGC SensorThings Observation + FeatureOfInterest payload and map to NormalizedObservation."""
    if "phenomenonTime" not in payload or "result" not in payload:
        raise ValueError("SensorThings Observation requires 'phenomenonTime' and numeric 'result'.")
    foi = payload.get("FeatureOfInterest") or {}
    feat = foi.get("feature") or {}
    coords = feat.get("coordinates")
    if feat.get("type") != "Point" or not isinstance(coords, list) or len(coords) < 2:
        raise ValueError("SensorThings FeatureOfInterest.feature must be a GeoJSON Point with [longitude, latitude].")

    lon = float(coords[0])
    lat = float(coords[1])
    validate_wgs84(lat, lon)

    ds = payload.get("Datastream") or {}
    obs_prop = ds.get("ObservedProperty") or {}
    uom = ds.get("unitOfMeasurement") or payload.get("unitOfMeasurement") or {}
    measurement_type = str(obs_prop.get("name") or ds.get("name") or "water_level_cm")
    unit = str(uom.get("symbol") or uom.get("name") or "cm")
    sensor_id = str(ds.get("@iot.id") or payload.get("sensor_id") or foi.get("name") or "st-sensor-unknown")
    obs_time = parse_utc_timestamp(str(payload["phenomenonTime"]))
    age_min = (datetime.now(timezone.utc) - obs_time).total_seconds() / 60.0
    quality = "STALE" if age_min > 30.0 else "VALID"

    return {
        "source_id": "authorized_iot_sensors",
        "source_observation_id": sensor_id,
        "observation_kind": "sensor_reading",
        "measurement_type": measurement_type,
        "value": float(payload["result"]),
        "unit": unit,
        "latitude": lat,
        "longitude": lon,
        "location_name": str(foi.get("name") or sensor_id),
        "observation_time": obs_time,
        "quality_status": quality,
        "provenance_json": build_source_provenance(
            source_id="authorized_iot_sensors",
            provider="OGC SensorThings Push Adapter",
            licence="Protected Municipal Sensor Feed",
            url="/api/v1/interoperability/sensorthings/Observations",
            observation_kind="sensor_reading",
            crs="EPSG:4326",
        ),
        "raw_source_ref": f"sensorthings://{sensor_id}",
        "raw_payload_json": payload,
        "sensor_metadata_json": {
            "standard": "OGC SensorThings API v1.1",
            "datastream_id": sensor_id,
            "quality_note": payload.get("resultQuality"),
        },
    }
