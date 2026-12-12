from datetime import datetime, timezone

from sqlalchemy import select
from sqlalchemy.orm import Session

from app.integrations.base import BaseDataAdapter, ConnectionStatus
from app.integrations.geospatial.critical_facilities import CriticalFacilitiesAdapter
from app.integrations.geospatial.elevation import CopernicusElevationAdapter
from app.integrations.geospatial.osm import OSMOverpassAdapter
from app.integrations.geospatial.population import WorldPopDatasetAdapter
from app.integrations.geospatial.ward_boundaries import WardBoundaryAdapter
from app.integrations.rainfall.gauge_adapter import VarunamitraGaugeAdapter
from app.integrations.rainfall.ksndmc import KSNDMCAdapter
from app.integrations.satellite.sentinel import SentinelCatalogAdapter
from app.integrations.sensors.sensor_adapter import SensorFrameworkAdapter
from app.integrations.weather.imd import IMDWeatherAdapter
from app.integrations.weather.provider_adapters import OpenMeteoWeatherAdapter
from app.models import DataSource, GeospatialDataset

ADAPTERS: dict[str, BaseDataAdapter] = {
    a.metadata.code: a
    for a in [
        OpenMeteoWeatherAdapter(),
        CopernicusElevationAdapter(),
        SentinelCatalogAdapter(),
        OSMOverpassAdapter(),
        CriticalFacilitiesAdapter(),
        WardBoundaryAdapter(),
        IMDWeatherAdapter(),
        KSNDMCAdapter(),
        VarunamitraGaugeAdapter(),
        WorldPopDatasetAdapter(),
        SensorFrameworkAdapter(),
    ]
}


DEFAULT_GEOSPATIAL_DATASETS = [
    {
        "dataset_key": "fg_bengaluru_wards_demo",
        "name": "Bengaluru Ward Centroids & Vulnerability Baseline",
        "category": "ward_boundary",
        "original_provider": "FLOODGUARD Demo Seed (derived from BBMP ward list)",
        "licence": "Internal Demonstration Only",
        "dataset_version": "v1.0-seed",
        "geographic_coverage": "10 core Bengaluru flood-prone wards (centroids)",
        "source_crs": "EPSG:4326",
        "spatial_resolution": "Ward centroid point",
        "missing_data_note": "Official BBMP 243/369 polygon boundaries require bbmp_wards.geojson extract.",
        "processing_method": "Normalized WGS84 centroids",
        "status": "DEMO_ONLY",
        "feature_count": 10,
    },
    {
        "dataset_key": "bbmp_ward_boundaries",
        "name": "BBMP Ward Boundary Polygons (OpenCity / Civic GIS)",
        "category": "ward_boundary",
        "original_provider": "OpenCity (CivicDataLab & Oorvani) / BBMP",
        "licence": "CC BY 4.0 / ODbL-1.0",
        "dataset_version": "Unavailable locally",
        "geographic_coverage": "Unavailable (Cloudflare 403 on CKAN API)",
        "source_crs": "EPSG:4326",
        "spatial_resolution": "Polygon",
        "missing_data_note": "No polygon vertices mounted; point-in-ward falls back transparently to nearest ward centroid.",
        "processing_method": "Awaiting authorized GeoJSON bundle",
        "status": "NOT_CONNECTED",
        "feature_count": 0,
    },
    {
        "dataset_key": "osm_bbmp_roads_drains",
        "name": "Bengaluru Road Network & Stormwater Drains (OSM / BBMP)",
        "category": "road_network",
        "original_provider": "OpenStreetMap Contributors (ODbL) / BBMP SWD",
        "licence": "ODbL v1.0 (OSM) / Municipal Permission Required (SWD)",
        "dataset_version": "Pending sync",
        "geographic_coverage": "Pending Overpass sync or local GeoJSON",
        "source_crs": "EPSG:4326",
        "spatial_resolution": "Vector LineString",
        "missing_data_note": "BBMP official rajakaluve drain polylines remain disconnected.",
        "processing_method": "Overpass API QL -> GeoJSON WGS84",
        "status": "NOT_CONNECTED",
        "feature_count": 0,
    },
    {
        "dataset_key": "karnataka_critical_facilities",
        "name": "Critical Facilities (Hospitals, Schools & Fire Stations)",
        "category": "critical_facility",
        "original_provider": "OpenStreetMap / Karnataka GIS",
        "licence": "ODbL v1.0 (OSM) / Restricted State GIS",
        "dataset_version": "Pending sync",
        "geographic_coverage": "Pending sync",
        "source_crs": "EPSG:4326",
        "spatial_resolution": "Point",
        "missing_data_note": "Protected electrical substation registries not connected.",
        "processing_method": "Overpass amenity node filter -> WGS84",
        "status": "NOT_CONNECTED",
        "feature_count": 0,
    },
    {
        "dataset_key": "copernicus_dem_glo90",
        "name": "Copernicus GLO-90 Digital Elevation Model",
        "category": "elevation",
        "original_provider": "ESA Copernicus via Open-Meteo Elevation API",
        "licence": "CC BY 4.0 / Copernicus DEM",
        "dataset_version": "GLO-90",
        "geographic_coverage": "Bengaluru DEM reference grid (90m)",
        "source_crs": "EPSG:4326",
        "spatial_resolution": "90m raster point sampling",
        "missing_data_note": "90m grid cannot resolve curb heights.",
        "processing_method": "REST elevation query",
        "status": "NOT_CONNECTED",
        "feature_count": 0,
    },
    {
        "dataset_key": "worldpop_ghsl_population",
        "name": "WorldPop / GHSL 100m Population Grid",
        "category": "population",
        "original_provider": "WorldPop / European Commission JRC",
        "licence": "CC BY 4.0",
        "dataset_version": "Not installed",
        "geographic_coverage": "Unavailable locally",
        "source_crs": "EPSG:4326",
        "spatial_resolution": "100m grid",
        "missing_data_note": "Exposure uses coarse synthetic ward bands until GeoTIFF mounted.",
        "processing_method": "Awaiting local dataset extract",
        "status": "NOT_CONNECTED",
        "feature_count": 0,
    },
]


def ensure_phase4_registry_seeded(db: Session) -> None:
    """Idempotently register all Phase 4 DataSource adapters and GeospatialDatasets."""
    now = datetime.now(timezone.utc)
    for code, adapter in ADAPTERS.items():
        meta = adapter.metadata
        existing = db.scalar(select(DataSource).where(DataSource.code == code))
        configured, reason = adapter.is_configured()
        default_state = ConnectionStatus.NOT_CONNECTED.value if not configured else (
            ConnectionStatus.NOT_CONNECTED.value if meta.requires_credentials else "NOT_SYNCED_YET"
        )
        if existing is None:
            row = DataSource(
                code=meta.code,
                name=meta.name,
                provider=meta.provider,
                category=meta.category,
                source_url=meta.source_url,
                api_endpoint=meta.api_endpoint,
                licence=meta.licence,
                access_method=meta.access_method,
                coverage_area=meta.coverage_area,
                update_frequency=meta.update_frequency,
                connection_state=ConnectionStatus.NOT_CONNECTED.value if not configured else ConnectionStatus.STALE.value,
                last_sync_label="Not Synced Yet" if configured else "Not Connected",
                data_freshness="Awaiting initial sync" if configured else (reason or "Not Connected"),
                coverage_note=meta.coverage_area,
                honesty_disclosure=meta.honesty_disclosure,
                error_details=reason if not configured else None,
                is_enabled=meta.is_enabled,
                provenance_meta={
                    "requires_credentials": meta.requires_credentials,
                    "stale_after_minutes": meta.stale_after_minutes,
                    "rate_limit_per_minute": meta.rate_limit_per_minute,
                    "initialized_at": now.isoformat(),
                },
            )
            db.add(row)
        else:
            existing.source_url = meta.source_url
            existing.api_endpoint = meta.api_endpoint
            existing.licence = meta.licence
            existing.access_method = meta.access_method
            existing.coverage_area = meta.coverage_area
            existing.update_frequency = meta.update_frequency
            existing.honesty_disclosure = meta.honesty_disclosure

    # Cleanly remove legacy Phase 1/2 placeholder duplicates replaced by rich Phase 4 adapters
    for old_code in ("ds-ksndmc", "ds-imd", "ds-iot", "bbmp_sahaya", "crowdsourced_reports"):
        old_row = db.scalar(select(DataSource).where(DataSource.code == old_code))
        if old_row:
            db.delete(old_row)

    for ds_code, ds_state, ds_licence, ds_method in [
        ("ds-citizen", ConnectionStatus.DEMO_ONLY.value, "Internal Platform Data", "PostgreSQL + Citizen API"),
        ("ds-cctv", ConnectionStatus.NOT_CONNECTED.value, "Municipal Camera Feed Access Required", "Not Connected"),
    ]:
        leg = db.scalar(select(DataSource).where(DataSource.code == ds_code))
        if leg:
            leg.connection_state = ds_state
            leg.licence = ds_licence
            leg.access_method = ds_method

    for ds in DEFAULT_GEOSPATIAL_DATASETS:
        existing_ds = db.scalar(select(GeospatialDataset).where(GeospatialDataset.dataset_key == ds["dataset_key"]))
        if existing_ds is None:
            db.add(GeospatialDataset(**ds, last_updated=now))

    db.commit()
