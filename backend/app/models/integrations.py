from datetime import datetime, timezone
import uuid

from sqlalchemy import (
    Boolean,
    DateTime,
    Float,
    ForeignKey,
    Index,
    Integer,
    String,
    Text,
    UniqueConstraint,
)
from sqlalchemy.dialects.postgresql import JSONB, UUID
from sqlalchemy.orm import Mapped, mapped_column

from app.core.database import Base


def utcnow() -> datetime:
    return datetime.now(timezone.utc)


class NormalizedObservation(Base):
    """Normalized meteorological, hydrological, satellite-catalog, or sensor observation."""

    __tablename__ = "normalized_observations"

    id: Mapped[uuid.UUID] = mapped_column(UUID(as_uuid=True), primary_key=True, default=uuid.uuid4)
    source_id: Mapped[str] = mapped_column(String(48), nullable=False, index=True)
    source_observation_id: Mapped[str] = mapped_column(String(180), nullable=False)
    observation_kind: Mapped[str] = mapped_column(
        String(32), default="actual_observation", nullable=False, index=True
    )  # actual_observation | forecast | historical | simulated | catalog_metadata | sensor_reading
    measurement_type: Mapped[str] = mapped_column(String(64), nullable=False, index=True)
    value: Mapped[float] = mapped_column(Float, nullable=False)
    unit: Mapped[str] = mapped_column(String(32), nullable=False)
    latitude: Mapped[float] = mapped_column(Float, nullable=False)
    longitude: Mapped[float] = mapped_column(Float, nullable=False)
    location_name: Mapped[str] = mapped_column(String(160), default="Bengaluru", nullable=False)
    ward_id: Mapped[uuid.UUID | None] = mapped_column(
        UUID(as_uuid=True), ForeignKey("wards.id", ondelete="SET NULL"), nullable=True, index=True
    )
    observation_time: Mapped[datetime] = mapped_column(DateTime(timezone=True), nullable=False, index=True)
    ingestion_time: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow, nullable=False)
    expires_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)
    quality_status: Mapped[str] = mapped_column(String(32), default="VALID", nullable=False)
    provenance_json: Mapped[dict] = mapped_column(JSONB, default=dict, nullable=False)
    raw_source_ref: Mapped[str] = mapped_column(Text, default="", nullable=False)
    raw_payload_json: Mapped[dict] = mapped_column(JSONB, default=dict, nullable=False)
    sensor_metadata_json: Mapped[dict] = mapped_column(JSONB, default=dict, nullable=False)

    __table_args__ = (
        UniqueConstraint(
            "source_id",
            "source_observation_id",
            "measurement_type",
            "observation_time",
            name="uq_norm_obs_dedup",
        ),
        Index("ix_norm_obs_lat_lng", "latitude", "longitude"),
        Index("ix_norm_obs_kind_time", "observation_kind", "observation_time"),
    )


class GeospatialDataset(Base):
    """Dataset-level provenance and availability record for Bengaluru GIS layers."""

    __tablename__ = "geospatial_datasets"

    id: Mapped[uuid.UUID] = mapped_column(UUID(as_uuid=True), primary_key=True, default=uuid.uuid4)
    dataset_key: Mapped[str] = mapped_column(String(64), unique=True, nullable=False, index=True)
    name: Mapped[str] = mapped_column(String(180), nullable=False)
    category: Mapped[str] = mapped_column(String(48), nullable=False, index=True)
    original_provider: Mapped[str] = mapped_column(String(180), nullable=False)
    licence: Mapped[str] = mapped_column(String(140), nullable=False)
    download_date: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)
    dataset_version: Mapped[str] = mapped_column(String(64), default="N/A", nullable=False)
    geographic_coverage: Mapped[str] = mapped_column(String(180), nullable=False)
    source_crs: Mapped[str] = mapped_column(String(48), default="EPSG:4326", nullable=False)
    normalized_crs: Mapped[str] = mapped_column(String(48), default="EPSG:4326", nullable=False)
    spatial_resolution: Mapped[str] = mapped_column(String(120), nullable=False)
    missing_data_note: Mapped[str] = mapped_column(Text, default="", nullable=False)
    processing_method: Mapped[str] = mapped_column(Text, default="", nullable=False)
    status: Mapped[str] = mapped_column(
        String(32), default="NOT_CONNECTED", nullable=False, index=True
    )
    feature_count: Mapped[int] = mapped_column(Integer, default=0, nullable=False)
    last_updated: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow, nullable=False)


class GeospatialFeature(Base):
    """Normalized WGS84 (EPSG:4326) geospatial feature (road, facility, ward boundary, hotspot, sensor)."""

    __tablename__ = "geospatial_features"

    id: Mapped[uuid.UUID] = mapped_column(UUID(as_uuid=True), primary_key=True, default=uuid.uuid4)
    dataset_key: Mapped[str] = mapped_column(String(64), nullable=False, index=True)
    source_feature_id: Mapped[str] = mapped_column(String(120), nullable=False)
    feature_type: Mapped[str] = mapped_column(String(48), nullable=False, index=True)
    name: Mapped[str] = mapped_column(String(220), nullable=False)
    ward_id: Mapped[uuid.UUID | None] = mapped_column(
        UUID(as_uuid=True), ForeignKey("wards.id", ondelete="SET NULL"), nullable=True, index=True
    )
    latitude: Mapped[float] = mapped_column(Float, nullable=False)
    longitude: Mapped[float] = mapped_column(Float, nullable=False)
    geometry_type: Mapped[str] = mapped_column(String(32), default="Point", nullable=False)
    geometry_json: Mapped[dict] = mapped_column(JSONB, default=dict, nullable=False)
    properties_json: Mapped[dict] = mapped_column(JSONB, default=dict, nullable=False)
    elevation_meters: Mapped[float | None] = mapped_column(Float, nullable=True)
    source_crs: Mapped[str] = mapped_column(String(48), default="EPSG:4326", nullable=False)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow, nullable=False)

    __table_args__ = (
        UniqueConstraint("dataset_key", "source_feature_id", name="uq_geo_dataset_feature"),
        Index("ix_geo_features_lat_lng", "latitude", "longitude"),
    )


class SyncJob(Base):
    """Synchronization and ingestion audit trail for external data sources."""

    __tablename__ = "sync_jobs"

    id: Mapped[uuid.UUID] = mapped_column(UUID(as_uuid=True), primary_key=True, default=uuid.uuid4)
    source_code: Mapped[str] = mapped_column(String(48), nullable=False, index=True)
    trigger_mode: Mapped[str] = mapped_column(String(32), default="manual", nullable=False)
    triggered_by_name: Mapped[str] = mapped_column(String(140), default="system", nullable=False)
    status: Mapped[str] = mapped_column(String(32), nullable=False, index=True)
    records_fetched: Mapped[int] = mapped_column(Integer, default=0, nullable=False)
    records_inserted: Mapped[int] = mapped_column(Integer, default=0, nullable=False)
    duplicates_skipped: Mapped[int] = mapped_column(Integer, default=0, nullable=False)
    latency_ms: Mapped[float] = mapped_column(Float, default=0.0, nullable=False)
    error_message: Mapped[str | None] = mapped_column(Text, nullable=True)
    started_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow, nullable=False)
    completed_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)


class InteroperabilityExchangeLog(Base):
    """Governance and full provenance ledger for standards-based Phase 20 data exchanges."""

    __tablename__ = "interoperability_exchanges"

    id: Mapped[uuid.UUID] = mapped_column(UUID(as_uuid=True), primary_key=True, default=uuid.uuid4)
    direction: Mapped[str] = mapped_column(String(16), nullable=False, index=True)  # import | export | validate
    standard_name: Mapped[str] = mapped_column(String(64), nullable=False, index=True)
    dataset_key: Mapped[str] = mapped_column(String(80), nullable=False, index=True)
    source_classification: Mapped[str] = mapped_column(String(32), nullable=False)
    source_owner: Mapped[str] = mapped_column(String(180), nullable=False)
    source_identifier: Mapped[str] = mapped_column(String(180), default="", nullable=False)
    source_url: Mapped[str] = mapped_column(Text, default="", nullable=False)
    licence: Mapped[str] = mapped_column(String(140), nullable=False)
    original_crs: Mapped[str] = mapped_column(String(64), default="EPSG:4326", nullable=False)
    target_crs: Mapped[str] = mapped_column(String(64), default="EPSG:4326", nullable=False)
    spatial_coverage: Mapped[str] = mapped_column(String(180), default="Bengaluru", nullable=False)
    temporal_coverage: Mapped[str] = mapped_column(String(120), default="N/A", nullable=False)
    resolution_or_units: Mapped[str] = mapped_column(String(120), default="N/A", nullable=False)
    acquisition_timestamp: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)
    imported_or_exported_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow, nullable=False, index=True)
    transformation_history: Mapped[list] = mapped_column(JSONB, default=list, nullable=False)
    validation_status: Mapped[str] = mapped_column(String(32), nullable=False, index=True)
    records_accepted: Mapped[int] = mapped_column(Integer, default=0, nullable=False)
    records_rejected: Mapped[int] = mapped_column(Integer, default=0, nullable=False)
    validation_errors: Mapped[list] = mapped_column(JSONB, default=list, nullable=False)
    actor_user_id: Mapped[uuid.UUID | None] = mapped_column(UUID(as_uuid=True), nullable=True)
    actor_name: Mapped[str] = mapped_column(String(140), default="system", nullable=False)
    actor_role: Mapped[str] = mapped_column(String(32), default="SYSTEM", nullable=False)
    metadata_json: Mapped[dict] = mapped_column(JSONB, default=dict, nullable=False)
