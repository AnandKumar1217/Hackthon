from datetime import datetime, timezone
from typing import Any

from app.core.config import get_settings
from app.integrations.base import AdapterFetchResult, AdapterMetadata, BaseDataAdapter, ConnectionStatus
from app.integrations.health import request_with_backoff
from app.integrations.provenance import build_source_provenance

DEFAULT_BLR_ELEVATION_POINTS = [
    ("Bengaluru Central", 12.9797, 77.5912),
    ("Bellandur ORR", 12.9278, 77.6786),
    ("Koramangala 4th Block", 12.9355, 77.6251),
    ("Silk Board Junction", 12.9175, 77.6235),
    ("HSR Layout Sector 2", 12.9081, 77.6476),
    ("Hebbal Valley", 13.0354, 77.5971),
    ("Mahadevapura", 12.9922, 77.6948),
    ("K.R. Market", 12.9634, 77.5762),
]


class CopernicusElevationAdapter(BaseDataAdapter):
    """
    Copernicus DEM GLO-90 Digital Elevation Model (90m spatial resolution) via Open-Meteo Elevation API.
    Dataset CRS: WGS84 EGM2008 / EPSG:4326 geographic lookup.
    """

    metadata = AdapterMetadata(
        code="copernicus_dem_glo90",
        name="Copernicus DEM GLO-90 Elevation Layer",
        provider="European Space Agency / Copernicus via Open-Meteo Elevation API",
        category="Elevation & Terrain",
        source_url="https://open-meteo.com/en/docs/elevation-api",
        api_endpoint="https://api.open-meteo.com/v1/elevation",
        licence="CC BY 4.0 / Copernicus DEM Open Licence",
        access_method="Public REST JSON (90m DEM Point Sampling)",
        coverage_area="Bengaluru Metropolitan Grid (90m resolution)",
        update_frequency="Static DEM dataset (periodic sync on new wards)",
        honesty_disclosure=(
            "CONNECTED: Fetches Copernicus GLO-90 (90m resolution) ground elevation in metres above sea level. "
            "90m coarse grid does not capture micro-curbs or sub-metre road camber."
        ),
        requires_credentials=False,
        stale_after_minutes=43200,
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
        points = (context or {}).get("points") or DEFAULT_BLR_ELEVATION_POINTS

        lats = ",".join(str(p[1]) for p in points)
        lons = ",".join(str(p[2]) for p in points)
        url = f"{settings.OPEN_METEO_BASE_URL.rstrip('/')}/elevation?latitude={lats}&longitude={lons}"
        now = datetime.now(timezone.utc)

        try:
            resp = request_with_backoff(
                self.metadata.code,
                "GET",
                url,
                client=client,
                timeout=10.0,
            )
            resp.raise_for_status()
            elevations = resp.json().get("elevation", [])
            prov = build_source_provenance(
                source_id=self.metadata.code,
                provider=self.metadata.provider,
                licence=self.metadata.licence,
                url=url,
                observation_kind="actual_observation",
            )
            observations = []
            features = []
            for idx, (label, lat, lon) in enumerate(points):
                if idx >= len(elevations) or elevations[idx] is None:
                    continue
                elev = float(elevations[idx])
                observations.append(
                    {
                        "source_id": self.metadata.code,
                        "source_observation_id": f"glo90_{lat}_{lon}",
                        "observation_kind": "actual_observation",
                        "measurement_type": "elevation_m",
                        "value": elev,
                        "unit": "m",
                        "latitude": lat,
                        "longitude": lon,
                        "location_name": label,
                        "observation_time": now,
                        "provenance_json": prov,
                        "raw_source_ref": url,
                        "raw_payload_json": {"elevation_m": elev, "dem": "Copernicus_GLO90"},
                    }
                )
                features.append(
                    {
                        "dataset_key": "copernicus_dem_glo90",
                        "source_feature_id": f"dem_{idx}_{lat}_{lon}",
                        "feature_type": "elevation_sample",
                        "name": f"{label} ({elev:.1f}m ASL)",
                        "latitude": lat,
                        "longitude": lon,
                        "geometry_type": "Point",
                        "geometry_json": {"type": "Point", "coordinates": [lon, lat]},
                        "properties_json": {"resolution_m": 90, "provider": "Copernicus GLO-90"},
                        "elevation_meters": elev,
                        "source_crs": "EPSG:4326",
                    }
                )

            return AdapterFetchResult(
                status=ConnectionStatus.CONNECTED,
                observations=observations,
                geospatial_features=features,
                dataset_metadata={
                    "dataset_key": "copernicus_dem_glo90",
                    "name": "Copernicus GLO-90 DEM Elevation Samples",
                    "category": "elevation",
                    "original_provider": "European Space Agency / Copernicus via Open-Meteo",
                    "licence": "CC BY 4.0 / Copernicus DEM",
                    "dataset_version": "GLO-90 (2024 release)",
                    "geographic_coverage": f"{len(features)} Bengaluru reference locations",
                    "source_crs": "EPSG:4326",
                    "spatial_resolution": "90m grid",
                    "missing_data_note": "Point samples only; full raster DEM tile not stored locally.",
                    "processing_method": "REST point query elevation interpolation",
                    "status": "CONNECTED",
                    "feature_count": len(features),
                },
                freshness_label=f"Synced ({len(features)} DEM points)",
            )
        except Exception as exc:
            return AdapterFetchResult(
                status=ConnectionStatus.DEGRADED,
                error_message=str(exc),
                freshness_label="DEM Lookup Degraded",
            )
