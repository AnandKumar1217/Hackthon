from typing import Any

from app.integrations.base import AdapterFetchResult, AdapterMetadata, BaseDataAdapter, ConnectionStatus


class WorldPopDatasetAdapter(BaseDataAdapter):
    """
    Gridded Population Distribution Adapter (WorldPop / GHSL 100m Resolution).
    Does not fabricate census or household counts when dataset extract is not installed.
    """

    metadata = AdapterMetadata(
        code="worldpop_ghsl_population",
        name="WorldPop / GHSL Gridded Population Distribution",
        provider="WorldPop (University of Southampton) / JRC GHSL",
        category="Population Distribution",
        source_url="https://hub.worldpop.org/",
        api_endpoint=None,
        licence="CC BY 4.0 (WorldPop) / European Commission Reuse (GHSL)",
        access_method="Bulk GeoTIFF / Gridded Extract (Not Mounted Locally)",
        coverage_area="Bengaluru 100m Population Grid",
        update_frequency="Annual demographic release",
        honesty_disclosure=(
            "NOT CONNECTED: WorldPop / GHSL gridded raster extracts are not mounted locally. "
            "No street-level population exposure claims are generated without an installed extract."
        ),
        requires_credentials=False,
    )

    def is_configured(self) -> tuple[bool, str | None]:
        return False, "WorldPop / GHSL 100m raster extract not installed in local geospatial directory."

    def fetch_and_normalize(self, context: dict[str, Any] | None = None) -> AdapterFetchResult:
        _, reason = self.is_configured()
        return AdapterFetchResult(
            status=ConnectionStatus.NOT_CONNECTED,
            error_message=reason,
            freshness_label="Dataset Not Mounted",
        )
