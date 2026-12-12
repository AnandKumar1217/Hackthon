"""
STAC 1.0.0 Catalog/Item Parser & Serializer + Binary GeoTIFF / Cloud Optimized GeoTIFF (COG) IFD Inspector.
Never invents satellite water depths or unverified download binaries.
"""
from datetime import datetime, timezone
import struct
from typing import Any

from sqlalchemy import desc, select
from sqlalchemy.orm import Session

from app.models import NormalizedObservation


def build_stac_catalog_from_observations(db: Session, *, limit: int = 20) -> dict[str, Any]:
    """Serialize persisted Copernicus CDSE catalog metadata rows as an interoperable STAC 1.0.0 Catalog + Items."""
    rows = db.scalars(
        select(NormalizedObservation)
        .where(NormalizedObservation.observation_kind == "catalog_metadata")
        .order_by(desc(NormalizedObservation.observation_time))
        .limit(limit)
    ).all()

    items: list[dict[str, Any]] = []
    for o in rows:
        prov = o.provenance_json or {}
        raw = o.raw_payload_json or {}
        obs_ts = o.observation_time if o.observation_time.tzinfo else o.observation_time.replace(tzinfo=timezone.utc)
        mission = prov.get("mission") or ("Sentinel-1 SAR" if "S1" in str(prov.get("product_name", "")) else "Sentinel-2 Optical")
        items.append(
            {
                "stac_version": "1.0.0",
                "stac_extensions": ["https://stac-extensions.github.io/projection/v1.1.0/schema.json"],
                "type": "Feature",
                "id": o.source_observation_id,
                "bbox": [77.45, 12.82, 77.78, 13.14],
                "geometry": {
                    "type": "Polygon",
                    "coordinates": [[[77.45, 12.82], [77.78, 12.82], [77.78, 13.14], [77.45, 13.14], [77.45, 12.82]]],
                },
                "properties": {
                    "datetime": obs_ts.isoformat(),
                    "platform": mission,
                    "proj:epsg": 4326,
                    "gsd": 10.0,
                    "licence": prov.get("licence", "Copernicus Open Data Licence"),
                    "floodguard:product_name": prov.get("product_name", o.location_name),
                    "floodguard:raster_download_ready": bool(prov.get("raster_download_ready", False)),
                    "floodguard:disclosure": "Metadata-only scene record; raw raster pixels require authenticated CDSE credentials.",
                },
                "assets": {
                    "metadata_source": {
                        "href": o.raw_source_ref or "https://catalogue.dataspace.copernicus.eu/odata/v1/Products",
                        "type": "application/json",
                        "roles": ["metadata"],
                        "file:size_mb": o.value,
                    }
                },
                "links": [],
            }
        )

    return {
        "stac_version": "1.0.0",
        "type": "Catalog",
        "id": "floodguard-bengaluru-eo-catalog",
        "title": "FLOODGUARD Bengaluru Satellite & Raster Metadata Catalog",
        "description": (
            "STAC 1.0.0 Catalog exposing verified Copernicus Sentinel-1/2 scene acquisition metadata and licence provenance. "
            "Raster scene metadata does NOT represent real-time street-level inundation."
        ),
        "conformsTo": ["https://api.stacspec.org/v1.0.0/core", "https://api.stacspec.org/v1.0.0/item-search"],
        "item_count": len(items),
        "items": items,
    }


def validate_stac_item(payload: dict[str, Any]) -> dict[str, Any]:
    """Validate an incoming external STAC 1.0.0 Item schema before metadata registration."""
    stac_ver = str(payload.get("stac_version", ""))
    if not stac_ver.startswith("1."):
        raise ValueError(f"Unsupported or missing STAC version '{stac_ver}' (expected 1.0.x).")
    if payload.get("type") != "Feature":
        raise ValueError("STAC Item 'type' must equal 'Feature'.")
    item_id = str(payload.get("id") or "").strip()
    if not item_id:
        raise ValueError("STAC Item missing 'id'.")
    bbox = payload.get("bbox")
    if not isinstance(bbox, list) or len(bbox) not in (4, 6):
        raise ValueError("STAC Item missing valid 4-element or 6-element 'bbox'.")
    if not (-180.0 <= float(bbox[0]) <= 180.0 and -90.0 <= float(bbox[1]) <= 90.0):
        raise ValueError(f"STAC Item bbox outside WGS84 coordinates: {bbox}.")
    props = payload.get("properties")
    if not isinstance(props, dict) or not props.get("datetime"):
        raise ValueError("STAC Item properties must include ISO-8601 'datetime'.")
    datetime.fromisoformat(str(props["datetime"]).replace("Z", "+00:00"))
    assets = payload.get("assets")
    if not isinstance(assets, dict) or not assets:
        raise ValueError("STAC Item must define at least one asset inside 'assets'.")

    return {
        "valid": True,
        "id": item_id,
        "stac_version": stac_ver,
        "datetime": props["datetime"],
        "bbox": bbox,
        "proj_epsg": props.get("proj:epsg", "UNSPECIFIED"),
        "gsd_meters": props.get("gsd", "UNSPECIFIED"),
        "asset_keys": list(assets.keys()),
    }


# TIFF IFD Tag Constants (Baseline TIFF + GeoTIFF + COG tiling)
_TAG_WIDTH = 256
_TAG_LENGTH = 257
_TAG_BITS_PER_SAMPLE = 258
_TAG_COMPRESSION = 259
_TAG_TILE_WIDTH = 322
_TAG_TILE_LENGTH = 323
_TAG_MODEL_PIXEL_SCALE = 33550
_TAG_MODEL_TIEPOINT = 33922
_TAG_GEO_KEY_DIRECTORY = 34735


def inspect_geotiff_or_cog_bytes(raw_bytes: bytes) -> dict[str, Any]:
    """
    Parse binary TIFF / GeoTIFF / Cloud Optimized GeoTIFF (COG) IFD0 tags without GDAL.
    Verifies TIFF endianness magic, image dimensions, GeoTIFF georeferencing tags, and internal tiling.
    """
    if len(raw_bytes) < 16:
        raise ValueError("File too small to be a TIFF / GeoTIFF header (<16 bytes).")
    magic = raw_bytes[:4]
    if magic == b"II\x2a\x00":
        endian = "<"
    elif magic == b"MM\x00\x2a":
        endian = ">"
    elif magic[:2] in {b"II", b"MM"} and magic[2:4] in {b"\x2b\x00", b"\x00\x2b"}:
        raise ValueError("BigTIFF (version 43) requires streaming reader; standard ClassicTIFF supported here.")
    else:
        raise ValueError("Invalid TIFF header magic bytes (expected 'II*\\x00' or 'MM\\x00*').")

    ifd_offset = struct.unpack(f"{endian}I", raw_bytes[4:8])[0]
    if ifd_offset + 2 > len(raw_bytes):
        raise ValueError("Corrupted TIFF IFD0 offset beyond EOF.")

    num_entries = struct.unpack(f"{endian}H", raw_bytes[ifd_offset : ifd_offset + 2])[0]
    pos = ifd_offset + 2
    tags_found: dict[int, tuple[int, int, int]] = {}
    for _ in range(num_entries):
        if pos + 12 > len(raw_bytes):
            raise ValueError("Truncated TIFF IFD tag entry.")
        tag_id, dtype, count, value_or_offset = struct.unpack(f"{endian}HHII", raw_bytes[pos : pos + 12])
        tags_found[tag_id] = (dtype, count, value_or_offset)
        pos += 12

    def _scalar(tid: int) -> int | None:
        info = tags_found.get(tid)
        if not info:
            return None
        dtype, _, val = info
        if dtype == 3 and endian == "<":
            return val & 0xFFFF
        return val

    width = _scalar(_TAG_WIDTH)
    height = _scalar(_TAG_LENGTH)
    tile_w = _scalar(_TAG_TILE_WIDTH)
    tile_h = _scalar(_TAG_TILE_LENGTH)
    has_pixel_scale = _TAG_MODEL_PIXEL_SCALE in tags_found
    has_tiepoint = _TAG_MODEL_TIEPOINT in tags_found
    has_geokey = _TAG_GEO_KEY_DIRECTORY in tags_found
    is_geotiff = has_geokey and (has_pixel_scale or has_tiepoint)
    is_cog_tiled = bool(tile_w and tile_h)

    return {
        "valid_tiff": True,
        "byte_order": "little-endian (II)" if endian == "<" else "big-endian (MM)",
        "width_px": width,
        "height_px": height,
        "bits_per_sample": _scalar(_TAG_BITS_PER_SAMPLE),
        "compression_code": _scalar(_TAG_COMPRESSION),
        "tile_width_px": tile_w,
        "tile_height_px": tile_h,
        "is_geotiff": is_geotiff,
        "has_geokey_directory_34735": has_geokey,
        "has_pixel_scale_33550": has_pixel_scale,
        "has_tiepoint_33922": has_tiepoint,
        "is_internally_tiled_cog_layout": is_cog_tiled,
        "disclosure": (
            "Valid GeoTIFF internal COG tiling layout verified."
            if (is_geotiff and is_cog_tiled)
            else "Valid TIFF/GeoTIFF header; missing internal TileWidth/TileLength tags typical of Cloud Optimized GeoTIFF."
        ),
    }
