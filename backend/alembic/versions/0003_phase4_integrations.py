"""Phase 4 Data Source Registry, Normalized Observations, Geospatial Layers & Sync Jobs

Revision ID: 0003_phase4_integrations
Revises: 0002_phase3_intelligence
Create Date: 2026-12-08
"""
from typing import Sequence, Union

from alembic import op
import sqlalchemy as sa
from sqlalchemy.dialects import postgresql

revision: str = "0003_phase4_integrations"
down_revision: Union[str, None] = "0002_phase3_intelligence"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def _has_postgis(conn) -> bool:
    try:
        res = conn.execute(sa.text("SELECT 1 FROM pg_extension WHERE extname = 'postgis'")).scalar()
        return bool(res)
    except Exception:
        return False


def upgrade() -> None:
    op.add_column("data_sources", sa.Column("source_url", sa.Text(), nullable=False, server_default=""))
    op.add_column("data_sources", sa.Column("api_endpoint", sa.Text(), nullable=True))
    op.add_column("data_sources", sa.Column("licence", sa.String(220), nullable=False, server_default="N/A"))
    op.add_column("data_sources", sa.Column("access_method", sa.String(180), nullable=False, server_default="not_connected"))
    op.add_column("data_sources", sa.Column("coverage_area", sa.String(220), nullable=False, server_default="Bengaluru Urban"))
    op.add_column("data_sources", sa.Column("update_frequency", sa.String(140), nullable=False, server_default="manual"))
    op.add_column("data_sources", sa.Column("last_successful_sync_at", sa.DateTime(timezone=True), nullable=True))
    op.add_column("data_sources", sa.Column("last_attempted_sync_at", sa.DateTime(timezone=True), nullable=True))
    op.add_column("data_sources", sa.Column("data_freshness", sa.Text(), nullable=False, server_default="Not Synced"))
    op.add_column("data_sources", sa.Column("error_details", sa.Text(), nullable=True))
    op.add_column("data_sources", sa.Column("is_enabled", sa.Boolean(), nullable=False, server_default="true"))
    op.add_column("data_sources", sa.Column("provenance_meta", postgresql.JSONB(), nullable=False, server_default="{}"))

    op.add_column("official_complaints", sa.Column("submission_mode", sa.String(32), nullable=False, server_default="ASSISTED_SUBMISSION"))
    op.add_column("official_complaints", sa.Column("submitted_at", sa.DateTime(timezone=True), nullable=True))
    op.add_column("official_complaints", sa.Column("confirmation_evidence_json", postgresql.JSONB(), nullable=False, server_default="{}"))
    op.add_column("official_complaints", sa.Column("failure_reason", sa.Text(), nullable=True))

    op.create_table(
        "normalized_observations",
        sa.Column("id", postgresql.UUID(as_uuid=True), primary_key=True),
        sa.Column("source_id", sa.String(48), nullable=False),
        sa.Column("source_observation_id", sa.String(180), nullable=False),
        sa.Column("observation_kind", sa.String(32), nullable=False, server_default="actual_observation"),
        sa.Column("measurement_type", sa.String(64), nullable=False),
        sa.Column("value", sa.Float(), nullable=False),
        sa.Column("unit", sa.String(32), nullable=False),
        sa.Column("latitude", sa.Float(), nullable=False),
        sa.Column("longitude", sa.Float(), nullable=False),
        sa.Column("location_name", sa.String(160), nullable=False, server_default="Bengaluru"),
        sa.Column("ward_id", postgresql.UUID(as_uuid=True), sa.ForeignKey("wards.id", ondelete="SET NULL"), nullable=True),
        sa.Column("observation_time", sa.DateTime(timezone=True), nullable=False),
        sa.Column("ingestion_time", sa.DateTime(timezone=True), nullable=False),
        sa.Column("expires_at", sa.DateTime(timezone=True), nullable=True),
        sa.Column("quality_status", sa.String(32), nullable=False, server_default="VALID"),
        sa.Column("provenance_json", postgresql.JSONB(), nullable=False, server_default="{}"),
        sa.Column("raw_source_ref", sa.Text(), nullable=False, server_default=""),
        sa.Column("raw_payload_json", postgresql.JSONB(), nullable=False, server_default="{}"),
        sa.Column("sensor_metadata_json", postgresql.JSONB(), nullable=False, server_default="{}"),
        sa.UniqueConstraint(
            "source_id", "source_observation_id", "measurement_type", "observation_time",
            name="uq_norm_obs_dedup",
        ),
    )
    op.create_index("ix_norm_obs_source_id", "normalized_observations", ["source_id"])
    op.create_index("ix_norm_obs_kind", "normalized_observations", ["observation_kind"])
    op.create_index("ix_norm_obs_meas_type", "normalized_observations", ["measurement_type"])
    op.create_index("ix_norm_obs_ward_id", "normalized_observations", ["ward_id"])
    op.create_index("ix_norm_obs_obs_time", "normalized_observations", ["observation_time"])
    op.create_index("ix_norm_obs_lat_lng", "normalized_observations", ["latitude", "longitude"])
    op.create_index("ix_norm_obs_kind_time", "normalized_observations", ["observation_kind", "observation_time"])

    op.create_table(
        "geospatial_datasets",
        sa.Column("id", postgresql.UUID(as_uuid=True), primary_key=True),
        sa.Column("dataset_key", sa.String(64), nullable=False, unique=True),
        sa.Column("name", sa.String(180), nullable=False),
        sa.Column("category", sa.String(48), nullable=False),
        sa.Column("original_provider", sa.String(180), nullable=False),
        sa.Column("licence", sa.String(140), nullable=False),
        sa.Column("download_date", sa.DateTime(timezone=True), nullable=True),
        sa.Column("dataset_version", sa.String(64), nullable=False, server_default="N/A"),
        sa.Column("geographic_coverage", sa.String(180), nullable=False),
        sa.Column("source_crs", sa.String(48), nullable=False, server_default="EPSG:4326"),
        sa.Column("normalized_crs", sa.String(48), nullable=False, server_default="EPSG:4326"),
        sa.Column("spatial_resolution", sa.String(120), nullable=False),
        sa.Column("missing_data_note", sa.Text(), nullable=False, server_default=""),
        sa.Column("processing_method", sa.Text(), nullable=False, server_default=""),
        sa.Column("status", sa.String(32), nullable=False, server_default="NOT_CONNECTED"),
        sa.Column("feature_count", sa.Integer(), nullable=False, server_default="0"),
        sa.Column("last_updated", sa.DateTime(timezone=True), nullable=False),
    )
    op.create_index("ix_geospatial_datasets_key", "geospatial_datasets", ["dataset_key"])
    op.create_index("ix_geospatial_datasets_category", "geospatial_datasets", ["category"])
    op.create_index("ix_geospatial_datasets_status", "geospatial_datasets", ["status"])

    op.create_table(
        "geospatial_features",
        sa.Column("id", postgresql.UUID(as_uuid=True), primary_key=True),
        sa.Column("dataset_key", sa.String(64), nullable=False),
        sa.Column("source_feature_id", sa.String(120), nullable=False),
        sa.Column("feature_type", sa.String(48), nullable=False),
        sa.Column("name", sa.String(220), nullable=False),
        sa.Column("ward_id", postgresql.UUID(as_uuid=True), sa.ForeignKey("wards.id", ondelete="SET NULL"), nullable=True),
        sa.Column("latitude", sa.Float(), nullable=False),
        sa.Column("longitude", sa.Float(), nullable=False),
        sa.Column("geometry_type", sa.String(32), nullable=False, server_default="Point"),
        sa.Column("geometry_json", postgresql.JSONB(), nullable=False, server_default="{}"),
        sa.Column("properties_json", postgresql.JSONB(), nullable=False, server_default="{}"),
        sa.Column("elevation_meters", sa.Float(), nullable=True),
        sa.Column("source_crs", sa.String(48), nullable=False, server_default="EPSG:4326"),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False),
        sa.UniqueConstraint("dataset_key", "source_feature_id", name="uq_geo_dataset_feature"),
    )
    op.create_index("ix_geo_features_dataset_key", "geospatial_features", ["dataset_key"])
    op.create_index("ix_geo_features_type", "geospatial_features", ["feature_type"])
    op.create_index("ix_geo_features_ward_id", "geospatial_features", ["ward_id"])
    op.create_index("ix_geo_features_lat_lng", "geospatial_features", ["latitude", "longitude"])

    op.create_table(
        "sync_jobs",
        sa.Column("id", postgresql.UUID(as_uuid=True), primary_key=True),
        sa.Column("source_code", sa.String(48), nullable=False),
        sa.Column("trigger_mode", sa.String(32), nullable=False, server_default="manual"),
        sa.Column("triggered_by_name", sa.String(140), nullable=False, server_default="system"),
        sa.Column("status", sa.String(32), nullable=False),
        sa.Column("records_fetched", sa.Integer(), nullable=False, server_default="0"),
        sa.Column("records_inserted", sa.Integer(), nullable=False, server_default="0"),
        sa.Column("duplicates_skipped", sa.Integer(), nullable=False, server_default="0"),
        sa.Column("latency_ms", sa.Float(), nullable=False, server_default="0"),
        sa.Column("error_message", sa.Text(), nullable=True),
        sa.Column("started_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("completed_at", sa.DateTime(timezone=True), nullable=True),
    )
    op.create_index("ix_sync_jobs_source_code", "sync_jobs", ["source_code"])
    op.create_index("ix_sync_jobs_status", "sync_jobs", ["status"])

    conn = op.get_bind()
    if _has_postgis(conn):
        for tbl in ["normalized_observations", "geospatial_features"]:
            op.execute(
                sa.text(
                    f"ALTER TABLE {tbl} ADD COLUMN geom geography(Point, 4326) "
                    f"GENERATED ALWAYS AS (ST_SetSRID(ST_MakePoint(longitude, latitude), 4326)::geography) STORED"
                )
            )
            op.execute(sa.text(f"CREATE INDEX ix_{tbl}_geom ON {tbl} USING GIST (geom)"))


def downgrade() -> None:
    op.drop_table("sync_jobs")
    op.drop_table("geospatial_features")
    op.drop_table("geospatial_datasets")
    op.drop_table("normalized_observations")

    for col in ["failure_reason", "confirmation_evidence_json", "submitted_at", "submission_mode"]:
        op.drop_column("official_complaints", col)

    for col in [
        "provenance_meta",
        "is_enabled",
        "error_details",
        "data_freshness",
        "last_attempted_sync_at",
        "last_successful_sync_at",
        "update_frequency",
        "coverage_area",
        "access_method",
        "licence",
        "api_endpoint",
        "source_url",
    ]:
        op.drop_column("data_sources", col)
