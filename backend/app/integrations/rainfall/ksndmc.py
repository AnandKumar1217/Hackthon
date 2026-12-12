from typing import Any

from app.core.config import get_settings
from app.integrations.base import AdapterFetchResult, AdapterMetadata, BaseDataAdapter, ConnectionStatus
from app.integrations.health import request_with_backoff
from app.integrations.normalization import parse_utc_timestamp
from app.integrations.provenance import build_source_provenance


class KSNDMCAdapter(BaseDataAdapter):
    """
    Karnataka State Natural Disaster Monitoring Centre (KSNDMC) Telemetric Rain Gauge & Water Sensor Adapter.
    Access Investigation: KSNDMC portals (ksndmc.org / Megha Sandesha) do not provide an open third-party REST API.
    Requires formal Government of Karnataka institutional MoU & authorized token (it@ksndmc.org).
    """

    metadata = AdapterMetadata(
        code="ksndmc_trgs",
        name="KSNDMC Bengaluru Telemetric Rain Gauge Network",
        provider="Karnataka State Natural Disaster Monitoring Centre (KSNDMC)",
        category="Hydrology & Rainfall",
        source_url="https://www.ksndmc.org/",
        api_endpoint=None,
        licence="Government of Karnataka Institutional Data Sharing / MoU Required (No Scraping)",
        access_method="Restricted Institutional API (KSNDMC_API_URL + KSNDMC_API_TOKEN)",
        coverage_area="BBMP Bengaluru Urban (Ward-level TRGs & Flood Sensors)",
        update_frequency="15 minutes (when MoU endpoint configured)",
        honesty_disclosure=(
            "NOT CONNECTED: KSNDMC does not offer an open public developer REST API. "
            "Scraping consumer portals is disabled; institutional authorization required."
        ),
        requires_credentials=True,
        stale_after_minutes=45,
    )

    def is_configured(self) -> tuple[bool, str | None]:
        settings = get_settings()
        if not settings.KSNDMC_API_URL or not settings.KSNDMC_API_TOKEN:
            return False, "No KSNDMC institutional API URL/token configured (unauthorized scraping disabled)."
        return True, None

    def fetch_and_normalize(self, context: dict[str, Any] | None = None) -> AdapterFetchResult:
        configured, reason = self.is_configured()
        if not configured:
            return AdapterFetchResult(
                status=ConnectionStatus.NOT_CONNECTED,
                error_message=reason,
                freshness_label="Not Connected (Institutional MoU Required)",
            )
        settings = get_settings()
        client = (context or {}).get("http_client")
        try:
            resp = request_with_backoff(
                self.metadata.code,
                "GET",
                settings.KSNDMC_API_URL,
                headers={"Authorization": f"Bearer {settings.KSNDMC_API_TOKEN}"},
                client=client,
                timeout=10.0,
            )
            resp.raise_for_status()
            rows = resp.json().get("stations", [])
            prov = build_source_provenance(
                source_id=self.metadata.code,
                provider=self.metadata.provider,
                licence=self.metadata.licence,
                url=settings.KSNDMC_API_URL,
                observation_kind="actual_observation",
            )
            obs = []
            for s in rows:
                obs.append(
                    {
                        "source_id": self.metadata.code,
                        "source_observation_id": str(s["station_id"]),
                        "observation_kind": "actual_observation",
                        "measurement_type": "rain_mm",
                        "value": float(s["rain_mm"]),
                        "unit": "mm",
                        "latitude": float(s["latitude"]),
                        "longitude": float(s["longitude"]),
                        "location_name": s.get("station_name", "KSNDMC TRG"),
                        "observation_time": parse_utc_timestamp(s["observed_at"]),
                        "provenance_json": prov,
                        "raw_source_ref": settings.KSNDMC_API_URL,
                        "raw_payload_json": s,
                    }
                )
            return AdapterFetchResult(
                status=ConnectionStatus.CONNECTED,
                observations=obs,
                freshness_label=f"Connected ({len(obs)} TRG gauges)",
            )
        except Exception as exc:
            return AdapterFetchResult(
                status=ConnectionStatus.ERROR,
                error_message=str(exc),
                freshness_label="KSNDMC Error",
            )
