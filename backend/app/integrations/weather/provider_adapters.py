from typing import Any

from app.core.config import get_settings
from app.integrations.base import AdapterFetchResult, AdapterMetadata, ConnectionStatus
from app.integrations.health import request_with_backoff
from app.integrations.normalization import parse_utc_timestamp
from app.integrations.provenance import build_source_provenance
from app.integrations.weather.base import BaseWeatherAdapter

BENGALURU_WEATHER_POINTS = [
    {"code": "blr_central", "name": "Bengaluru Central (Vidhana Soudha)", "lat": 12.9797, "lng": 77.5912},
    {"code": "blr_bellandur", "name": "Bellandur ORR Corridor", "lat": 12.9278, "lng": 77.6786},
    {"code": "blr_koramangala", "name": "Koramangala 4th Block", "lat": 12.9355, "lng": 77.6251},
    {"code": "blr_hebbal", "name": "Hebbal North Valley", "lat": 13.0354, "lng": 77.5971},
]


class OpenMeteoWeatherAdapter(BaseWeatherAdapter):
    """
    Open-Meteo Weather & Forecast API (CC BY 4.0 Non-Commercial Open API).
    Clearly separates current observed model analysis ('actual_observation')
    from hourly forecast predictions ('forecast').
    """

    metadata = AdapterMetadata(
        code="open_meteo_bengaluru",
        name="Open-Meteo Bengaluru Weather & Hourly Forecast",
        provider="Open-Meteo (NOAA/ECMWF/DWD Open NWP Ensemble)",
        category="Weather",
        source_url="https://open-meteo.com/en/docs",
        api_endpoint="https://api.open-meteo.com/v1/forecast",
        licence="CC BY 4.0 (Non-Commercial Tier; attribution: Weather data by Open-Meteo.com)",
        access_method="Public REST JSON (No Key, 10k req/day cap)",
        coverage_area="Bengaluru Grid (~1–11 km NWP resolution, 4 reference points)",
        update_frequency="15 minutes (current) / 1 hour (forecast)",
        honesty_disclosure=(
            "CONNECTED when outbound HTTPS enabled: Provides gridded NWP model weather & hourly rain forecast "
            "under CC BY 4.0 (Weather data by Open-Meteo.com). Gridded NWP is NOT a physical street rain gauge."
        ),
        requires_credentials=False,
        stale_after_minutes=90,
        rate_limit_per_minute=20,
    )

    def is_configured(self) -> tuple[bool, str | None]:
        settings = get_settings()
        if not settings.ENABLE_EXTERNAL_LIVE_SYNC:
            return False, "ENABLE_EXTERNAL_LIVE_SYNC=false"
        return True, None

    def fetch_and_normalize(self, context: dict[str, Any] | None = None) -> AdapterFetchResult:
        configured, reason = self.is_configured()
        if not configured:
            return AdapterFetchResult(
                status=ConnectionStatus.NOT_CONNECTED,
                error_message=reason,
                freshness_label="Disabled by Config",
            )

        settings = get_settings()
        client = (context or {}).get("http_client")
        points = (context or {}).get("points") or BENGALURU_WEATHER_POINTS[:2]
        observations: list[dict[str, Any]] = []

        try:
            for pt in points:
                url = (
                    f"{settings.OPEN_METEO_BASE_URL.rstrip('/')}/forecast"
                    f"?latitude={pt['lat']}&longitude={pt['lng']}"
                    f"&current=temperature_2m,relative_humidity_2m,rain,precipitation,wind_speed_10m"
                    f"&hourly=rain,precipitation_probability,temperature_2m"
                    f"&forecast_days=1&timezone=UTC"
                )
                resp = request_with_backoff(
                    self.metadata.code,
                    "GET",
                    url,
                    rate_limit_per_min=self.metadata.rate_limit_per_minute,
                    client=client,
                    timeout=10.0,
                )
                resp.raise_for_status()
                data = resp.json()

                current = data.get("current") or {}
                current_units = data.get("current_units") or {}
                if "time" in current:
                    cur_time = parse_utc_timestamp(current["time"])
                    prov_cur = build_source_provenance(
                        source_id=self.metadata.code,
                        provider=self.metadata.provider,
                        licence=self.metadata.licence,
                        url=url,
                        observation_kind="actual_observation",
                        attribution="Weather data by Open-Meteo.com (CC BY 4.0)",
                    )
                    metric_map = [
                        ("rain_mm", "rain", current_units.get("rain", "mm")),
                        ("precipitation_mm", "precipitation", current_units.get("precipitation", "mm")),
                        ("temperature_c", "temperature_2m", current_units.get("temperature_2m", "°C")),
                        ("humidity_pct", "relative_humidity_2m", current_units.get("relative_humidity_2m", "%")),
                        ("wind_speed_kmh", "wind_speed_10m", current_units.get("wind_speed_10m", "km/h")),
                    ]
                    for m_type, key, unit in metric_map:
                        if key in current and current[key] is not None:
                            observations.append(
                                {
                                    "source_id": self.metadata.code,
                                    "source_observation_id": f"{pt['code']}_cur_{m_type}",
                                    "observation_kind": "actual_observation",
                                    "measurement_type": m_type,
                                    "value": float(current[key]),
                                    "unit": unit,
                                    "latitude": float(data.get("latitude", pt["lat"])),
                                    "longitude": float(data.get("longitude", pt["lng"])),
                                    "location_name": pt["name"],
                                    "observation_time": cur_time,
                                    "provenance_json": prov_cur,
                                    "raw_source_ref": url,
                                    "raw_payload_json": {"current": current, "elevation": data.get("elevation")},
                                }
                            )

                # Separate next 6 hours forecast strictly as observation_kind='forecast'
                hourly = data.get("hourly") or {}
                times = hourly.get("time") or []
                h_rain = hourly.get("rain") or []
                h_prob = hourly.get("precipitation_probability") or []
                prov_fc = build_source_provenance(
                    source_id=self.metadata.code,
                    provider=self.metadata.provider,
                    licence=self.metadata.licence,
                    url=url,
                    observation_kind="forecast",
                    attribution="Weather forecast by Open-Meteo.com (CC BY 4.0)",
                )
                for idx in range(min(6, len(times))):
                    f_time = parse_utc_timestamp(times[idx])
                    if idx < len(h_rain) and h_rain[idx] is not None:
                        observations.append(
                            {
                                "source_id": self.metadata.code,
                                "source_observation_id": f"{pt['code']}_fc_rain_{idx}",
                                "observation_kind": "forecast",
                                "measurement_type": "rain_mm",
                                "value": float(h_rain[idx]),
                                "unit": "mm",
                                "latitude": float(pt["lat"]),
                                "longitude": float(pt["lng"]),
                                "location_name": pt["name"],
                                "observation_time": f_time,
                                "provenance_json": prov_fc,
                                "raw_source_ref": url,
                                "raw_payload_json": {
                                    "time": times[idx],
                                    "rain": h_rain[idx],
                                    "precip_prob": h_prob[idx] if idx < len(h_prob) else None,
                                },
                            }
                        )

            return AdapterFetchResult(
                status=ConnectionStatus.CONNECTED,
                observations=observations,
                freshness_label=f"Live ({len(observations)} normalized obs/forecasts)",
                raw_summary={"points_polled": len(points)},
            )
        except Exception as exc:
            return AdapterFetchResult(
                status=ConnectionStatus.DEGRADED,
                error_message=str(exc),
                freshness_label="Sync Error / Degraded",
            )
