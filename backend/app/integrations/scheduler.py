from datetime import datetime, timezone
import logging
import time
from typing import Any

from sqlalchemy import select
from sqlalchemy.orm import Session

from app.integrations.base import ConnectionStatus
from app.integrations.health import CircuitOpenError, resilience_guard
from app.integrations.normalization import upsert_normalized_observations
from app.integrations.registry import ADAPTERS
from app.models import DataSource, GeospatialDataset, GeospatialFeature, SyncJob

logger = logging.getLogger("floodguard.integrations")


def _upsert_geospatial_features(
    db: Session,
    features: list[dict[str, Any]],
    dataset_metadata: dict[str, Any] | None,
) -> int:
    now = datetime.now(timezone.utc)
    if dataset_metadata and dataset_metadata.get("dataset_key"):
        key = dataset_metadata["dataset_key"]
        ds = db.scalar(select(GeospatialDataset).where(GeospatialDataset.dataset_key == key))
        if ds is None:
            ds = GeospatialDataset(
                dataset_key=key,
                name=dataset_metadata["name"],
                category=dataset_metadata["category"],
                original_provider=dataset_metadata["original_provider"],
                licence=dataset_metadata["licence"],
                download_date=now,
                dataset_version=dataset_metadata.get("dataset_version", "1.0"),
                geographic_coverage=dataset_metadata.get("geographic_coverage", "Bengaluru"),
                source_crs=dataset_metadata.get("source_crs", "EPSG:4326"),
                spatial_resolution=dataset_metadata.get("spatial_resolution", "Vector"),
                missing_data_note=dataset_metadata.get("missing_data_note", ""),
                processing_method=dataset_metadata.get("processing_method", ""),
                status=dataset_metadata.get("status", "CONNECTED"),
                feature_count=int(dataset_metadata.get("feature_count", len(features))),
                last_updated=now,
            )
            db.add(ds)
        else:
            ds.download_date = now
            ds.dataset_version = dataset_metadata.get("dataset_version", ds.dataset_version)
            ds.geographic_coverage = dataset_metadata.get("geographic_coverage", ds.geographic_coverage)
            ds.status = dataset_metadata.get("status", ds.status)
            ds.feature_count = int(dataset_metadata.get("feature_count", len(features)))
            ds.last_updated = now

    inserted = 0
    for f in features:
        exists = db.scalar(
            select(GeospatialFeature.id).where(
                GeospatialFeature.dataset_key == f["dataset_key"],
                GeospatialFeature.source_feature_id == f["source_feature_id"],
            )
        )
        if exists:
            continue
        db.add(
            GeospatialFeature(
                dataset_key=f["dataset_key"],
                source_feature_id=f["source_feature_id"],
                feature_type=f["feature_type"],
                name=f["name"],
                ward_id=f.get("ward_id"),
                latitude=float(f["latitude"]),
                longitude=float(f["longitude"]),
                geometry_type=f.get("geometry_type", "Point"),
                geometry_json=f.get("geometry_json", {}),
                properties_json=f.get("properties_json", {}),
                elevation_meters=f.get("elevation_meters"),
                source_crs=f.get("source_crs", "EPSG:4326"),
                created_at=now,
            )
        )
        inserted += 1
    db.flush()
    return inserted


def sync_data_source(
    db: Session,
    source_code: str,
    *,
    trigger_mode: str = "manual",
    triggered_by_name: str = "system",
    context: dict[str, Any] | None = None,
) -> dict[str, Any]:
    """Execute resilient synchronization for one external adapter and persist provenance/audit."""
    adapter = ADAPTERS.get(source_code)
    ds_row = db.scalar(select(DataSource).where(DataSource.code == source_code))
    if not adapter or not ds_row:
        raise ValueError(f"Unknown data source '{source_code}'.")

    if not ds_row.is_enabled:
        return {
            "source_code": source_code,
            "status": "DISABLED",
            "message": "Data source is disabled by administrator.",
        }

    started = datetime.now(timezone.utc)
    t0 = time.perf_counter()
    job = SyncJob(
        source_code=source_code,
        trigger_mode=trigger_mode,
        triggered_by_name=triggered_by_name,
        status="running",
        started_at=started,
    )
    db.add(job)
    db.flush()

    ds_row.last_attempted_sync_at = started

    try:
        resilience_guard.check_circuit(source_code)
        result = adapter.fetch_and_normalize(context=context)
        latency_ms = round((time.perf_counter() - t0) * 1000.0, 2)

        obs_inserted, obs_skipped = upsert_normalized_observations(
            db,
            result.observations,
            stale_after_minutes=adapter.metadata.stale_after_minutes,
        )
        geo_inserted = _upsert_geospatial_features(
            db,
            result.geospatial_features,
            result.dataset_metadata,
        )

        ds_row.connection_state = result.status.value
        ds_row.data_freshness = result.freshness_label
        ds_row.error_details = result.error_message
        if result.status == ConnectionStatus.CONNECTED:
            ds_row.last_successful_sync_at = datetime.now(timezone.utc)
            ds_row.last_sync_label = f"Synced {ds_row.last_successful_sync_at.strftime('%H:%M UTC')}"
        elif result.status == ConnectionStatus.NOT_CONNECTED:
            ds_row.last_sync_label = "Not Connected"
        else:
            ds_row.last_sync_label = result.freshness_label[:100]

        job.status = "success" if result.status == ConnectionStatus.CONNECTED else result.status.value.lower()
        job.records_fetched = len(result.observations) + len(result.geospatial_features)
        job.records_inserted = obs_inserted + geo_inserted
        job.duplicates_skipped = obs_skipped
        job.latency_ms = latency_ms
        job.error_message = result.error_message
        job.completed_at = datetime.now(timezone.utc)
        db.commit()

        return {
            "job_id": str(job.id),
            "source_code": source_code,
            "connection_state": ds_row.connection_state,
            "records_fetched": job.records_fetched,
            "records_inserted": job.records_inserted,
            "duplicates_skipped": job.duplicates_skipped,
            "latency_ms": latency_ms,
            "freshness": ds_row.data_freshness,
            "error_message": result.error_message,
        }
    except CircuitOpenError as exc:
        latency_ms = round((time.perf_counter() - t0) * 1000.0, 2)
        ds_row.connection_state = ConnectionStatus.DEGRADED.value
        ds_row.error_details = str(exc)
        job.status = "skipped_circuit_open"
        job.latency_ms = latency_ms
        job.error_message = str(exc)
        job.completed_at = datetime.now(timezone.utc)
        db.commit()
        return {
            "job_id": str(job.id),
            "source_code": source_code,
            "connection_state": ds_row.connection_state,
            "latency_ms": latency_ms,
            "error_message": str(exc),
        }
    except Exception as exc:
        logger.exception("Integration sync error for %s", source_code)
        resilience_guard.record_failure(source_code)
        latency_ms = round((time.perf_counter() - t0) * 1000.0, 2)
        ds_row.connection_state = ConnectionStatus.ERROR.value
        ds_row.error_details = str(exc)
        job.status = "failed"
        job.latency_ms = latency_ms
        job.error_message = str(exc)
        job.completed_at = datetime.now(timezone.utc)
        db.commit()
        return {
            "job_id": str(job.id),
            "source_code": source_code,
            "connection_state": ds_row.connection_state,
            "latency_ms": latency_ms,
            "error_message": str(exc),
        }


def sync_all_permitted_sources(db: Session, *, trigger_mode: str = "startup") -> list[dict[str, Any]]:
    """Synchronize enabled open sources without ever letting one provider failure crash startup."""
    results = []
    # Run lightweight permitted sources on startup/refresh; gated/unconfigured adapters fast-return NOT_CONNECTED
    for code in ADAPTERS:
        try:
            results.append(sync_data_source(db, code, trigger_mode=trigger_mode, triggered_by_name="scheduler"))
        except Exception as exc:
            logger.warning("Skipping failing integration '%s': %s", code, exc)
    return results
