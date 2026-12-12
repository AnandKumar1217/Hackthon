"""
Pure-Python OGC GeoPackage (1.2 / 1.3) Vector Container Reader & Writer.
Uses Python stdlib sqlite3 + struct without heavy native GDAL dependencies.
Implements mandatory gpkg_spatial_ref_sys, gpkg_contents, gpkg_geometry_columns,
and OGC GeoPackage Binary Geometry (GP header + WKB) encoding/decoding for
Point, LineString, and Polygon geometries.
"""
from datetime import datetime, timezone
import json
import sqlite3
import struct
import tempfile
from pathlib import Path
from typing import Any

from app.interoperability.validators.geometry import validate_and_normalize_geometry


def _encode_wkb_point(lon: float, lat: float) -> bytes:
    return struct.pack("<BIdd", 1, 1, float(lon), float(lat))


def _encode_wkb_linestring(coords: list[list[float]]) -> bytes:
    buf = bytearray(struct.pack("<BII", 1, 2, len(coords)))
    for pt in coords:
        buf.extend(struct.pack("<dd", float(pt[0]), float(pt[1])))
    return bytes(buf)


def _encode_wkb_polygon(rings: list[list[list[float]]]) -> bytes:
    buf = bytearray(struct.pack("<BII", 1, 3, len(rings)))
    for ring in rings:
        buf.extend(struct.pack("<I", len(ring)))
        for pt in ring:
            buf.extend(struct.pack("<dd", float(pt[0]), float(pt[1])))
    return bytes(buf)


def encode_gpkg_geometry(geom: dict[str, Any], srid: int = 4326) -> bytes:
    """Encode GeoJSON Point/LineString/Polygon into OGC GeoPackageBinary (magic 'GP' + WKB)."""
    gtype = geom.get("type")
    coords = geom.get("coordinates")
    if gtype == "Point":
        wkb = _encode_wkb_point(coords[0], coords[1])
    elif gtype == "LineString":
        wkb = _encode_wkb_linestring(coords)
    elif gtype == "Polygon":
        wkb = _encode_wkb_polygon(coords)
    else:
        raise ValueError(f"GeoPackage export supports Point, LineString, Polygon cleanly; got {gtype}.")
    # Standard GeoPackageBinaryHeader: magic='GP', version=0, flags=0x01 (little-endian, no envelope), srs_id=srid
    header = struct.pack("<2sBBI", b"GP", 0, 1, srid)
    return header + wkb


def decode_gpkg_geometry(blob: bytes) -> tuple[dict[str, Any], int]:
    """Decode OGC GeoPackageBinary BLOB back into (GeoJSON geometry dict, srs_id)."""
    if not isinstance(blob, (bytes, bytearray)) or len(blob) < 13 or blob[:2] != b"GP":
        raise ValueError("Invalid GeoPackageBinary geometry header (expected 'GP' magic).")
    flags = blob[3]
    endian_hdr = "<" if (flags & 0x01) else ">"
    srs_id = struct.unpack(f"{endian_hdr}I", blob[4:8])[0]
    env_ind = (flags >> 1) & 0x07
    env_bytes = {0: 0, 1: 32, 2: 48, 3: 48, 4: 64}.get(env_ind)
    if env_bytes is None:
        raise ValueError(f"Unsupported GeoPackage envelope code {env_ind}.")
    wkb_offset = 8 + env_bytes
    wkb = blob[wkb_offset:]
    if len(wkb) < 5:
        raise ValueError("Truncated WKB payload inside GeoPackage geometry.")
    wkb_endian = "<" if wkb[0] == 1 else ">"
    geom_type = struct.unpack(f"{wkb_endian}I", wkb[1:5])[0] & 0xFF
    pos = 5
    if geom_type == 1:
        x, y = struct.unpack(f"{wkb_endian}dd", wkb[pos : pos + 16])
        return {"type": "Point", "coordinates": [round(x, 7), round(y, 7)]}, srs_id
    if geom_type == 2:
        npts = struct.unpack(f"{wkb_endian}I", wkb[pos : pos + 4])[0]
        pos += 4
        pts = []
        for _ in range(npts):
            x, y = struct.unpack(f"{wkb_endian}dd", wkb[pos : pos + 16])
            pts.append([round(x, 7), round(y, 7)])
            pos += 16
        return {"type": "LineString", "coordinates": pts}, srs_id
    if geom_type == 3:
        nrings = struct.unpack(f"{wkb_endian}I", wkb[pos : pos + 4])[0]
        pos += 4
        rings = []
        for _ in range(nrings):
            npts = struct.unpack(f"{wkb_endian}I", wkb[pos : pos + 4])[0]
            pos += 4
            ring = []
            for _ in range(npts):
                x, y = struct.unpack(f"{wkb_endian}dd", wkb[pos : pos + 16])
                ring.append([round(x, 7), round(y, 7)])
                pos += 16
            rings.append(ring)
        return {"type": "Polygon", "coordinates": rings}, srs_id
    raise ValueError(f"Unsupported WKB geometry type code {geom_type} inside GeoPackage.")


def export_features_to_geopackage_bytes(
    *,
    layer_name: str,
    features: list[dict[str, Any]],
) -> bytes:
    """Create a conformant SQLite OGC GeoPackage container with metadata tables and return raw .gpkg bytes."""
    safe_table = "".join(c if c.isalnum() or c == "_" else "_" for c in layer_name).strip("_") or "floodguard_layer"
    now_iso = datetime.now(timezone.utc).strftime("%Y-%m-%dT%H:%M:%S.000Z")

    with tempfile.NamedTemporaryFile(suffix=".gpkg", delete=False) as tmp:
        tmp_path = Path(tmp.name)

    try:
        conn = sqlite3.connect(str(tmp_path))
        cur = conn.cursor()
        # OGC GeoPackage SQLite application_id = 0x47504B47 ('GPKG') & user_version = 10300 (1.3.0)
        cur.execute("PRAGMA application_id = 1196444487;")
        cur.execute("PRAGMA user_version = 10300;")

        cur.execute(
            """
            CREATE TABLE gpkg_spatial_ref_sys (
                srs_name TEXT NOT NULL,
                srs_id INTEGER NOT NULL PRIMARY KEY,
                organization TEXT NOT NULL,
                organization_coordsys_id INTEGER NOT NULL,
                definition TEXT NOT NULL,
                description TEXT
            );
            """
        )
        cur.execute(
            "INSERT INTO gpkg_spatial_ref_sys VALUES ('WGS 84 geodetic', 4326, 'EPSG', 4326, 'GEOGCS[\"WGS 84\",DATUM[\"WGS_1984\",SPHEROID[\"WGS 84\",6378137,298.257223563]],PRIMEM[\"Greenwich\",0],UNIT[\"degree\",0.0174532925199433]]', 'longitude/latitude degrees');"
        )
        cur.execute(
            "INSERT INTO gpkg_spatial_ref_sys VALUES ('Undefined Cartesian SRS', -1, 'NONE', -1, 'undefined', NULL);"
        )
        cur.execute(
            "INSERT INTO gpkg_spatial_ref_sys VALUES ('Undefined Geographic SRS', 0, 'NONE', 0, 'undefined', NULL);"
        )

        cur.execute(
            """
            CREATE TABLE gpkg_contents (
                table_name TEXT NOT NULL PRIMARY KEY,
                data_type TEXT NOT NULL,
                identifier TEXT UNIQUE,
                description TEXT DEFAULT '',
                last_change DATETIME NOT NULL,
                min_x DOUBLE,
                min_y DOUBLE,
                max_x DOUBLE,
                max_y DOUBLE,
                srs_id INTEGER,
                FOREIGN KEY (srs_id) REFERENCES gpkg_spatial_ref_sys(srs_id)
            );
            """
        )
        cur.execute(
            """
            CREATE TABLE gpkg_geometry_columns (
                table_name TEXT NOT NULL,
                column_name TEXT NOT NULL,
                geometry_type_name TEXT NOT NULL,
                srs_id INTEGER NOT NULL,
                z TINYINT NOT NULL,
                m TINYINT NOT NULL,
                PRIMARY KEY (table_name, column_name),
                FOREIGN KEY (table_name) REFERENCES gpkg_contents(table_name),
                FOREIGN KEY (srs_id) REFERENCES gpkg_spatial_ref_sys(srs_id)
            );
            """
        )

        cur.execute(
            f"""
            CREATE TABLE "{safe_table}" (
                fid INTEGER PRIMARY KEY AUTOINCREMENT,
                geom BLOB,
                feature_id TEXT,
                name TEXT,
                properties_json TEXT
            );
            """
        )

        min_x, min_y, max_x, max_y = 77.35, 12.75, 77.85, 13.20
        first_geom_type = "GEOMETRY"
        xs, ys = [], []
        for idx, feat in enumerate(features):
            geom = feat.get("geometry")
            if not geom:
                continue
            gtype = geom.get("type", "Point").upper()
            if idx == 0 and gtype in {"POINT", "LINESTRING", "POLYGON"}:
                first_geom_type = gtype
            blob = encode_gpkg_geometry(geom, srid=4326)
            props = feat.get("properties") or {}
            fid_str = str(feat.get("id") or props.get("reference_code") or props.get("source_feature_id") or idx)
            name_str = str(props.get("name") or props.get("ward_name") or props.get("category") or fid_str)
            cur.execute(
                f'INSERT INTO "{safe_table}" (geom, feature_id, name, properties_json) VALUES (?, ?, ?, ?);',
                (blob, fid_str, name_str, json.dumps(props)),
            )
            if geom["type"] == "Point":
                xs.append(float(geom["coordinates"][0]))
                ys.append(float(geom["coordinates"][1]))

        if xs and ys:
            min_x, max_x = min(xs), max(xs)
            min_y, max_y = min(ys), max(ys)

        cur.execute(
            "INSERT INTO gpkg_contents VALUES (?, 'features', ?, 'FLOODGUARD Phase 20 OGC GeoPackage Export', ?, ?, ?, ?, ?, 4326);",
            (safe_table, safe_table, now_iso, min_x, min_y, max_x, max_y),
        )
        cur.execute(
            "INSERT INTO gpkg_geometry_columns VALUES (?, 'geom', ?, 4326, 0, 0);",
            (safe_table, first_geom_type),
        )
        conn.commit()
        conn.close()
        return tmp_path.read_bytes()
    finally:
        tmp_path.unlink(missing_ok=True)


def import_features_from_geopackage_bytes(raw_bytes: bytes) -> dict[str, Any]:
    """Read and validate vector tables from an uploaded .gpkg binary file."""
    if not raw_bytes or len(raw_bytes) < 100 or not raw_bytes.startswith(b"SQLite format 3\x00"):
        raise ValueError("Uploaded file is not a valid SQLite/GeoPackage container.")

    with tempfile.NamedTemporaryFile(suffix=".gpkg", delete=False) as tmp:
        tmp.write(raw_bytes)
        tmp_path = Path(tmp.name)

    try:
        conn = sqlite3.connect(str(tmp_path))
        cur = conn.cursor()
        tables = {r[0] for r in cur.execute("SELECT name FROM sqlite_master WHERE type='table';").fetchall()}
        if not {"gpkg_contents", "gpkg_geometry_columns", "gpkg_spatial_ref_sys"}.issubset(tables):
            raise ValueError("Missing required OGC GeoPackage metadata tables (gpkg_contents, gpkg_geometry_columns, gpkg_spatial_ref_sys).")

        contents = cur.execute(
            "SELECT table_name, srs_id FROM gpkg_contents WHERE data_type='features';"
        ).fetchall()
        if not contents:
            raise ValueError("GeoPackage contains no vector feature layers in gpkg_contents.")

        extracted: list[dict[str, Any]] = []
        errors: list[str] = []
        for tbl, srid in contents:
            col_row = cur.execute(
                "SELECT column_name FROM gpkg_geometry_columns WHERE table_name = ?;", (tbl,)
            ).fetchone()
            geom_col = col_row[0] if col_row else "geom"
            col_info = [c[1] for c in cur.execute(f'PRAGMA table_info("{tbl}");').fetchall()]
            rows = cur.execute(f'SELECT * FROM "{tbl}";').fetchall()
            for r_idx, row in enumerate(rows):
                rec = dict(zip(col_info, row))
                blob = rec.pop(geom_col, None)
                if not blob:
                    errors.append(f"{tbl}[{r_idx}]: empty geometry BLOB.")
                    continue
                try:
                    geom, blob_srid = decode_gpkg_geometry(blob)
                    crs_code = f"EPSG:{blob_srid or srid or 4326}"
                    norm = validate_and_normalize_geometry(geom, source_crs=crs_code)
                    extracted.append(
                        {
                            "layer_table": tbl,
                            "feature_id": str(rec.get("feature_id") or rec.get("fid") or r_idx),
                            "name": str(rec.get("name") or rec.get("feature_id") or f"{tbl}_{r_idx}"),
                            "geometry": norm["geometry"],
                            "centroid_lon_lat": norm["centroid_lon_lat"],
                            "source_crs": norm["source_crs"],
                            "properties": rec,
                        }
                    )
                except Exception as exc:
                    errors.append(f"{tbl}[{r_idx}]: {exc}")

        conn.close()
        return {
            "feature_layers": [t for t, _ in contents],
            "features": extracted,
            "errors": errors,
        }
    finally:
        tmp_path.unlink(missing_ok=True)
