import json
from pathlib import Path
from typing import Any

from app.core.config import get_settings
from app.integrations.base import AdapterFetchResult, AdapterMetadata, BaseDataAdapter, ConnectionStatus
from app.integrations.normalization import crs_to_wgs84


class WardBoundaryAdapter(BaseDataAdapter):
    """
    BBMP / Greater Bengaluru Authority Ward Boundary Polygons Adapter.
    Investigation: OpenCity (data.opencity.in) hosts BBMP 243-ward & GBA 369-ward GeoJSONs
    under CC BY 4.0 / CC0 / ODbL-1.0, but live automated CKAN queries are Cloudflare-protected (HTTP 403).
    Never bypasses anti-bot gates; ingests authorized local GeoJSON bundle at
    data/geospatial/bbmp_wards.geojson when supplied, or explicitly reports centroid-only baseline.
    """

    metadata = AdapterMetadata(
        code="opencity_bbmp_wards",
        name="BBMP Ward Boundary Polygons (OpenCity / Civic GIS)",
        provider="OpenCity (CivicDataLab & Oorvani Foundation) / BBMP",
        category="Administrative Boundaries",
        source_url="https://data.opencity.in/",
        api_endpoint="https://data.opencity.in/api/3/action/package_search",
        licence="CC BY 4.0 / CC0 / ODbL-1.0 (dataset dependent)",
        access_method="Local Downloaded GeoJSON Bundle (Portal bot-gated via Cloudflare)",
        coverage_area="BBMP Bengaluru Wards (243 / 369 Delimitation)",
        update_frequency="Static municipal delimitation release",
        honesty_disclosure=(
            "Automated requests to data.opencity.in are blocked by Cloudflare anti-bot protection (HTTP 403). "
            "No scraping/bypass attempted. Place verified GeoJSON at data/geospatial/bbmp_wards.geojson to enable polygon containment; "
            "otherwise uses ward centroid Voronoi fallback."
        ),
        requires_credentials=False,
    )

    def is_configured(self) -> tuple[bool, str | None]:
        settings = get_settings()
        local_file = Path(settings.GEOSPATIAL_LOCAL_DATA_DIR) / "bbmp_wards.geojson"
        if local_file.exists():
            return True, None
        return False, "No local bbmp_wards.geojson mounted; OpenCity portal automated CKAN access is Cloudflare-gated (HTTP 403)."

    def fetch_and_normalize(self, context: dict[str, Any] | None = None) -> AdapterFetchResult:
        settings = get_settings()
        local_file = Path(settings.GEOSPATIAL_LOCAL_DATA_DIR) / "bbmp_wards.geojson"
        if not local_file.exists():
            _, reason = self.is_configured()
            return AdapterFetchResult(
                status=ConnectionStatus.NOT_CONNECTED,
                error_message=reason,
                freshness_label="Centroids Only (Polygon GeoJSON Unavailable)",
            )

        data = json.loads(local_file.read_text(encoding="utf-8"))
        crs_name = (
            data.get("crs", {}).get("properties", {}).get("name")
            if isinstance(data.get("crs"), dict)
            else "EPSG:4326"
        ) or "EPSG:4326"

        feats = []
        for idx, feat in enumerate(data.get("features", [])):
            geom = feat.get("geometry") or {}
            props = feat.get("properties") or {}
            coords = geom.get("coordinates") or []
            if not coords:
                continue
            gtype = geom.get("type")
            ring = None
            if gtype == "Polygon" and isinstance(coords[0], list):
                ring = coords[0]
            elif gtype == "MultiPolygon" and isinstance(coords[0], list) and coords[0] and isinstance(coords[0][0], list):
                ring = coords[0][0]
            if not ring:
                continue
            pts = [pt for pt in ring if isinstance(pt, (list, tuple)) and len(pt) >= 2]
            if not pts:
                continue
            avg_x = sum(pt[0] for pt in pts) / len(pts)
            avg_y = sum(pt[1] for pt in pts) / len(pts)
            lat, lon = crs_to_wgs84(float(avg_x), float(avg_y), crs_name)
            feats.append(
                {
                    "dataset_key": "bbmp_ward_boundaries",
                    "source_feature_id": str(props.get("ward_no") or props.get("KGISWardNo") or f"ward_poly_{idx}"),
                    "feature_type": "ward_boundary",
                    "name": props.get("ward_name") or props.get("KGISWardName") or f"Ward {idx}",
                    "latitude": lat,
                    "longitude": lon,
                    "geometry_type": geom.get("type", "Polygon"),
                    "geometry_json": geom,
                    "properties_json": props,
                    "source_crs": crs_name,
                }
            )
        return AdapterFetchResult(
            status=ConnectionStatus.CONNECTED if feats else ConnectionStatus.DEGRADED,
            geospatial_features=feats,
            dataset_metadata={
                "dataset_key": "bbmp_ward_boundaries",
                "name": "BBMP Ward Boundary Polygons",
                "category": "ward_boundary",
                "original_provider": "OpenCity / BBMP Open GIS",
                "licence": "CC BY 4.0 / ODbL-1.0",
                "dataset_version": "Mounted Local GeoJSON",
                "geographic_coverage": f"{len(feats)} ward polygons",
                "source_crs": crs_name,
                "spatial_resolution": "Vector Polygon",
                "missing_data_note": "",
                "processing_method": "Local GeoJSON CRS normalization to WGS84",
                "status": "CONNECTED" if feats else "UNAVAILABLE",
                "feature_count": len(feats),
            },
            freshness_label=f"Loaded ({len(feats)} polygons)",
        )
