import json
from pathlib import Path
from typing import Any

from app.core.config import get_settings
from app.integrations.base import AdapterFetchResult, AdapterMetadata, BaseDataAdapter, ConnectionStatus
from app.integrations.health import request_with_backoff
from app.integrations.normalization import crs_to_wgs84


class CriticalFacilitiesAdapter(BaseDataAdapter):
    """
    Critical Infrastructure & Emergency Facilities Adapter (Hospitals, Schools, Fire Stations, Substations).
    Uses OSM Overpass API (ODbL v1.0) or local authorized GeoJSON file (data/geospatial/critical_facilities.geojson).
    """

    metadata = AdapterMetadata(
        code="osm_critical_facilities",
        name="Critical Facilities (Hospitals, Schools & Substations)",
        provider="OpenStreetMap Contributors / Karnataka GIS Boundary",
        category="Critical Infrastructure",
        source_url="https://wiki.openstreetmap.org/wiki/Tag:amenity=hospital",
        api_endpoint="https://overpass-api.de/api/interpreter",
        licence="ODbL v1.0 (OSM) / Institutional GIS Licence (if mounted)",
        access_method="Overpass API + Authorized GeoJSON Drop-in",
        coverage_area="Bengaluru Emergency Corridors",
        update_frequency="Weekly",
        honesty_disclosure=(
            "Restricted Karnataka Health/BESCOM asset registries are NOT connected. "
            "Public OSM amenity nodes only load when Overpass responds cleanly or a local extract is mounted."
        ),
        requires_credentials=False,
        rate_limit_per_minute=4,
        stale_after_minutes=10080,
    )

    def is_configured(self) -> tuple[bool, str | None]:
        settings = get_settings()
        local_file = Path(settings.GEOSPATIAL_LOCAL_DATA_DIR) / "critical_facilities.geojson"
        if local_file.exists():
            return True, None
        return settings.ENABLE_EXTERNAL_LIVE_SYNC, None if settings.ENABLE_EXTERNAL_LIVE_SYNC else "Disabled"

    def fetch_and_normalize(self, context: dict[str, Any] | None = None) -> AdapterFetchResult:
        settings = get_settings()
        local_file = Path(settings.GEOSPATIAL_LOCAL_DATA_DIR) / "critical_facilities.geojson"
        if local_file.exists():
            data = json.loads(local_file.read_text(encoding="utf-8"))
            crs_name = (
                data.get("crs", {}).get("properties", {}).get("name")
                if isinstance(data.get("crs"), dict)
                else "EPSG:4326"
            ) or "EPSG:4326"
            feats = []
            for idx, feat in enumerate(data.get("features", [])[:150]):
                geom = feat.get("geometry") or {}
                coords = geom.get("coordinates") or []
                props = feat.get("properties") or {}
                if len(coords) < 2:
                    continue
                lat, lon = crs_to_wgs84(float(coords[0]), float(coords[1]), crs_name)
                feats.append(
                    {
                        "dataset_key": "karnataka_critical_facilities",
                        "source_feature_id": str(feat.get("id") or f"fac_{idx}"),
                        "feature_type": props.get("facility_type", "critical_facility"),
                        "name": props.get("name", f"Facility {idx}"),
                        "latitude": lat,
                        "longitude": lon,
                        "geometry_type": "Point",
                        "geometry_json": {"type": "Point", "coordinates": [lon, lat]},
                        "properties_json": props,
                        "source_crs": crs_name,
                    }
                )
            return AdapterFetchResult(
                status=ConnectionStatus.CONNECTED if feats else ConnectionStatus.DEGRADED,
                geospatial_features=feats,
                dataset_metadata={
                    "dataset_key": "karnataka_critical_facilities",
                    "name": "Critical Facilities Layer (Local GeoJSON)",
                    "category": "critical_facility",
                    "original_provider": "Mounted GeoJSON Extract",
                    "licence": "ODbL v1.0 / Authorized Local Extract",
                    "dataset_version": "Local File",
                    "geographic_coverage": f"{len(feats)} facilities loaded",
                    "source_crs": crs_name,
                    "spatial_resolution": "Point",
                    "missing_data_note": "Substation voltage capacities omitted for security.",
                    "processing_method": "Local GeoJSON normalized to WGS84",
                    "status": "CONNECTED" if feats else "UNAVAILABLE",
                    "feature_count": len(feats),
                },
                freshness_label=f"Local File ({len(feats)} facilities)",
            )

        if not settings.ENABLE_EXTERNAL_LIVE_SYNC:
            return AdapterFetchResult(
                status=ConnectionStatus.NOT_CONNECTED,
                error_message="External sync disabled and no local critical_facilities.geojson present.",
                freshness_label="Not Connected",
            )

        client = (context or {}).get("http_client")
        query = '[out:json][timeout:10];(node["amenity"~"hospital|school|fire_station"](12.91,77.61,12.95,77.68);way["amenity"="hospital"](12.91,77.61,12.95,77.68););out center 25;'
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
                    error_message=f"Overpass server returned HTTP {resp.status_code}.",
                    freshness_label="Overpass Degraded",
                )
            elements = resp.json().get("elements", [])
            feats = []
            for el in elements:
                center = el.get("center") or el
                if "lat" not in center or "lon" not in center:
                    continue
                tags = el.get("tags") or {}
                feats.append(
                    {
                        "dataset_key": "karnataka_critical_facilities",
                        "source_feature_id": f"osm_fac_{el['id']}",
                        "feature_type": tags.get("amenity", "critical_facility"),
                        "name": tags.get("name") or f"{tags.get('amenity', 'Facility').title()} ({el['id']})",
                        "latitude": float(center["lat"]),
                        "longitude": float(center["lon"]),
                        "geometry_type": "Point",
                        "geometry_json": {"type": "Point", "coordinates": [float(center["lon"]), float(center["lat"])]},
                        "properties_json": {"amenity": tags.get("amenity")},
                        "source_crs": "EPSG:4326",
                    }
                )
            return AdapterFetchResult(
                status=ConnectionStatus.CONNECTED if feats else ConnectionStatus.DEGRADED,
                geospatial_features=feats,
                dataset_metadata={
                    "dataset_key": "karnataka_critical_facilities",
                    "name": "OSM Public Emergency Facilities Sample",
                    "category": "critical_facility",
                    "original_provider": "OpenStreetMap Contributors (Overpass API)",
                    "licence": "ODbL v1.0",
                    "dataset_version": "Live Overpass Extract",
                    "geographic_coverage": "Koramangala–Bellandur Emergency Nodes",
                    "source_crs": "EPSG:4326",
                    "spatial_resolution": "Point",
                    "missing_data_note": "State health/BESCOM private registries remain disconnected.",
                    "processing_method": "Overpass API center extraction",
                    "status": "CONNECTED" if feats else "UNAVAILABLE",
                    "feature_count": len(feats),
                },
                freshness_label=f"Live Overpass ({len(feats)} facilities)",
            )
        except Exception as exc:
            return AdapterFetchResult(
                status=ConnectionStatus.DEGRADED,
                error_message=str(exc),
                freshness_label="Overpass Degraded",
            )
