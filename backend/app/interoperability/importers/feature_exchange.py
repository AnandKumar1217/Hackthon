"""
Validated GeoJSON & GeoPackage Feature Importer with Full Governance Ledger.
All external datasets pass geometry & provenance checks and write into GeospatialDataset /
GeospatialFeature + InteroperabilityExchangeLog — never bypassing incident validation.
"""
from datetime import datetime, timezone
from typing import Any

from sqlalchemy import select
from sqlalchemy.orm import Session

from app.interoperability.metadata.provenance import validate_provenance_record
from app.interoperability.serializers.geopackage import import_features_from_geopackage_bytes
from app.interoperability.transformations.crs import check_finite_and_unit_consistency, normalize_crs_identifier
from app.interoperability.validators.geometry import validate_and_normalize_geometry
from app.models import AuditLog, GeospatialDataset, GeospatialFeature, InteroperabilityExchangeLog, User


def import_geojson_dataset(
    db: Session,
    *,
    dataset_key: str,
    dataset_name: str,
    category: str,
    source_owner: str,
    source_classification: str,
    licence: str,
    source_url: str = "",
    declared_crs: str | None = None,
    epsg4326_lat_first: bool = False,
    feature_type: str = "imported_layer_feature",
    geojson_payload: dict[str, Any],
    actor: User,
) -> dict[str, Any]:
    """Validate GeoJSON FeatureCollection, transform CRS -> WGS84, persist features, and log exchange provenance."""
    if not isinstance(geojson_payload, dict) or geojson_payload.get("type") != "FeatureCollection":
        raise ValueError("Payload must be a RFC 7946 GeoJSON 'FeatureCollection'.")

    raw_features = geojson_payload.get("features")
    if not isinstance(raw_features, list):
        raise ValueError("GeoJSON FeatureCollection missing 'features' list.")

    # Resolve original CRS from explicit header/parameter or foreign-member `crs` block
    crs_member = (
        geojson_payload.get("crs", {}).get("properties", {}).get("name")
        if isinstance(geojson_payload.get("crs"), dict)
        else None
    )
    source_crs_raw = declared_crs or crs_member or "EPSG:4326"
    canonical_src = normalize_crs_identifier(source_crs_raw)

    prov = validate_provenance_record(
        source_name=dataset_name,
        source_owner=source_owner,
        source_classification=source_classification,
        licence=licence,
        original_crs=canonical_src,
        source_url=source_url,
        verified_official_authorization=False,
    )

    accepted = 0
    rejected = 0
    errors: list[str] = []
    transform_steps = [f"Validated provenance ({prov['source_classification']}, licence={licence})"]
    if canonical_src != "EPSG:4326":
        transform_steps.append(f"Projected CRS normalized {canonical_src} -> EPSG:4326")
    elif epsg4326_lat_first:
        transform_steps.append("Axis order swapped (lat, lon) -> GeoJSON CRS84 [lon, lat]")

    upserted_rows: list[GeospatialFeature] = []
    for idx, feat in enumerate(raw_features):
        if not isinstance(feat, dict) or feat.get("type") != "Feature":
            rejected += 1
            errors.append(f"features[{idx}]: invalid GeoJSON Feature object.")
            continue
        geom = feat.get("geometry")
        props = feat.get("properties") or {}
        try:
            norm = validate_and_normalize_geometry(
                geom,
                source_crs=canonical_src,
                epsg4326_lat_first=epsg4326_lat_first,
            )
            lon, lat = norm["centroid_lon_lat"]
            check_finite_and_unit_consistency(lon, lat, "EPSG:4326")
        except Exception as exc:
            rejected += 1
            errors.append(f"features[{idx}]: {exc}")
            continue

        fid = str(feat.get("id") or props.get("source_feature_id") or props.get("id") or f"{dataset_key}_{idx}")[:120]
        fname = str(props.get("name") or props.get("ward_name") or fid)[:220]
        existing = db.scalar(
            select(GeospatialFeature).where(
                GeospatialFeature.dataset_key == dataset_key,
                GeospatialFeature.source_feature_id == fid,
            )
        )
        if existing:
            existing.feature_type = feature_type
            existing.name = fname
            existing.latitude = lat
            existing.longitude = lon
            existing.geometry_type = norm["geometry"]["type"]
            existing.geometry_json = norm["geometry"]
            existing.properties_json = props
            existing.source_crs = canonical_src
            upserted_rows.append(existing)
        else:
            row = GeospatialFeature(
                dataset_key=dataset_key,
                source_feature_id=fid,
                feature_type=feature_type,
                name=fname,
                latitude=lat,
                longitude=lon,
                geometry_type=norm["geometry"]["type"],
                geometry_json=norm["geometry"],
                properties_json=props,
                source_crs=canonical_src,
            )
            db.add(row)
            upserted_rows.append(row)
        accepted += 1

    now = datetime.now(timezone.utc)
    if accepted > 0:
        ds = db.scalar(select(GeospatialDataset).where(GeospatialDataset.dataset_key == dataset_key))
        if not ds:
            ds = GeospatialDataset(
                dataset_key=dataset_key,
                name=dataset_name,
                category=category,
                original_provider=source_owner,
                licence=licence,
                download_date=now,
                dataset_version="Phase20-Import",
                geographic_coverage="Bengaluru Import Extent",
                source_crs=canonical_src,
                normalized_crs="EPSG:4326",
                spatial_resolution="Vector",
                processing_method="; ".join(transform_steps),
                status="CONNECTED" if rejected == 0 else "DEGRADED",
                feature_count=accepted,
                last_updated=now,
            )
            db.add(ds)
        else:
            ds.feature_count = accepted
            ds.source_crs = canonical_src
            ds.last_updated = now
            ds.status = "CONNECTED" if rejected == 0 else "DEGRADED"

    val_status = "VALID" if rejected == 0 and accepted > 0 else ("PARTIAL" if accepted > 0 else "REJECTED")
    ex_log = InteroperabilityExchangeLog(
        direction="import",
        standard_name="GEOJSON_RFC7946",
        dataset_key=dataset_key,
        source_classification=prov["source_classification"],
        source_owner=source_owner,
        source_identifier=dataset_key,
        source_url=source_url,
        licence=licence,
        original_crs=canonical_src,
        target_crs="EPSG:4326",
        spatial_coverage="Bengaluru",
        temporal_coverage="Import Snapshot",
        resolution_or_units="Decimal Degrees (Normalized WGS84)",
        acquisition_timestamp=now,
        imported_or_exported_at=now,
        transformation_history=transform_steps,
        validation_status=val_status,
        records_accepted=accepted,
        records_rejected=rejected,
        validation_errors=errors[:25],
        actor_user_id=actor.id,
        actor_name=actor.full_name,
        actor_role=actor.role.value,
        metadata_json={"epsg4326_lat_first": epsg4326_lat_first},
    )
    db.add(ex_log)
    db.add(
        AuditLog(
            actor_user_id=actor.id,
            actor_name=actor.full_name,
            actor_role=actor.role.value,
            action="GEOJSON_IMPORTED",
            target_id=dataset_key,
            details=f"Imported {accepted} valid features ({rejected} rejected) from {source_owner} [{canonical_src} -> EPSG:4326].",
        )
    )
    db.commit()

    return {
        "exchange_id": str(ex_log.id),
        "dataset_key": dataset_key,
        "original_crs": canonical_src,
        "normalized_crs": "EPSG:4326",
        "validation_status": val_status,
        "records_accepted": accepted,
        "records_rejected": rejected,
        "validation_errors": errors[:25],
        "transformation_history": transform_steps,
        "provenance": prov,
    }


def import_geopackage_upload(
    db: Session,
    *,
    raw_bytes: bytes,
    dataset_key: str,
    dataset_name: str,
    source_owner: str,
    source_classification: str,
    licence: str,
    actor: User,
) -> dict[str, Any]:
    prov = validate_provenance_record(
        source_name=dataset_name,
        source_owner=source_owner,
        source_classification=source_classification,
        licence=licence,
        original_crs="GPKG_SRS",
        verified_official_authorization=False,
    )
    parsed = import_features_from_geopackage_bytes(raw_bytes)
    feats = parsed["features"]
    errs = parsed["errors"]

    accepted = 0
    for f in feats:
        lon, lat = f["centroid_lon_lat"]
        existing = db.scalar(
            select(GeospatialFeature).where(
                GeospatialFeature.dataset_key == dataset_key,
                GeospatialFeature.source_feature_id == f["feature_id"][:120],
            )
        )
        if existing:
            existing.geometry_json = f["geometry"]
            existing.latitude = lat
            existing.longitude = lon
        else:
            db.add(
                GeospatialFeature(
                    dataset_key=dataset_key,
                    source_feature_id=f["feature_id"][:120],
                    feature_type="geopackage_feature",
                    name=f["name"][:220],
                    latitude=lat,
                    longitude=lon,
                    geometry_type=f["geometry"]["type"],
                    geometry_json=f["geometry"],
                    properties_json=f["properties"],
                    source_crs=f["source_crs"],
                )
            )
        accepted += 1

    now = datetime.now(timezone.utc)
    val_status = "VALID" if not errs and accepted > 0 else ("PARTIAL" if accepted > 0 else "REJECTED")
    ex_log = InteroperabilityExchangeLog(
        direction="import",
        standard_name="OGC_GEOPACKAGE_1_3",
        dataset_key=dataset_key,
        source_classification=prov["source_classification"],
        source_owner=source_owner,
        source_identifier=",".join(parsed["feature_layers"]),
        licence=licence,
        original_crs="EPSG:4326",
        target_crs="EPSG:4326",
        imported_or_exported_at=now,
        transformation_history=["Parsed SQLite OGC GeoPackageBinary header + WKB geometry"],
        validation_status=val_status,
        records_accepted=accepted,
        records_rejected=len(errs),
        validation_errors=errs[:25],
        actor_user_id=actor.id,
        actor_name=actor.full_name,
        actor_role=actor.role.value,
        metadata_json={"layers": parsed["feature_layers"]},
    )
    db.add(ex_log)
    db.commit()
    return {
        "exchange_id": str(ex_log.id),
        "feature_layers": parsed["feature_layers"],
        "validation_status": val_status,
        "records_accepted": accepted,
        "records_rejected": len(errs),
        "validation_errors": errs[:25],
    }
