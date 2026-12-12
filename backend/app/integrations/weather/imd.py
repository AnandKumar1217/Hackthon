from typing import Any

from app.core.config import get_settings
from app.integrations.base import AdapterFetchResult, AdapterMetadata, ConnectionStatus
from app.integrations.health import request_with_backoff
from app.integrations.normalization import parse_utc_timestamp
from app.integrations.provenance import build_source_provenance
from app.integrations.weather.base import BaseWeatherAdapter


class IMDWeatherAdapter(BaseWeatherAdapter):
    """
    India Meteorological Department (IMD) API Management Platform adapter.
    Official docs: https://api.imd.gov.in/public/api_reference.html
    Requires registered account, static IP whitelist, API Key + JWT Bearer Token,
    and mandatory non-commercial IMD attribution.
    """

    metadata = AdapterMetadata(
        code="imd_mausam_api",
        name="IMD Mausam Weather & Nowcast API",
        provider="India Meteorological Department (Ministry of Earth Sciences)",
        category="Weather",
        source_url="https://api.imd.gov.in/public/index.php",
        api_endpoint="https://api.imd.gov.in/api/v1/",
        licence="IMD Non-Commercial Attribution Policy (Requires Registration + Static IP)",
        access_method="API Key + JWT Bearer Token (Static IP Bound)",
        coverage_area="Bengaluru Urban District & Airport Stations (VOBL/VOBG)",
        update_frequency="15–180 minutes (nowcast / 7-day city forecast)",
        honesty_disclosure=(
            "NOT CONNECTED by default: IMD API Management Platform requires authorized registration, "
            "static IP binding, and JWT credentials in IMD_API_KEY / IMD_JWT_TOKEN."
        ),
        requires_credentials=True,
        stale_after_minutes=180,
    )

    def is_configured(self) -> tuple[bool, str | None]:
        settings = get_settings()
        if not settings.IMD_API_KEY or not settings.IMD_JWT_TOKEN:
            return False, "Missing IMD_API_KEY or IMD_JWT_TOKEN credentials."
        return True, None

    def fetch_and_normalize(self, context: dict[str, Any] | None = None) -> AdapterFetchResult:
        configured, reason = self.is_configured()
        if not configured:
            return AdapterFetchResult(
                status=ConnectionStatus.NOT_CONNECTED,
                error_message=reason,
                freshness_label="Not Connected (Credentials Required)",
            )

        settings = get_settings()
        client = (context or {}).get("http_client")
        try:
            url = f"{settings.IMD_API_BASE_URL.rstrip('/')}/current_wx_all.php?id=43295"  # Bengaluru City WMO 43295
            resp = request_with_backoff(
                self.metadata.code,
                "GET",
                url,
                headers={
                    "Authorization": f"Bearer {settings.IMD_JWT_TOKEN}",
                    "x-api-key": settings.IMD_API_KEY,
                },
                client=client,
                timeout=10.0,
            )
            if resp.status_code in {401, 403}:
                return AdapterFetchResult(
                    status=ConnectionStatus.ERROR,
                    error_message=f"IMD authentication failed (HTTP {resp.status_code}). Check static IP or JWT expiry.",
                    freshness_label="Auth Failed",
                )
            resp.raise_for_status()
            payload = resp.json()
            station = payload[0] if isinstance(payload, list) and payload else payload
            obs_time = parse_utc_timestamp(station.get("Date_of_Observation") or station.get("timestamp"))
            provenance = build_source_provenance(
                source_id=self.metadata.code,
                provider=self.metadata.provider,
                licence=self.metadata.licence,
                url=self.metadata.source_url,
                observation_kind="actual_observation",
                attribution="Source: India Meteorological Department (IMD)",
            )
            observations = []
            if "Rainfall" in station:
                observations.append(
                    {
                        "source_id": self.metadata.code,
                        "source_observation_id": f"imd_43295_rain_{obs_time.isoformat()}",
                        "observation_kind": "actual_observation",
                        "measurement_type": "rain_mm",
                        "value": float(station["Rainfall"]),
                        "unit": "mm",
                        "latitude": 12.9716,
                        "longitude": 77.5946,
                        "location_name": "Bengaluru City Station (IMD 43295)",
                        "observation_time": obs_time,
                        "provenance_json": provenance,
                        "raw_source_ref": url,
                        "raw_payload_json": station,
                    }
                )
            return AdapterFetchResult(
                status=ConnectionStatus.CONNECTED,
                observations=observations,
                freshness_label=f"Synced ({len(observations)} IMD obs)",
            )
        except Exception as exc:
            return AdapterFetchResult(
                status=ConnectionStatus.DEGRADED,
                error_message=str(exc),
                freshness_label="Connection Failed / Degraded",
            )
