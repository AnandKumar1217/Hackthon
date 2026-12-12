from datetime import datetime, timezone
from typing import Any

from app.core.config import get_settings
from app.integrations.base import AdapterFetchResult, AdapterMetadata, BaseDataAdapter, ConnectionStatus
from app.integrations.normalization import parse_utc_timestamp, validate_wgs84
from app.integrations.provenance import build_source_provenance


class SensorFrameworkAdapter(BaseDataAdapter):
    """
    Authorized Rain Gauge, Stormwater Drain Water-Level Sensor & Weather Station Adapter.
    Supports stale-reading detection, battery/connectivity status, and calibration metadata.
    Never invents synthetic telemetry readings.
    """

    metadata = AdapterMetadata(
        code="authorized_iot_sensors",
        name="Authorized Municipal Hydrology & IoT Sensors",
        provider="Municipal Flood Sensor Gateway (Protected)",
        category="IoT Sensors",
        source_url="https://floodguard.local/integrations/sensors",
        api_endpoint="/api/v1/observations/sensors/ingest",
        licence="Protected Infrastructure Telemetry",
        access_method="Authenticated Sensor Push / Adapter Interface",
        coverage_area="Protected SWD / Underpass Sensor Nodes",
        update_frequency="Event-driven (stale after 30 minutes)",
        honesty_disclosure=(
            "NOT CONNECTED: No physical municipal SWD ultrasonic or road-level water sensors are deployed in MVP. "
            "Framework accepts authorized sensor telemetry payloads when provisioned."
        ),
        requires_credentials=True,
        stale_after_minutes=30,
    )

    def is_configured(self) -> tuple[bool, str | None]:
        settings = get_settings()
        if not settings.SENSOR_INGEST_TOKEN:
            return False, "No physical municipal IoT sensor deployment configured (SENSOR_INGEST_TOKEN unset)."
        return True, None

    def fetch_and_normalize(self, context: dict[str, Any] | None = None) -> AdapterFetchResult:
        configured, reason = self.is_configured()
        if not configured:
            return AdapterFetchResult(
                status=ConnectionStatus.NOT_CONNECTED,
                error_message=reason,
                freshness_label="Not Connected (MVP Sensor-Independent)",
            )
        return AdapterFetchResult(
            status=ConnectionStatus.CONNECTED,
            observations=[],
            freshness_label="Awaiting Protected Push Telemetry",
        )

    def validate_and_normalize_push(self, payload: dict[str, Any]) -> dict[str, Any]:
        lat = float(payload["latitude"])
        lon = float(payload["longitude"])
        validate_wgs84(lat, lon)
        obs_time = parse_utc_timestamp(payload["observed_at"])
        now = datetime.now(timezone.utc)
        age_min = (now - obs_time).total_seconds() / 60.0
        quality = "STALE" if age_min > self.metadata.stale_after_minutes else "VALID"
        return {
            "source_id": self.metadata.code,
            "source_observation_id": str(payload["sensor_id"]),
            "observation_kind": "sensor_reading",
            "measurement_type": str(payload["measurement_type"]),
            "value": float(payload["reading"]),
            "unit": str(payload["unit"]),
            "latitude": lat,
            "longitude": lon,
            "location_name": str(payload.get("location_name", payload["sensor_id"])),
            "observation_time": obs_time,
            "quality_status": quality,
            "provenance_json": build_source_provenance(
                source_id=self.metadata.code,
                provider=str(payload.get("provider", self.metadata.provider)),
                licence="Protected Municipal Sensor Feed",
                url="/api/v1/observations/sensors/ingest",
                observation_kind="sensor_reading",
            ),
            "raw_source_ref": f"sensor://{payload['sensor_id']}",
            "raw_payload_json": payload,
            "sensor_metadata_json": {
                "battery_pct": payload.get("battery_pct"),
                "connectivity": payload.get("connectivity", "unknown"),
                "calibration_date": payload.get("calibration_date"),
                "calibration_offset": payload.get("calibration_offset", 0.0),
            },
        }
