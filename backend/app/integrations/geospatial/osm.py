import json
from pathlib import Path
from typing import Any

from app.core.config import get_settings
from app.integrations.base import AdapterFetchResult, AdapterMetadata, BaseDataAdapter, ConnectionStatus
from app.integrations.health import request_with_backoff
from app.integrations.normalization import crs_to_wgs84


class OSMOverpassAdapter(BaseDataAdapter):
    """
    OpenStreetMap Overpass API & Authorized Local GeoJSON Adapter (ODbL v1.0).
    Fetches Bengaluru primary/secondary road corridors inside bounded Koramangala/Bellandur bbox,
    or ingests a local GeoJSON file placed in data/geospatial/osm_roads.geojson.
    Respects rate limits & reports DEGRADED honestly when public Overpass servers return 502/429.
    """

    metadata = AdapterMetadata(
        code="osm_road_network",
        name="OpenStreetMap Bengaluru Road Network",
        provider="OpenStreetMap Contributors (Overpass API / ODbL Export)",
        category="Geospatial Roads",
        source_url="https://wiki.openstreetmap.org/wiki/Overpass_API",
        api_endpoint="https://overpass-api.de/api/interpreter",
        licence="ODbL v1.0 (© OpenStreetMap contributors)",
        access_method="Overpass API QL + Local GeoJSON Drop-in",
        coverage_area="Bengaluru South/East Flood Corridors (12.91–12.95, 77.61–77.68)",
        update_frequency="On-demand / weekly refresh",
        honesty_disclosure=(
            "Public Overpass servers enforce strict concurrency caps and may return 502/429 when busy. "
            "Never fabricates road polylines if Overpass is degraded and no local extract exists."
        ),
        requires_credentials=False,
        stale_after_minutes=10080,
        rate_limit_per_minute=4,
    )

    def is_configured(self) -> tuple[bool, str | None]:
        settings = get_settings()
        local_file = Path(settings.GEOSPATIAL_LOCAL_DATA_DIR) / "osm_roads.geojson"
        if local_file.exists():
            return True, None
        if not settings.ENABLE_EXTERNAL_LIVE_SYNC:
            return False, "ENABLE_EXTERNAL_LIVE_SYNC=false and no local osm_roads.geojson found."
        return True, None

    def _parse_geojson(self, data: dict[str, Any]) -> list[dict[str, Any]]:
        crs_name = (
            data.get("crs", {}).get("properties", {}).get("name")
            if isinstance(data.get("crs"), dict)
            else "EPSG:4326"
        ) or "EPSG:4326"
        features = []
        for idx, feat in enumerate(data.get("features", [])[:150]):
            geom = feat.get("geometry") or {}
            props = feat.get("properties") or {}
            coords = geom.get("coordinates") or []
            if not coords:
                continue
            sample = coords[0] if geom.get("type") == "LineString" else coords[0][0] if geom.get("type") == "MultiLineString" else coords
            if not isinstance(sample, list) or len(sample) < 2:
                continue
            lat, lon = crs_to_wgs84(float(sample[0]), float(sample[1]), crs_name)
            features.append(
                {
                    "dataset_key": "osm_bbmp_roads_drains",
                    "source_feature_id": str(feat.get("id") or props.get("osm_id") or f"geojson_road_{idx}"),
                    "feature_type": "road_segment",
                    "name": props.get("name") or props.get("highway") or f"OSM Road Segment {idx}",
                    "latitude": lat,
                    "longitude": lon,
                    "geometry_type": geom.get("type", "LineString"),
                    "geometry_json": geom,
                    "properties_json": {
                        "highway": props.get("highway", "road"),
                        "surface": props.get("surface"),
                        "lanes": props.get("lanes"),
                    },
                    "source_crs": crs_name,
                }
            )
        return features

    def fetch_and_normalize(self, context: dict[str, Any] | None = None) -> AdapterFetchResult:
        settings = get_settings()
        local_file = Path(settings.GEOSPATIAL_LOCAL_DATA_DIR) / "osm_roads.geojson"
        if local_file.exists():
            data = json.loads(local_file.read_text(encoding="utf-8"))
            feats = self._parse_geojson(data)
            return AdapterFetchResult(
                status=ConnectionStatus.CONNECTED,
                geospatial_features=feats,
                dataset_metadata={
                    "dataset_key": "osm_bbmp_roads_drains",
                    "name": "Bengaluru OSM Road Segments (Local GeoJSON Extract)",
                    "category": "road_network",
                    "original_provider": "OpenStreetMap Contributors",
                    "licence": "ODbL v1.0",
                    "dataset_version": "Local GeoJSON",
                    "geographic_coverage": f"{len(feats)} road segments loaded",
                    "source_crs": "EPSG:4326",
                    "spatial_resolution": "Vector LineString",
                    "missing_data_note": "Official municipal BBMP SWD drain polylines not included in public OSM road extract.",
                    "processing_method": "Local GeoJSON CRS-normalized ingestion",
                    "status": "CONNECTED" if feats else "UNAVAILABLE",
                    "feature_count": len(feats),
                },
                freshness_label=f"Local GeoJSON ({len(feats)} segments)",
            )

        if not settings.ENABLE_EXTERNAL_LIVE_SYNC:
            return AdapterFetchResult(
                status=ConnectionStatus.NOT_CONNECTED,
                error_message="External sync disabled and no local osm_roads.geojson file found.",
                freshness_label="Not Connected",
            )

        client = (context or {}).get("http_client")
        query = '[out:json][timeout:10];way["highway"~"primary|secondary|trunk"](12.915,77.615,12.942,77.685);out geom 25;'
        try:
            resp = request_with_backoff(
                self.metadata.code,
                "POST",
                settings.OSM_OVERPASS_URL,
                data={"data": query},
                rate_limit_per_min=self.metadata.rate_limit_per_minute,
                client=client,
                timeout=12.0,
            )
            if resp.status_code >= 400 or "html" in resp.headers.get("content-type", "").lower():
                return AdapterFetchResult(
                    status=ConnectionStatus.DEGRADED,
                    error_message=f"Overpass server returned HTTP {resp.status_code} (capacity/rate limit).",
                    freshness_label="Overpass Busy / Degraded",
                )
            elements = resp.json().get("elements", [])
            feats = []
            for el in elements:
                geom_pts = el.get("geometry") or []
                if not geom_pts:
                    continue
                mid = geom_pts[len(geom_pts) // 2]
                coords = [[p["lon"], p["lat"]] for p in geom_pts]
                tags = el.get("tags") or {}
                feats.append(
                    {
                        "dataset_key": "osm_bbmp_roads_drains",
                        "source_feature_id": f"osm_way_{el['id']}",
                        "feature_type": "road_segment",
                        "name": tags.get("name") or f"OSM {tags.get('highway', 'road')} ({el['id']})",
                        "latitude": float(mid["lat"]),
                        "longitude": float(mid["lon"]),
                        "geometry_type": "LineString",
                        "geometry_json": {"type": "LineString", "coordinates": coords},
                        "properties_json": tags,
                        "source_crs": "EPSG:4326",
                    }
                )
            return AdapterFetchResult(
                status=ConnectionStatus.CONNECTED if feats else ConnectionStatus.DEGRADED,
                geospatial_features=feats,
                dataset_metadata={
                    "dataset_key": "osm_bbmp_roads_drains",
                    "name": "OpenStreetMap Bengaluru Flood-Corridor Roads",
                    "category": "road_network",
                    "original_provider": "OpenStreetMap Contributors (Overpass API)",
                    "licence": "ODbL v1.0",
                    "dataset_version": "Live Overpass Extract",
                    "geographic_coverage": "Koramangala–Bellandur Corridor Sample",
                    "source_crs": "EPSG:4326",
                    "spatial_resolution": "Vector LineString",
                    "missing_data_note": "Stormwater drain (rajakaluve) network requires municipal BBMP GIS dataset.",
                    "processing_method": "Overpass API QL -> GeoJSON WGS84",
                    "status": "CONNECTED" if feats else "UNAVAILABLE",
                    "feature_count": len(feats),
                },
                freshness_label=f"Live Overpass ({len(feats)} ways)" if feats else "Empty Response",
            )
        except Exception as exc:
            return AdapterFetchResult(
                status=ConnectionStatus.DEGRADED,
                error_message=str(exc),
                freshness_label="Overpass Degraded",
            )
