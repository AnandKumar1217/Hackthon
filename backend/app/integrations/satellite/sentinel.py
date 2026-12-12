from datetime import datetime, timedelta, timezone
from typing import Any
from urllib.parse import quote

from app.core.config import get_settings
from app.integrations.base import AdapterFetchResult, AdapterMetadata, BaseDataAdapter, ConnectionStatus
from app.integrations.health import request_with_backoff
from app.integrations.normalization import parse_utc_timestamp
from app.integrations.provenance import build_source_provenance


class SentinelCatalogAdapter(BaseDataAdapter):
    """
    Copernicus Data Space Ecosystem (CDSE) Sentinel-1 SAR & Sentinel-2 Optical Catalog Adapter.
    Public OData catalog requires no credentials to inspect scene availability & overpass timestamps
    over Bengaluru. Full .SAFE product download & Sentinel Hub Process API require OAuth2
    Client Credentials (CDSE_CLIENT_ID / CDSE_CLIENT_SECRET).
    """

    metadata = AdapterMetadata(
        code="copernicus_sentinel_catalog",
        name="Copernicus Sentinel-1/2 Flood Satellite Catalog",
        provider="European Space Agency / Copernicus Data Space Ecosystem (CDSE)",
        category="Satellite & Earth Observation",
        source_url="https://documentation.dataspace.copernicus.eu/",
        api_endpoint="https://catalogue.dataspace.copernicus.eu/odata/v1/Products",
        licence="Copernicus Open Data Licence (Free, Full & Open)",
        access_method="Public OData Metadata Catalog (Raster download requires OAuth2 Client Credentials)",
        coverage_area="Bengaluru Urban Footprint (12.82–13.14N, 77.45–77.78E)",
        update_frequency="Satellite revisit (3–6 days Sentinel-1/2)",
        honesty_disclosure=(
            "Satellite imagery has multi-hour to multi-day revisit latency, 10m spatial resolution limits, "
            "and Sentinel-1 SAR urban building layover/foreshortening artifacts. Catalog metadata is NEVER live street-flood ground truth."
        ),
        requires_credentials=False,
        stale_after_minutes=14400,  # 10 days revisit window
        rate_limit_per_minute=10,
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
        bbox_wkt = "POLYGON((77.45 12.82,77.78 12.82,77.78 13.14,77.45 13.14,77.45 12.82))"
        since_iso = (datetime.now(timezone.utc) - timedelta(days=21)).strftime("%Y-%m-%dT00:00:00.000Z")
        filter_expr = (
            "(Collection/Name eq 'SENTINEL-1' or Collection/Name eq 'SENTINEL-2') "
            f"and ContentDate/Start gt {since_iso} "
            f"and OData.CSC.Intersects(area=geography'SRID=4326;{bbox_wkt}')"
        )
        url = (
            f"{settings.CDSE_CATALOG_URL.rstrip('/')}/Products"
            f"?$filter={quote(filter_expr, safe='()\'=:,')}&$top=4"
        )
        try:
            resp = request_with_backoff(
                self.metadata.code,
                "GET",
                url,
                rate_limit_per_min=self.metadata.rate_limit_per_minute,
                client=client,
                timeout=12.0,
            )
            resp.raise_for_status()
            products = resp.json().get("value", [])
            prov = build_source_provenance(
                source_id=self.metadata.code,
                provider=self.metadata.provider,
                licence=self.metadata.licence,
                url=url,
                observation_kind="catalog_metadata",
                attribution="Copernicus Sentinel Data via CDSE OData",
            )
            observations = []
            for prod in products:
                start_ts = (prod.get("ContentDate") or {}).get("Start") or prod.get("PublicationDate")
                if not start_ts:
                    continue
                obs_time = parse_utc_timestamp(start_ts)
                size_mb = round(float(prod.get("ContentLength", 0)) / (1024 * 1024), 1)
                name = prod.get("Name", "")
                mission = "Sentinel-1 SAR" if name.startswith("S1") else "Sentinel-2 Optical"
                observations.append(
                    {
                        "source_id": self.metadata.code,
                        "source_observation_id": str(prod.get("Id", name)),
                        "observation_kind": "catalog_metadata",
                        "measurement_type": "satellite_scene_mb",
                        "value": size_mb,
                        "unit": "MB",
                        "latitude": 12.9716,
                        "longitude": 77.5946,
                        "location_name": f"{mission} Pass ({name[:28]}...)",
                        "observation_time": obs_time,
                        "provenance_json": {
                            **prov,
                            "product_name": name,
                            "mission": mission,
                            "raster_download_ready": bool(settings.CDSE_CLIENT_ID and settings.CDSE_CLIENT_SECRET),
                            "limitations": [
                                "Revisit delay & urban building radar backscatter limits interpretation.",
                                "Scene metadata only — binary raster download requires OAuth2 Client Credentials.",
                            ],
                        },
                        "raw_source_ref": url,
                        "raw_payload_json": {
                            "Id": prod.get("Id"),
                            "Name": name,
                            "ContentDate": prod.get("ContentDate"),
                            "Online": prod.get("Online"),
                        },
                    }
                )
            return AdapterFetchResult(
                status=ConnectionStatus.CONNECTED if observations else ConnectionStatus.DEGRADED,
                observations=observations,
                freshness_label=f"Catalog Connected ({len(observations)} scenes indexed)",
                raw_summary={"products_found": len(products)},
            )
        except Exception as exc:
            return AdapterFetchResult(
                status=ConnectionStatus.DEGRADED,
                error_message=str(exc),
                freshness_label="CDSE Catalog Degraded",
            )
