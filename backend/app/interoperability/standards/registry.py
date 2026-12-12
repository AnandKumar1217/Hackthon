"""Authoritative registry of geospatial & emergency exchange standards supported by FLOODGUARD."""
from dataclasses import asdict, dataclass


@dataclass(frozen=True)
class StandardSpec:
    code: str
    name: str
    organization: str
    version: str
    domain: str
    support_level: str  # IMPLEMENTED | METADATA_ONLY | PARTIAL | DEFERRED
    endpoint_or_module: str
    conformance_claim_disclosure: str
    notes: str


STANDARDS_CATALOG: tuple[StandardSpec, ...] = (
    StandardSpec(
        code="GEOJSON",
        name="GeoJSON",
        organization="IETF",
        version="RFC 7946",
        domain="Vector & Feature Exchange",
        support_level="IMPLEMENTED",
        endpoint_or_module="/api/v1/interoperability/vectors/export & /vectors/import",
        conformance_claim_disclosure="Tested in FLOODGUARD conformance suite (Point, LineString, Polygon, MultiPolygon, [lon, lat] WGS84 axis order).",
        notes="Defaults to EPSG:4326 / OGC:CRS84 with foreign-member source CRS provenance metadata.",
    ),
    StandardSpec(
        code="OGC_API_FEATURES",
        name="OGC API - Features (Part 1 Core & Part 2 CRS)",
        organization="OGC",
        version="1.0.1",
        domain="Vector & Feature Exchange",
        support_level="IMPLEMENTED",
        endpoint_or_module="/api/v1/interoperability/ogc",
        conformance_claim_disclosure="Self-tested core landing, conformance, collections, bbox/datetime filtering, pagination & CRS=EPSG:32643/4326; formal OGC CITE teamengine certification NOT claimed.",
        notes="Exposes Bengaluru wards, public-safe incidents, historical hotspots, and OSM/drain extracts.",
    ),
    StandardSpec(
        code="GEOPACKAGE",
        name="OGC GeoPackage",
        organization="OGC",
        version="1.2.1 / 1.3",
        domain="Vector Container Import/Export",
        support_level="IMPLEMENTED",
        endpoint_or_module="/api/v1/interoperability/geopackage/export & /geopackage/import",
        conformance_claim_disclosure="Pure-Python SQLite + WKB implementation supporting Point/Polygon/LineString tables and required gpkg_spatial_ref_sys/gpkg_contents/gpkg_geometry_columns metadata.",
        notes="Raster tile pyramids and GeoPackage extensions beyond Core Vector are deferred.",
    ),
    StandardSpec(
        code="WFS_2_0",
        name="OGC Web Feature Service (WFS) Bridge",
        organization="OGC",
        version="2.0.2",
        domain="Legacy Municipal GIS Compatibility",
        support_level="PARTIAL",
        endpoint_or_module="/api/v1/interoperability/ows/capabilities?service=WFS",
        conformance_claim_disclosure="GetCapabilities XML/JSON + GeoJSON GetFeature gateway implemented; GML 3.2 XML encoder deferred (recommends OGC API Features / GeoJSON).",
        notes="Bridges legacy municipal GIS consumers without duplicating spatial stores.",
    ),
    StandardSpec(
        code="WMS_WMTS",
        name="OGC WMS 1.3.0 & WMTS 1.0.0 Service Abstraction",
        organization="OGC",
        version="WMS 1.3.0 / WMTS 1.0.0",
        domain="Map Services",
        support_level="METADATA_ONLY",
        endpoint_or_module="/api/v1/interoperability/ows/capabilities?service=WMS|WMTS",
        conformance_claim_disclosure="Publishes truthful GetCapabilities descriptors & WebMercatorQuad TileMatrixSet metadata without rendering server-side raster map tiles.",
        notes="Client 2D/3D canvas and vector layers bind directly to OGC API Features & GeoJSON endpoints.",
    ),
    StandardSpec(
        code="STAC",
        name="SpatioTemporal Asset Catalog (STAC)",
        organization="Radiant Earth / STAC Spec",
        version="1.0.0",
        domain="Raster & Satellite Catalogs",
        support_level="IMPLEMENTED",
        endpoint_or_module="/api/v1/interoperability/stac/catalog & /stac/validate",
        conformance_claim_disclosure="Validates and exports STAC 1.0.0 Catalog & Item schemas with eo/proj/sar metadata fields over CDSE Sentinel catalog records.",
        notes="Never fabricates satellite flood water masks when binary downloads lack OAuth2 CDSE credentials.",
    ),
    StandardSpec(
        code="COG",
        name="Cloud Optimized GeoTIFF (COG) Metadata Validator",
        organization="OGC / GeoTIFF",
        version="1.1",
        domain="Raster Inspection",
        support_level="IMPLEMENTED",
        endpoint_or_module="/api/v1/interoperability/cog/inspect",
        conformance_claim_disclosure="Parses binary TIFF/GeoTIFF IFD headers, ModelPixelScale(33550), ModelTiepoint(33922), GeoKeyDirectory(34735), and TileWidth/TileLength tags locally.",
        notes="Does not stream external cloud rasters without authorized credentials.",
    ),
    StandardSpec(
        code="SENSORTHINGS",
        name="OGC SensorThings API",
        organization="OGC",
        version="1.1",
        domain="Sensor & Observation Exchange",
        support_level="IMPLEMENTED",
        endpoint_or_module="/api/v1/interoperability/sensorthings/Things & /Observations",
        conformance_claim_disclosure="Implements Things, Datastreams, ObservedProperties, Sensors, and Observations schema mapping over PostgreSQL NormalizedObservation.",
        notes="Live KSNDMC & physical municipal SWD sensor feeds remain NOT_CONNECTED unless configured.",
    ),
    StandardSpec(
        code="CAP_1_2",
        name="OASIS Common Alerting Protocol (CAP)",
        organization="OASIS",
        version="1.2",
        domain="Emergency Alert Exchange",
        support_level="IMPLEMENTED",
        endpoint_or_module="/api/v1/interoperability/alerts/cap",
        conformance_claim_disclosure="Generates & validates entity-safe CAP v1.2 XML/JSON alerts strictly scoped as Test/Exercise/Internal coordination — NEVER mimics official IMD/NDMA/KSNDMC statutory broadcasts.",
        notes="All XML parsing explicitly blocks external DOCTYPE / entity resolution (XXE protection).",
    ),
)


def list_standards_catalog() -> list[dict]:
    return [asdict(s) for s in STANDARDS_CATALOG]
