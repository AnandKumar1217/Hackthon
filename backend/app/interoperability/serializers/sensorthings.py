"""
OGC SensorThings API v1.1 Serializer & Observation Normalizer.
Maps FLOODGUARD NormalizedObservation rows onto standard Things, Datastreams,
ObservedProperties, Sensors, and Observations entities.
"""
from datetime import datetime, timezone
from typing import Any

from sqlalchemy import desc, select
from sqlalchemy.orm import Session

from app.interoperability.integrations_bridge import normalize_sensorthings_push
from app.models import NormalizedObservation


def list_sensorthings_things(db: Session, *, limit: int = 25) -> dict[str, Any]:
    rows = db.scalars(
        select(NormalizedObservation)
        .where(NormalizedObservation.observation_kind.in_(["sensor_reading", "actual_observation"]))
        .order_by(desc(NormalizedObservation.observation_time))
        .limit(limit * 4)
    ).all()

    seen: dict[str, dict[str, Any]] = {}
    for r in rows:
        key = f"{r.source_id}:{r.source_observation_id}"
        if key in seen:
            continue
        meta = r.sensor_metadata_json or {}
        seen[key] = {
            "@iot.id": key,
            "name": r.location_name,
            "description": f"Source adapter '{r.source_id}' monitoring point ({r.observation_kind})",
            "properties": {
                "source_id": r.source_id,
                "quality_status": r.quality_status,
                "battery_pct": meta.get("battery_pct"),
                "connectivity": meta.get("connectivity", "N/A"),
                "calibration_date": meta.get("calibration_date"),
                "epistemic_label": "LIVE_AUTHORIZED" if r.source_id == "authorized_iot_sensors" else "GRIDDED_NWP_ANALYSIS",
            },
            "Locations": [
                {
                    "encodingType": "application/geo+json",
                    "location": {"type": "Point", "coordinates": [r.longitude, r.latitude]},
                }
            ],
        }
        if len(seen) >= limit:
            break

    things = list(seen.values())
    return {
        "standard": "OGC SensorThings API v1.1",
        "@iot.count": len(things),
        "disclosure": (
            "SensorThings schema compatibility active. Physical municipal SWD/rain-gauge nodes remain NOT_CONNECTED unless configured."
        ),
        "value": things,
    }


def list_sensorthings_observations(
    db: Session,
    *,
    source_id: str | None = None,
    limit: int = 50,
    offset: int = 0,
) -> dict[str, Any]:
    stmt = select(NormalizedObservation).where(
        NormalizedObservation.observation_kind.in_(["sensor_reading", "actual_observation"])
    )
    if source_id:
        stmt = stmt.where(NormalizedObservation.source_id == source_id)
    rows = db.scalars(stmt.order_by(desc(NormalizedObservation.observation_time)).offset(offset).limit(limit)).all()

    now = datetime.now(timezone.utc)
    obs_list: list[dict[str, Any]] = []
    for o in rows:
        obs_t = o.observation_time if o.observation_time.tzinfo else o.observation_time.replace(tzinfo=timezone.utc)
        ing_t = o.ingestion_time if o.ingestion_time.tzinfo else o.ingestion_time.replace(tzinfo=timezone.utc)
        age_min = round((now - obs_t).total_seconds() / 60.0, 1)
        obs_list.append(
            {
                "@iot.id": str(o.id),
                "phenomenonTime": obs_t.isoformat(),
                "resultTime": ing_t.isoformat(),
                "result": o.value,
                "resultQuality": {
                    "status": o.quality_status,
                    "age_minutes": age_min,
                    "unitOfMeasurement": {"name": o.measurement_type, "symbol": o.unit},
                },
                "Datastream": {
                    "@iot.id": f"{o.source_id}:{o.source_observation_id}:{o.measurement_type}",
                    "ObservedProperty": {"name": o.measurement_type},
                },
                "FeatureOfInterest": {
                    "name": o.location_name,
                    "encodingType": "application/geo+json",
                    "feature": {"type": "Point", "coordinates": [o.longitude, o.latitude]},
                },
            }
        )

    return {
        "standard": "OGC SensorThings API v1.1",
        "@iot.count": len(obs_list),
        "value": obs_list,
    }


__all__ = ["list_sensorthings_things", "list_sensorthings_observations", "normalize_sensorthings_push"]
