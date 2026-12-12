from datetime import datetime, timezone
import hmac
import time
import uuid

from fastapi import APIRouter, Depends, Header, HTTPException, Query, status
import httpx
from pydantic import BaseModel
from sqlalchemy import desc, select
from sqlalchemy.orm import Session

from app.core.config import get_settings
from app.core.database import get_db, has_postgis
from app.core.dependencies import get_optional_user, require_roles
from app.integrations.health import resilience_guard
from app.integrations.normalization import upsert_normalized_observations
from app.integrations.scheduler import sync_data_source
from app.integrations.sensors.sensor_adapter import SensorFrameworkAdapter
from app.intelligence.geospatial.terrain_analysis import analyze_corridor_terrain
from app.models import (
    AuditLog,
    DataSource,
    GeospatialDataset,
    GeospatialFeature,
    HistoricalHotspot,
    Incident,
    NormalizedObservation,
    RoadImpactAssessment,
    SimulationResult,
    SyncJob,
    User,
    UserRole,
    Ward,
)
from app.services.incident_service import haversine_meters
from app.services.spatial_service import (
    get_ward_aggregation_summary,
    point_in_ward_lookup,
    query_features_within_bounds,
    query_nearby_geospatial_features,
)
from app.simulation.road_impact import compute_live_road_accessibility

router = APIRouter(tags=["Phase 4 External Integrations & Spatial GIS"])


def _serialize_data_source(d: DataSource, *, is_authority: bool = False) -> dict:
    return {
        "id": str(d.id),
        "code": d.code,
        "name": d.name,
        "provider": d.provider,
        "category": d.category,
        "source_url": d.source_url,
        "api_endpoint": d.api_endpoint if is_authority else None,
        "licence": d.licence,
        "access_method": d.access_method,
        "coverage_area": d.coverage_area,
        "update_frequency": d.update_frequency,
        "connection_state": d.connection_state,
        "last_sync_label": d.last_sync_label,
        "last_successful_sync_at": d.last_successful_sync_at.isoformat() if d.last_successful_sync_at else None,
        "last_attempted_sync_at": d.last_attempted_sync_at.isoformat() if d.last_attempted_sync_at else None,
        "data_freshness": d.data_freshness,
        "coverage_note": d.coverage_note,
        "honesty_disclosure": d.honesty_disclosure,
        "error_details": d.error_details if is_authority else ("Source currently degraded." if d.error_details else None),
        "is_enabled": d.is_enabled,
        "provenance_meta": d.provenance_meta,
    }


def _serialize_observation(o: NormalizedObservation) -> dict:
    now = datetime.now(timezone.utc)
    obs_time = o.observation_time if o.observation_time.tzinfo else o.observation_time.replace(tzinfo=timezone.utc)
    is_stale = bool(o.expires_at and now > (o.expires_at if o.expires_at.tzinfo else o.expires_at.replace(tzinfo=timezone.utc)))
    if o.observation_kind == "forecast" and obs_time > now:
        is_stale = False
    return {
        "id": str(o.id),
        "source_id": o.source_id,
        "source_observation_id": o.source_observation_id,
        "observation_kind": o.observation_kind,
        "measurement_type": o.measurement_type,
        "value": o.value,
        "unit": o.unit,
        "latitude": o.latitude,
        "longitude": o.longitude,
        "location_name": o.location_name,
        "observation_time": obs_time.isoformat(),
        "ingestion_time": o.ingestion_time.isoformat(),
        "quality_status": "STALE" if is_stale and o.quality_status == "VALID" else o.quality_status,
        "is_stale": is_stale,
        "provenance": o.provenance_json,
        "raw_source_ref": o.raw_source_ref,
        "sensor_metadata": o.sensor_metadata_json,
    }


# ---------------------------------------------------------------------------
# Data Source Registry & Health / Sync Controls
# ---------------------------------------------------------------------------
@router.get("/data-sources")
def list_registered_data_sources(
    user: User | None = Depends(get_optional_user),
    db: Session = Depends(get_db),
):
    is_authority = bool(user and user.role in {UserRole.RESPONDER, UserRole.OPERATOR, UserRole.ADMIN})
    rows = db.scalars(select(DataSource).order_by(DataSource.name)).all()
    return [_serialize_data_source(d, is_authority=is_authority) for d in rows]


@router.get("/data-sources/{source_id}")
def get_data_source_detail(
    source_id: str,
    user: User | None = Depends(get_optional_user),
    db: Session = Depends(get_db),
):
    is_authority = bool(user and user.role in {UserRole.RESPONDER, UserRole.OPERATOR, UserRole.ADMIN})
    row = db.scalar(select(DataSource).where(DataSource.code == source_id))
    if not row:
        try:
            uid = uuid.UUID(source_id)
            row = db.get(DataSource, uid)
        except ValueError:
            row = None
    if not row:
        raise HTTPException(status_code=404, detail="Data source not found.")
    jobs = db.scalars(
        select(SyncJob).where(SyncJob.source_code == row.code).order_by(desc(SyncJob.started_at)).limit(10)
    ).all()
    return {
        **_serialize_data_source(row, is_authority=is_authority),
        "recent_sync_jobs": [
            {
                "id": str(j.id),
                "trigger_mode": j.trigger_mode,
                "triggered_by_name": j.triggered_by_name if is_authority else None,
                "status": j.status,
                "records_fetched": j.records_fetched,
                "records_inserted": j.records_inserted,
                "duplicates_skipped": j.duplicates_skipped,
                "latency_ms": j.latency_ms,
                "error_message": j.error_message if is_authority else ("Sync job failed." if j.error_message else None),
                "started_at": j.started_at.isoformat(),
            }
            for j in jobs
        ],
    }


@router.get("/data-sources/{source_id}/health")
def get_data_source_health(
    source_id: str,
    user: User | None = Depends(get_optional_user),
    db: Session = Depends(get_db),
):
    is_authority = bool(user and user.role in {UserRole.RESPONDER, UserRole.OPERATOR, UserRole.ADMIN})
    row = db.scalar(select(DataSource).where(DataSource.code == source_id))
    if not row:
        raise HTTPException(status_code=404, detail="Data source not found.")
    return {
        "source_code": row.code,
        "connection_state": row.connection_state,
        "is_enabled": row.is_enabled,
        "data_freshness": row.data_freshness,
        "error_details": row.error_details if is_authority else ("Source currently degraded." if row.error_details else None),
        "circuit_breaker": resilience_guard.state_snapshot(row.code),
    }


@router.post("/data-sources/{source_id}/sync")
def manual_sync_data_source(
    source_id: str,
    admin_or_op: User = Depends(require_roles(UserRole.ADMIN, UserRole.OPERATOR)),
    db: Session = Depends(get_db),
):
    row = db.scalar(select(DataSource).where(DataSource.code == source_id))
    if not row:
        raise HTTPException(status_code=404, detail="Data source not found.")
    result = sync_data_source(
        db,
        row.code,
        trigger_mode="manual",
        triggered_by_name=admin_or_op.full_name,
    )
    db.add(
        AuditLog(
            actor_user_id=admin_or_op.id,
            actor_name=admin_or_op.full_name,
            actor_role=admin_or_op.role.value,
            action="DATA_SOURCE_MANUAL_SYNC",
            target_id=row.code,
            details=f"Manual sync -> {result.get('connection_state')} ({result.get('records_inserted', 0)} inserted)",
            metadata_json=result,
        )
    )
    db.commit()
    return result


class ToggleSourceRequest(BaseModel):
    is_enabled: bool


@router.patch("/data-sources/{source_id}/toggle")
def toggle_data_source(
    source_id: str,
    payload: ToggleSourceRequest,
    admin: User = Depends(require_roles(UserRole.ADMIN)),
    db: Session = Depends(get_db),
):
    row = db.scalar(select(DataSource).where(DataSource.code == source_id))
    if not row:
        raise HTTPException(status_code=404, detail="Data source not found.")
    row.is_enabled = payload.is_enabled
    db.add(
        AuditLog(
            actor_user_id=admin.id,
            actor_name=admin.full_name,
            actor_role=admin.role.value,
            action="DATA_SOURCE_TOGGLED",
            target_id=row.code,
            details=f"Set is_enabled={payload.is_enabled}",
        )
    )
    db.commit()
    return _serialize_data_source(row)


# ---------------------------------------------------------------------------
# Weather & Rainfall (Strictly Separated Observed vs Forecast)
# ---------------------------------------------------------------------------
@router.get("/weather/current")
def get_current_weather(db: Session = Depends(get_db)):
    rows = db.scalars(
        select(NormalizedObservation)
        .where(
            NormalizedObservation.observation_kind == "actual_observation",
            NormalizedObservation.measurement_type.in_(
                ["rain_mm", "precipitation_mm", "temperature_c", "humidity_pct", "wind_speed_kmh"]
            ),
        )
        .order_by(desc(NormalizedObservation.observation_time))
        .limit(40)
    ).all()
    sources = db.scalars(select(DataSource).where(DataSource.category.in_(["Weather", "Hydrology & Rainfall"]))).all()
    return {
        "observation_kind": "actual_observation",
        "status": "AVAILABLE" if rows else "UNAVAILABLE",
        "disclosure": (
            "Gridded Open-Meteo NWP weather analysis (CC BY 4.0) — NOT street-level flood gauge telemetry."
            if rows
            else "No authorized current weather observations synced yet."
        ),
        "provider_statuses": [{"code": s.code, "state": s.connection_state, "freshness": s.data_freshness} for s in sources],
        "observations": [_serialize_observation(o) for o in rows],
    }


_LOCAL_WEATHER_CACHE: dict[tuple[float, float], tuple[float, dict]] = {}
_LOCAL_WEATHER_TTL_SEC = 300.0


def _describe_wmo_code(code: int | None, is_day: int | None) -> tuple[str, str]:
    if code is None:
        return ("Weather snapshot", "cloudy")
    if code == 0:
        return ("Clear sky", "clear" if is_day != 0 else "clear_night")
    if code in (1, 2):
        return ("Partly cloudy", "partly_cloudy")
    if code == 3:
        return ("Overcast", "cloudy")
    if code in (45, 48):
        return ("Foggy conditions", "fog")
    if code in (51, 53, 55, 56, 57):
        return ("Light drizzle", "rain")
    if code in (61, 63, 65, 66, 67, 80, 81, 82):
        return ("Rain / Showers" if code in (61, 80) else "Heavy rain", "rain")
    if code in (95, 96, 99):
        return ("Thunderstorm", "storm")
    return ("Cloudy", "cloudy")


def _describe_owm_id(owm_id: int | None, icon_code: str | None, description: str | None) -> tuple[str, str]:
    label = (description or "Current weather").strip().capitalize()
    is_night = bool(icon_code and icon_code.endswith("n"))
    if owm_id is None:
        return (label, "cloudy")
    if 200 <= owm_id < 300:
        return (label, "storm")
    if 300 <= owm_id < 600:
        return (label, "rain")
    if 700 <= owm_id < 800:
        return (label, "fog")
    if owm_id == 800:
        return (label, "clear_night" if is_night else "clear")
    if owm_id in (801, 802):
        return (label, "partly_cloudy")
    return (label, "cloudy")


@router.get("/weather/local")
def get_local_weather_for_coords(
    lat: float = Query(ge=-90.0, le=90.0),
    lng: float = Query(ge=-180.0, le=180.0),
    db: Session = Depends(get_db),
):
    """Fetch live OpenWeatherMap (when key configured) or Open-Meteo current weather for coordinates."""
    settings = get_settings()
    owm_key = (settings.OPENWEATHER_API_KEY or "").strip()
    cache_key = (round(lat, 2), round(lng, 2))
    cached = _LOCAL_WEATHER_CACHE.get(cache_key)
    if cached and (time.monotonic() - cached[0]) < _LOCAL_WEATHER_TTL_SEC:
        if not owm_key or cached[1].get("provider") == "openweathermap":
            return cached[1]

    if owm_key:
        owm_base = settings.OPENWEATHER_BASE_URL.rstrip("/")
        try:
            with httpx.Client(timeout=6.0) as client:
                cur_resp = client.get(
                    f"{owm_base}/weather",
                    params={"lat": round(lat, 4), "lon": round(lng, 4), "units": "metric", "appid": owm_key},
                )
                cur_resp.raise_for_status()
                owm = cur_resp.json()

                next_prob: int | None = None
                next_rain: float | None = None
                try:
                    fc_resp = client.get(
                        f"{owm_base}/forecast",
                        params={"lat": round(lat, 4), "lon": round(lng, 4), "units": "metric", "cnt": 1, "appid": owm_key},
                    )
                    if fc_resp.status_code == 200:
                        fc_items = fc_resp.json().get("list") or []
                        if fc_items:
                            pop_val = fc_items[0].get("pop")
                            if isinstance(pop_val, (int, float)):
                                next_prob = int(round(float(pop_val) * 100))
                            fc_rain = (fc_items[0].get("rain") or {}).get("3h")
                            if isinstance(fc_rain, (int, float)):
                                next_rain = round(float(fc_rain), 2)
                except Exception:
                    pass

            w_entry = (owm.get("weather") or [{}])[0]
            cond_label, cond_kind = _describe_owm_id(
                w_entry.get("id"), w_entry.get("icon"), w_entry.get("description")
            )
            main_block = owm.get("main") or {}
            wind_block = owm.get("wind") or {}
            rain_block = owm.get("rain") or {}
            rain_1h = rain_block.get("1h", 0.0)
            wind_kmh = (
                round(float(wind_block["speed"]) * 3.6, 1)
                if isinstance(wind_block.get("speed"), (int, float))
                else None
            )
            result = {
                "status": "AVAILABLE",
                "provider": "openweathermap",
                "location_name": owm.get("name") or None,
                "latitude": lat,
                "longitude": lng,
                "timezone": "Asia/Kolkata",
                "observed_at": datetime.fromtimestamp(
                    int(owm.get("dt", time.time())), tz=timezone.utc
                ).isoformat(),
                "temperature_c": main_block.get("temp"),
                "apparent_temperature_c": main_block.get("feels_like"),
                "rain_mm": round(float(rain_1h), 2) if isinstance(rain_1h, (int, float)) else 0.0,
                "precipitation_mm": round(float(rain_1h), 2) if isinstance(rain_1h, (int, float)) else 0.0,
                "humidity_pct": main_block.get("humidity"),
                "wind_speed_kmh": wind_kmh,
                "weather_code": w_entry.get("id"),
                "condition_label": cond_label,
                "condition_kind": cond_kind,
                "is_day": 0 if str(w_entry.get("icon", "")).endswith("n") else 1,
                "next_hour_precip_prob_pct": next_prob,
                "next_hour_rain_mm": next_rain,
                "source_label": "OpenWeatherMap Live Weather",
                "disclosure": "Live weather observation from OpenWeatherMap for your selected coordinates.",
            }
            _LOCAL_WEATHER_CACHE[cache_key] = (time.monotonic(), result)
            return result
        except Exception:
            # Fall back cleanly to Open-Meteo below
            pass

    base_url = settings.OPEN_METEO_BASE_URL.rstrip("/")
    try:
        with httpx.Client(timeout=6.0) as client:
            resp = client.get(
                f"{base_url}/forecast",
                params={
                    "latitude": round(lat, 4),
                    "longitude": round(lng, 4),
                    "current": "temperature_2m,relative_humidity_2m,apparent_temperature,precipitation,rain,weather_code,wind_speed_10m,is_day",
                    "hourly": "precipitation_probability,precipitation",
                    "forecast_hours": 2,
                    "timezone": "auto",
                },
            )
            resp.raise_for_status()
            payload = resp.json()

        cur = payload.get("current") or {}
        hourly = payload.get("hourly") or {}
        probs = hourly.get("precipitation_probability") or []
        next_hr_rains = hourly.get("precipitation") or []
        w_code = cur.get("weather_code")
        is_day = cur.get("is_day")
        cond_label, cond_kind = _describe_wmo_code(w_code, is_day)
        result = {
            "status": "AVAILABLE",
            "provider": "open_meteo",
            "latitude": lat,
            "longitude": lng,
            "timezone": payload.get("timezone") or "Asia/Kolkata",
            "observed_at": cur.get("time") or datetime.now(timezone.utc).isoformat(),
            "temperature_c": cur.get("temperature_2m"),
            "apparent_temperature_c": cur.get("apparent_temperature"),
            "rain_mm": cur.get("rain"),
            "precipitation_mm": cur.get("precipitation"),
            "humidity_pct": cur.get("relative_humidity_2m"),
            "wind_speed_kmh": cur.get("wind_speed_10m"),
            "weather_code": w_code,
            "condition_label": cond_label,
            "condition_kind": cond_kind,
            "is_day": is_day if is_day is not None else 1,
            "next_hour_precip_prob_pct": probs[0] if probs else None,
            "next_hour_rain_mm": next_hr_rains[0] if next_hr_rains else None,
            "source_label": "Open-Meteo Live Weather",
            "disclosure": "Live gridded weather from Open-Meteo (CC BY 4.0) for your selected coordinates.",
        }
        _LOCAL_WEATHER_CACHE[cache_key] = (time.monotonic(), result)
        return result
    except Exception:
        # Honest fallback to stored Open-Meteo Bengaluru observation rows if outbound HTTP is unavailable
        rows = db.scalars(
            select(NormalizedObservation)
            .where(NormalizedObservation.observation_kind == "actual_observation")
            .order_by(desc(NormalizedObservation.observation_time))
            .limit(20)
        ).all()
        by_type = {r.measurement_type: r for r in rows}
        rain_row = by_type.get("rain_mm") or by_type.get("precipitation_mm")
        temp_row = by_type.get("temperature_c")
        hum_row = by_type.get("humidity_pct")
        wind_row = by_type.get("wind_speed_kmh")
        has_any = any([rain_row, temp_row, hum_row, wind_row])
        return {
            "status": "FALLBACK_OBSERVATION" if has_any else "UNAVAILABLE",
            "latitude": lat,
            "longitude": lng,
            "timezone": "Asia/Kolkata",
            "observed_at": (temp_row or rain_row).observation_time.isoformat() if (temp_row or rain_row) else datetime.now(timezone.utc).isoformat(),
            "temperature_c": temp_row.value if temp_row else None,
            "apparent_temperature_c": None,
            "rain_mm": rain_row.value if rain_row else None,
            "precipitation_mm": rain_row.value if rain_row else None,
            "humidity_pct": hum_row.value if hum_row else None,
            "wind_speed_kmh": wind_row.value if wind_row else None,
            "weather_code": None,
            "condition_label": "Cached Bengaluru reading" if has_any else "Weather unavailable",
            "condition_kind": "rain" if (rain_row and rain_row.value > 0) else "cloudy",
            "is_day": 1,
            "next_hour_precip_prob_pct": None,
            "next_hour_rain_mm": None,
            "source_label": "Cached Bengaluru NWP" if has_any else "Weather Offline",
            "disclosure": (
                "Live Open-Meteo lookup failed; showing latest stored Bengaluru observation."
                if has_any
                else "Weather service is offline or unreachable right now."
            ),
        }


@router.get("/weather/forecast")
def get_weather_forecast(db: Session = Depends(get_db)):
    rows = db.scalars(
        select(NormalizedObservation)
        .where(
            NormalizedObservation.observation_kind == "forecast",
            NormalizedObservation.measurement_type.in_(["rain_mm", "precipitation_mm", "temperature_c"]),
        )
        .order_by(NormalizedObservation.observation_time.asc())
        .limit(40)
    ).all()
    return {
        "observation_kind": "forecast",
        "status": "AVAILABLE" if rows else "UNAVAILABLE",
        "disclosure": "Forecast predictions ONLY — never represent as observed current rainfall or confirmed flooding.",
        "forecasts": [_serialize_observation(o) for o in rows],
    }


# ---------------------------------------------------------------------------
# Normalized Observations & Sensor Framework
# ---------------------------------------------------------------------------
@router.get("/observations")
def list_observations(
    source_id: str | None = None,
    observation_kind: str | None = None,
    measurement_type: str | None = None,
    limit: int = Query(default=50, ge=1, le=200),
    offset: int = Query(default=0, ge=0),
    db: Session = Depends(get_db),
):
    stmt = select(NormalizedObservation)
    if source_id:
        stmt = stmt.where(NormalizedObservation.source_id == source_id)
    if observation_kind:
        stmt = stmt.where(NormalizedObservation.observation_kind == observation_kind)
    if measurement_type:
        stmt = stmt.where(NormalizedObservation.measurement_type == measurement_type)
    rows = db.scalars(stmt.order_by(desc(NormalizedObservation.observation_time)).offset(offset).limit(limit)).all()
    return {
        "count": len(rows),
        "limit": limit,
        "offset": offset,
        "items": [_serialize_observation(r) for r in rows],
    }


@router.get("/observations/nearby")
def nearby_observations(
    lat: float = Query(ge=-90, le=90),
    lng: float = Query(ge=-180, le=180),
    radius_m: float = Query(default=5000, ge=100, le=50000),
    db: Session = Depends(get_db),
):
    rows = db.scalars(
        select(NormalizedObservation).order_by(desc(NormalizedObservation.observation_time)).limit(250)
    ).all()
    matched = []
    for o in rows:
        dist = haversine_meters(lat, lng, o.latitude, o.longitude)
        if dist <= radius_m:
            matched.append({**_serialize_observation(o), "distance_meters": round(dist, 1)})
    matched.sort(key=lambda x: x["distance_meters"])
    return {"latitude": lat, "longitude": lng, "radius_m": radius_m, "items": matched[:50]}


class SensorIngestPayload(BaseModel):
    sensor_id: str
    latitude: float
    longitude: float
    measurement_type: str
    reading: float
    unit: str
    observed_at: str
    location_name: str | None = None
    provider: str | None = None
    battery_pct: float | None = None
    connectivity: str | None = None
    calibration_date: str | None = None
    calibration_offset: float | None = 0.0


@router.post("/observations/sensors/ingest", status_code=status.HTTP_201_CREATED)
def ingest_authorized_sensor_reading(
    payload: SensorIngestPayload,
    x_sensor_token: str | None = Header(default=None),
    actor: User = Depends(require_roles(UserRole.OPERATOR, UserRole.ADMIN)),
    db: Session = Depends(get_db),
):
    expected_token = get_settings().SENSOR_INGEST_TOKEN.strip()
    if expected_token:
        if not x_sensor_token or not hmac.compare_digest(x_sensor_token.strip(), expected_token):
            raise HTTPException(status_code=status.HTTP_401_UNAUTHORIZED, detail="Invalid sensor gateway token.")

    adapter = SensorFrameworkAdapter()
    try:
        normalized = adapter.validate_and_normalize_push(payload.model_dump())
    except ValueError as exc:
        raise HTTPException(status_code=status.HTTP_422_UNPROCESSABLE_ENTITY, detail=str(exc))
    ins, skip = upsert_normalized_observations(db, [normalized], stale_after_minutes=adapter.metadata.stale_after_minutes)
    db.commit()
    return {
        "inserted": ins,
        "duplicates_skipped": skip,
        "quality_status": normalized["quality_status"],
        "recorded_by": actor.full_name,
    }


# ---------------------------------------------------------------------------
# Geospatial Endpoints & Authoritative Map Layers
# ---------------------------------------------------------------------------
@router.get("/geospatial/wards")
def geospatial_wards(
    lat: float | None = Query(default=None, ge=-90, le=90),
    lng: float | None = Query(default=None, ge=-180, le=180),
    db: Session = Depends(get_db),
):
    summary = get_ward_aggregation_summary(db)
    if lat is not None and lng is not None:
        summary["point_lookup"] = point_in_ward_lookup(db, lat, lng)
    return summary


@router.get("/geospatial/roads")
def geospatial_roads(
    min_lat: float | None = Query(default=None, ge=-90.0, le=90.0),
    max_lat: float | None = Query(default=None, ge=-90.0, le=90.0),
    min_lng: float | None = Query(default=None, ge=-180.0, le=180.0),
    max_lng: float | None = Query(default=None, ge=-180.0, le=180.0),
    limit: int = Query(default=100, ge=1, le=300),
    db: Session = Depends(get_db),
):
    ds = db.scalar(select(GeospatialDataset).where(GeospatialDataset.dataset_key == "osm_bbmp_roads_drains"))
    feats = query_features_within_bounds(
        db,
        feature_type="road_segment",
        min_lat=min_lat,
        max_lat=max_lat,
        min_lng=min_lng,
        max_lng=max_lng,
        limit=limit,
    )
    return {
        "status": "AVAILABLE" if feats else "UNAVAILABLE",
        "dataset_provenance": {
            "dataset_key": ds.dataset_key if ds else "osm_bbmp_roads_drains",
            "provider": ds.original_provider if ds else "OpenStreetMap / BBMP",
            "licence": ds.licence if ds else "ODbL v1.0",
            "crs": "EPSG:4326",
            "missing_data_note": ds.missing_data_note if ds else "Road/drain extract not loaded.",
        },
        "disclosure": (
            f"Showing {len(feats)} normalized OSM road segments (ODbL v1.0)."
            if feats
            else "Road and stormwater drain network dataset is not connected or Overpass mirror was degraded."
        ),
        "features": [
            {
                "id": str(f.id),
                "source_feature_id": f.source_feature_id,
                "name": f.name,
                "latitude": f.latitude,
                "longitude": f.longitude,
                "geometry": f.geometry_json,
                "properties": f.properties_json,
            }
            for f in feats
        ],
    }


@router.get("/geospatial/facilities")
def geospatial_facilities(
    lat: float | None = Query(default=None, ge=-90, le=90),
    lng: float | None = Query(default=None, ge=-180, le=180),
    radius_m: float = Query(default=2500, ge=100, le=20000),
    db: Session = Depends(get_db),
):
    if lat is not None and lng is not None:
        nearby = query_nearby_geospatial_features(
            db,
            lat,
            lng,
            radius_m=radius_m,
            feature_types=["hospital", "school", "fire_station", "critical_facility"],
        )
        return {
            "status": "AVAILABLE" if nearby["count"] > 0 else "UNAVAILABLE",
            **nearby,
            "disclosure": (
                "Public OSM emergency nodes (© OpenStreetMap contributors, ODbL v1.0)."
                if nearby["count"] > 0
                else "Licensed Karnataka facility registry / OSM nodes unavailable in this radius."
            ),
        }

    feats = query_features_within_bounds(db, feature_type="hospital", limit=50) + query_features_within_bounds(
        db, feature_type="critical_facility", limit=50
    )
    return {
        "status": "AVAILABLE" if feats else "UNAVAILABLE",
        "count": len(feats),
        "features": [
            {
                "id": str(f.id),
                "feature_type": f.feature_type,
                "name": f.name,
                "latitude": f.latitude,
                "longitude": f.longitude,
                "properties": f.properties_json,
            }
            for f in feats
        ],
    }


@router.get("/geospatial/hotspots")
def geospatial_hotspots(db: Session = Depends(get_db)):
    rows = db.scalars(select(HistoricalHotspot)).all()
    return {
        "provenance": {
            "dataset_key": "fg_historical_hotspots_demo",
            "classification": "SYNTHETIC_DEMO_PLANNING_REFERENCE",
            "disclosure": "No official KSRSAC/BBMP multi-year flood register is connected; displaying labelled demonstration corridors.",
        },
        "items": [
            {
                "id": str(h.id),
                "code": h.code,
                "name": h.name,
                "latitude": h.latitude,
                "longitude": h.longitude,
                "map_x": h.map_x,
                "map_y": h.map_y,
                "events_last_5_years": h.events_last_5_years,
                "primary_cause": h.primary_cause,
                "risk_tier": h.risk_tier,
            }
            for h in rows
        ],
    }


@router.get("/map/layers")
def list_map_layers(db: Session = Depends(get_db)):
    road_count = len(query_features_within_bounds(db, feature_type="road_segment", limit=5))
    elev_count = len(query_features_within_bounds(db, feature_type="elevation_sample", limit=5))
    poly_count = len(query_features_within_bounds(db, feature_type="ward_boundary", limit=5))
    wx_obs = db.scalar(
        select(NormalizedObservation.id).where(NormalizedObservation.source_id == "open_meteo_bengaluru").limit(1)
    )
    sat_obs = db.scalar(
        select(NormalizedObservation.id).where(NormalizedObservation.source_id == "copernicus_sentinel_catalog").limit(1)
    )
    return {
        "crs": "EPSG:4326",
        "spatial_engine": "postgis_st_dwithin" if has_postgis(db) else "postgresql_haversine",
        "layers": [
            {
                "layer_id": "verified_incidents",
                "name": "Citizen & Verified Flood Incidents",
                "data_classification": "PLATFORM_DEMONSTRATION_RECORDS",
                "status": "AVAILABLE",
                "source": "FLOODGUARD PostgreSQL Incidents",
            },
            {
                "layer_id": "weather_current_open_meteo",
                "name": "Open-Meteo Current NWP Rainfall & Temp",
                "data_classification": "LIVE_OPEN_API",
                "status": "CONNECTED" if wx_obs else "UNAVAILABLE",
                "source": "Open-Meteo (CC BY 4.0)",
            },
            {
                "layer_id": "elevation_copernicus_glo90",
                "name": "Copernicus GLO-90 Terrain Elevation",
                "data_classification": "LIVE_OPEN_DATASET",
                "status": "CONNECTED" if elev_count > 0 else "UNAVAILABLE",
                "source": "Copernicus GLO-90 via Open-Meteo (CC BY 4.0)",
            },
            {
                "layer_id": "sentinel_catalog_metadata",
                "name": "Sentinel-1/2 Satellite Pass Catalog",
                "data_classification": "LIVE_CATALOG_METADATA_NOT_REALTIME",
                "status": "CONNECTED" if sat_obs else "UNAVAILABLE",
                "source": "Copernicus CDSE OData",
            },
            {
                "layer_id": "ward_boundaries",
                "name": "Bengaluru Ward Boundaries",
                "data_classification": "CENTROID_DEMO_FALLBACK" if poly_count == 0 else "OPEN_POLYGON_DATASET",
                "status": "CONNECTED" if poly_count > 0 else "PARTIAL_CENTROIDS_ONLY",
                "source": "Ward Centroids Seed (OpenCity GeoJSON optional)",
            },
            {
                "layer_id": "osm_roads_swd",
                "name": "Road Network & Stormwater Drains",
                "data_classification": "OPEN_GIS_OR_UNAVAILABLE",
                "status": "CONNECTED" if road_count > 0 else "UNAVAILABLE",
                "source": "OpenStreetMap Overpass (ODbL v1.0)",
            },
            {
                "layer_id": "historical_hotspots_demo",
                "name": "Chronic Flooding Hotspots",
                "data_classification": "SYNTHETIC_DEMO",
                "status": "DEMO_ONLY",
                "source": "FLOODGUARD Planning Scenario Seed",
            },
        ],
    }


@router.get("/map/layers/{layer_id}")
def get_map_layer_detail(layer_id: str, db: Session = Depends(get_db)):
    layers = list_map_layers(db)["layers"]
    found = next((l for l in layers if l["layer_id"] == layer_id), None)
    if not found:
        raise HTTPException(status_code=404, detail=f"Map layer '{layer_id}' not found.")

    payload: dict = {"layer": found}
    if layer_id == "weather_current_open_meteo":
        payload["data"] = get_current_weather(db)
    elif layer_id == "elevation_copernicus_glo90":
        payload["data"] = [
            {"name": f.name, "lat": f.latitude, "lng": f.longitude, "elevation_m": f.elevation_meters}
            for f in query_features_within_bounds(db, feature_type="elevation_sample", limit=50)
        ]
    elif layer_id == "osm_roads_swd":
        payload["data"] = geospatial_roads(db=db)
    elif layer_id == "historical_hotspots_demo":
        payload["data"] = geospatial_hotspots(db)
    return payload


# ---------------------------------------------------------------------------
# Phase 5 Terrain, Infrastructure & Road Impact Endpoints
# ---------------------------------------------------------------------------
@router.get("/geospatial/terrain")
def geospatial_terrain(db: Session = Depends(get_db)):
    dem_samples = query_features_within_bounds(db, feature_type="elevation_sample", limit=100)
    wards = db.scalars(select(Ward)).all()
    return {
        "crs": "EPSG:4326",
        "vertical_datum": "EGM2008 / Mean Sea Level (m)",
        "horizontal_resolution": "90m (Copernicus GLO-90 point samples) + procedural valley surface interpolation",
        "dem_source_connected": len(dem_samples) > 0,
        "provider": "ESA Copernicus GLO-90 via Open-Meteo (CC BY 4.0)" if dem_samples else "Procedural Illustrative Seed Only",
        "disclosure": (
            "Copernicus GLO-90 (90m) sample points anchor the interpolated surface; between sparse sample points, "
            "terrain geometry is procedurally smoothed and must NOT be treated as street/curb survey elevation."
        ),
        "dem_points": [
            {
                "name": f.name,
                "latitude": f.latitude,
                "longitude": f.longitude,
                "elevation_meters": f.elevation_meters,
                "source": "Copernicus GLO-90 DEM",
            }
            for f in dem_samples
        ],
        "ward_elevations": [
            {
                "ward_id": str(w.id),
                "name": w.name,
                "latitude": w.latitude,
                "longitude": w.longitude,
                "map_x": w.map_x,
                "map_y": w.map_y,
                "elevation_meters": w.elevation_meters,
            }
            for w in wards
        ],
    }


@router.get("/geospatial/infrastructure")
def geospatial_infrastructure(
    limit: int = Query(default=150, ge=1, le=300),
    user: User | None = Depends(get_optional_user),
    db: Session = Depends(get_db),
):
    is_authority = bool(user and user.role in {UserRole.OPERATOR, UserRole.ADMIN, UserRole.RESPONDER})
    roads = query_features_within_bounds(db, feature_type="road_segment", limit=limit)
    facs = db.scalars(
        select(GeospatialFeature)
        .where(
            GeospatialFeature.feature_type.in_(["hospital", "school", "fire_station", "critical_facility", "substation"])
        )
        .limit(limit)
    ).all()
    filtered_facs = [
        f
        for f in facs
        if is_authority or f.feature_type not in {"substation", "power_grid"}
    ]
    return {
        "buildings": {
            "status": "ILLUSTRATIVE_MASSING_ONLY",
            "disclosure": "Real municipal building footprints are NOT connected; 3D blocks represent illustrative corridor massing only.",
        },
        "stormwater_drains": {
            "status": "UNAVAILABLE",
            "disclosure": "Authoritative BBMP Rajakaluve stormwater drain shapefile/.inp network is NOT connected.",
        },
        "roads": {
            "status": "AVAILABLE" if roads else "UNAVAILABLE",
            "count": len(roads),
            "features": [
                {
                    "id": str(r.id),
                    "name": r.name,
                    "latitude": r.latitude,
                    "longitude": r.longitude,
                    "geometry": r.geometry_json,
                }
                for r in roads
            ],
        },
        "critical_facilities": {
            "status": "AVAILABLE" if filtered_facs else "UNAVAILABLE",
            "count": len(filtered_facs),
            "restricted_fields_redacted": not is_authority,
            "features": [
                {
                    "id": str(f.id),
                    "name": f.name,
                    "facility_type": f.feature_type,
                    "latitude": f.latitude,
                    "longitude": f.longitude,
                }
                for f in filtered_facs
            ],
        },
    }


@router.get("/geospatial/roads/impact")
def geospatial_roads_impact(
    scenario_id: uuid.UUID | None = None,
    db: Session = Depends(get_db),
):
    stmt = select(RoadImpactAssessment)
    if scenario_id:
        stmt = stmt.where(RoadImpactAssessment.scenario_id == scenario_id)
    rows = db.scalars(stmt.order_by(desc(RoadImpactAssessment.created_at)).limit(100)).all()
    if not rows:
        roads_exist = len(query_features_within_bounds(db, feature_type="road_segment", limit=1)) > 0
        return {
            "status": "UNAVAILABLE" if not roads_exist else "NO_IMPACTS_RECORDED",
            "disclosure": (
                "Road accessibility impact analysis unavailable — authorized OSM / BBMP road dataset is not connected."
                if not roads_exist
                else "No road intersections recorded for this scenario yet. Run scenario or verify OSM dataset."
            ),
            "items": [],
        }

    return {
        "status": "AVAILABLE",
        "disclosure": (
            "Distinguishes CONFIRMED_CLOSURE / REPORTED_WATERLOGGING from MODELLED_POTENTIAL_IMPACT. "
            "Never treat unimpacted segments as certified safe for transit."
        ),
        "items": [
            {
                "id": str(r.id),
                "road_feature_id": r.road_feature_id,
                "road_name": r.road_name,
                "impact_classification": r.impact_classification,
                "latitude": r.latitude,
                "longitude": r.longitude,
                "distance_meters": r.distance_meters,
                "data_source": r.data_source,
                "advisory_note": r.advisory_note,
            }
            for r in rows
        ],
    }


@router.get("/geospatial/roads/accessibility")
def geospatial_roads_accessibility(db: Session = Depends(get_db)):
    return compute_live_road_accessibility(db)


@router.get("/geospatial/incidents/{incident_id}/terrain")
def geospatial_incident_terrain(incident_id: uuid.UUID, db: Session = Depends(get_db)):
    inc = db.get(Incident, incident_id)
    if not inc:
        raise HTTPException(status_code=404, detail="Incident not found.")
    return analyze_corridor_terrain(db, inc)
