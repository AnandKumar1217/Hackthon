from typing import Any

from app.integrations.base import AdapterFetchResult, AdapterMetadata, BaseDataAdapter, ConnectionStatus


class VarunamitraGaugeAdapter(BaseDataAdapter):
    """
    Varunamitra / Bengaluru Megha Sandesha telemetry interface.
    Public mobile apps & helpline (+91 80 67355000) consume private app-bound endpoints.
    Exposed transparently as NOT_CONNECTED without MoU credentials.
    """

    metadata = AdapterMetadata(
        code="varunamitra_megha",
        name="Varunamitra & Bengaluru Megha Sandesha",
        provider="KSNDMC / IISc Bengaluru Urban Flood Cell",
        category="Rainfall & Flood Warning",
        source_url="https://www.ksndmc.org/",
        api_endpoint=None,
        licence="Copyright KSNDMC & IISc — App-bound consumer ecosystem",
        access_method="No public developer API",
        coverage_area="Bengaluru Bruhat Mahanagara Palike (BBMP)",
        update_frequency="Real-time within official app (not exposed publicly)",
        honesty_disclosure=(
            "NOT CONNECTED: Varunamitra / Megha Sandesha operate consumer app-bound endpoints with no "
            "authorized public third-party API."
        ),
        requires_credentials=True,
    )

    def is_configured(self) -> tuple[bool, str | None]:
        return False, "Consumer portal / mobile app only; no public API credentials available."

    def fetch_and_normalize(self, context: dict[str, Any] | None = None) -> AdapterFetchResult:
        _, reason = self.is_configured()
        return AdapterFetchResult(
            status=ConnectionStatus.NOT_CONNECTED,
            error_message=reason,
            freshness_label="Not Connected (App-Bound Ecosystem)",
        )
