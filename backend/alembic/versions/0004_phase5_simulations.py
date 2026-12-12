"""Phase 5 Flood Simulation, 3D Digital Twin Layers & Exposure Tables

Revision ID: 0004_phase5_simulations
Revises: 0003_phase4_integrations
Create Date: 2026-12-08
"""
from typing import Sequence, Union

from alembic import op
import sqlalchemy as sa
from sqlalchemy.dialects import postgresql

revision: str = "0004_phase5_simulations"
down_revision: Union[str, None] = "0003_phase4_integrations"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def _has_postgis(conn) -> bool:
    try:
        res = conn.execute(sa.text("SELECT 1 FROM pg_extension WHERE extname = 'postgis'")).scalar()
        return bool(res)
    except Exception:
        return False


def upgrade() -> None:
    op.create_table(
        "simulation_scenarios",
        sa.Column("id", postgresql.UUID(as_uuid=True), primary_key=True),
        sa.Column("code", sa.String(64), nullable=False, unique=True),
        sa.Column("name", sa.String(200), nullable=False),
        sa.Column("preset_type", sa.String(32), nullable=False, server_default="custom"),
        sa.Column("rainfall_intensity_mm_hr", sa.Float(), nullable=False),
        sa.Column("duration_minutes", sa.Integer(), nullable=False),
        sa.Column("total_rainfall_mm", sa.Float(), nullable=False),
        sa.Column("scenario_start_time", sa.DateTime(timezone=True), nullable=False),
        sa.Column("simulation_duration_minutes", sa.Integer(), nullable=False, server_default="180"),
        sa.Column("target_ward_id", postgresql.UUID(as_uuid=True), sa.ForeignKey("wards.id", ondelete="SET NULL"), nullable=True),
        sa.Column("geographic_area_json", postgresql.JSONB(), nullable=False, server_default="{}"),
        sa.Column("initial_conditions_json", postgresql.JSONB(), nullable=False, server_default="{}"),
        sa.Column("assumptions_json", postgresql.JSONB(), nullable=False, server_default="[]"),
        sa.Column("created_by_name", sa.String(140), nullable=False, server_default="system"),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False),
    )
    op.create_index("ix_simulation_scenarios_code", "simulation_scenarios", ["code"])

    op.create_table(
        "simulation_jobs",
        sa.Column("id", postgresql.UUID(as_uuid=True), primary_key=True),
        sa.Column("scenario_id", postgresql.UUID(as_uuid=True), sa.ForeignKey("simulation_scenarios.id", ondelete="CASCADE"), nullable=False),
        sa.Column("engine_code", sa.String(64), nullable=False, server_default="fg_demo_scenario_v5"),
        sa.Column("status", sa.String(32), nullable=False, server_default="queued"),
        sa.Column("triggered_by_name", sa.String(140), nullable=False, server_default="system"),
        sa.Column("latency_ms", sa.Float(), nullable=False, server_default="0"),
        sa.Column("error_message", sa.Text(), nullable=True),
        sa.Column("started_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("completed_at", sa.DateTime(timezone=True), nullable=True),
    )
    op.create_index("ix_simulation_jobs_scenario", "simulation_jobs", ["scenario_id"])
    op.create_index("ix_simulation_jobs_status", "simulation_jobs", ["status"])

    op.create_table(
        "simulation_inputs",
        sa.Column("id", postgresql.UUID(as_uuid=True), primary_key=True),
        sa.Column("job_id", postgresql.UUID(as_uuid=True), sa.ForeignKey("simulation_jobs.id", ondelete="CASCADE"), nullable=False),
        sa.Column("input_type", sa.String(64), nullable=False),
        sa.Column("dataset_key", sa.String(80), nullable=False),
        sa.Column("dataset_version", sa.String(120), nullable=False, server_default="N/A"),
        sa.Column("licence", sa.String(180), nullable=False, server_default="N/A"),
        sa.Column("crs", sa.String(48), nullable=False, server_default="EPSG:4326"),
        sa.Column("spatial_resolution", sa.String(120), nullable=False, server_default="Unknown"),
        sa.Column("availability_status", sa.String(48), nullable=False, server_default="AVAILABLE"),
        sa.Column("provenance_json", postgresql.JSONB(), nullable=False, server_default="{}"),
    )
    op.create_index("ix_simulation_inputs_job", "simulation_inputs", ["job_id"])

    op.create_table(
        "simulation_results",
        sa.Column("id", postgresql.UUID(as_uuid=True), primary_key=True),
        sa.Column("scenario_id", postgresql.UUID(as_uuid=True), sa.ForeignKey("simulation_scenarios.id", ondelete="CASCADE"), nullable=False),
        sa.Column("job_id", postgresql.UUID(as_uuid=True), sa.ForeignKey("simulation_jobs.id", ondelete="CASCADE"), nullable=False),
        sa.Column("version_number", sa.Integer(), nullable=False, server_default="1"),
        sa.Column("engine_name", sa.String(140), nullable=False),
        sa.Column("model_version", sa.String(64), nullable=False),
        sa.Column("validation_status", sa.String(64), nullable=False, server_default="NON_VALIDATED_DEMONSTRATION"),
        sa.Column("spatial_resolution", sa.String(120), nullable=False, server_default="Ward Corridor / 90m DEM"),
        sa.Column("accumulated_zones_json", postgresql.JSONB(), nullable=False, server_default="[]"),
        sa.Column("timeline_frames_json", postgresql.JSONB(), nullable=False, server_default="[]"),
        sa.Column("summary_metrics_json", postgresql.JSONB(), nullable=False, server_default="{}"),
        sa.Column("uncertainty_metadata_json", postgresql.JSONB(), nullable=False, server_default="{}"),
        sa.Column("limitations_json", postgresql.JSONB(), nullable=False, server_default="[]"),
        sa.Column("computed_at", sa.DateTime(timezone=True), nullable=False),
    )
    op.create_index("ix_simulation_results_scenario", "simulation_results", ["scenario_id"])
    op.create_index("ix_simulation_results_job", "simulation_results", ["job_id"])

    op.create_table(
        "simulation_layers",
        sa.Column("id", postgresql.UUID(as_uuid=True), primary_key=True),
        sa.Column("scenario_id", postgresql.UUID(as_uuid=True), sa.ForeignKey("simulation_scenarios.id", ondelete="CASCADE"), nullable=False),
        sa.Column("job_id", postgresql.UUID(as_uuid=True), sa.ForeignKey("simulation_jobs.id", ondelete="CASCADE"), nullable=False),
        sa.Column("layer_name", sa.String(140), nullable=False),
        sa.Column("layer_type", sa.String(64), nullable=False),
        sa.Column("latitude", sa.Float(), nullable=False, server_default="12.9716"),
        sa.Column("longitude", sa.Float(), nullable=False, server_default="77.5946"),
        sa.Column("geojson_payload", postgresql.JSONB(), nullable=False, server_default="{}"),
        sa.Column("provenance_json", postgresql.JSONB(), nullable=False, server_default="{}"),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False),
    )
    op.create_index("ix_simulation_layers_scenario", "simulation_layers", ["scenario_id"])
    op.create_index("ix_simulation_layers_job", "simulation_layers", ["job_id"])

    op.create_table(
        "simulation_model_registry",
        sa.Column("id", postgresql.UUID(as_uuid=True), primary_key=True),
        sa.Column("engine_code", sa.String(64), nullable=False, unique=True),
        sa.Column("name", sa.String(160), nullable=False),
        sa.Column("provider", sa.String(160), nullable=False),
        sa.Column("licence", sa.String(140), nullable=False),
        sa.Column("engine_type", sa.String(64), nullable=False),
        sa.Column("validation_status", sa.String(64), nullable=False),
        sa.Column("requirements_json", postgresql.JSONB(), nullable=False, server_default="{}"),
        sa.Column("limitations_json", postgresql.JSONB(), nullable=False, server_default="[]"),
        sa.Column("deployment_status", sa.String(64), nullable=False, server_default="active_demo"),
        sa.Column("last_updated", sa.DateTime(timezone=True), nullable=False),
    )

    op.create_table(
        "scenario_comparisons",
        sa.Column("id", postgresql.UUID(as_uuid=True), primary_key=True),
        sa.Column("name", sa.String(180), nullable=False),
        sa.Column("scenario_ids_json", postgresql.JSONB(), nullable=False, server_default="[]"),
        sa.Column("comparison_metrics_json", postgresql.JSONB(), nullable=False, server_default="{}"),
        sa.Column("created_by_name", sa.String(140), nullable=False, server_default="system"),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False),
    )

    op.create_table(
        "infrastructure_exposure",
        sa.Column("id", postgresql.UUID(as_uuid=True), primary_key=True),
        sa.Column("job_id", postgresql.UUID(as_uuid=True), sa.ForeignKey("simulation_jobs.id", ondelete="CASCADE"), nullable=False),
        sa.Column("scenario_id", postgresql.UUID(as_uuid=True), sa.ForeignKey("simulation_scenarios.id", ondelete="CASCADE"), nullable=False),
        sa.Column("facility_id", sa.String(120), nullable=False),
        sa.Column("facility_name", sa.String(220), nullable=False),
        sa.Column("facility_type", sa.String(64), nullable=False),
        sa.Column("latitude", sa.Float(), nullable=False),
        sa.Column("longitude", sa.Float(), nullable=False),
        sa.Column("distance_meters", sa.Float(), nullable=False),
        sa.Column("intersects_scenario_zone", sa.Boolean(), nullable=False, server_default="false"),
        sa.Column("assessment_confidence", sa.Float(), nullable=False, server_default="0.5"),
        sa.Column("data_source", sa.String(180), nullable=False),
        sa.Column("is_restricted_detail", sa.Boolean(), nullable=False, server_default="false"),
        sa.Column("last_updated", sa.DateTime(timezone=True), nullable=False),
    )
    op.create_index("ix_infra_exposure_job", "infrastructure_exposure", ["job_id"])
    op.create_index("ix_infra_exposure_scenario", "infrastructure_exposure", ["scenario_id"])

    op.create_table(
        "road_impact_assessments",
        sa.Column("id", postgresql.UUID(as_uuid=True), primary_key=True),
        sa.Column("job_id", postgresql.UUID(as_uuid=True), sa.ForeignKey("simulation_jobs.id", ondelete="CASCADE"), nullable=False),
        sa.Column("scenario_id", postgresql.UUID(as_uuid=True), sa.ForeignKey("simulation_scenarios.id", ondelete="CASCADE"), nullable=False),
        sa.Column("road_feature_id", sa.String(120), nullable=False),
        sa.Column("road_name", sa.String(220), nullable=False),
        sa.Column("impact_classification", sa.String(48), nullable=False),
        sa.Column("latitude", sa.Float(), nullable=False),
        sa.Column("longitude", sa.Float(), nullable=False),
        sa.Column("distance_meters", sa.Float(), nullable=False),
        sa.Column("data_source", sa.String(180), nullable=False),
        sa.Column("advisory_note", sa.Text(), nullable=False, server_default=""),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False),
    )
    op.create_index("ix_road_impact_job", "road_impact_assessments", ["job_id"])
    op.create_index("ix_road_impact_scenario", "road_impact_assessments", ["scenario_id"])

    conn = op.get_bind()
    if _has_postgis(conn):
        for tbl in ["simulation_layers", "infrastructure_exposure", "road_impact_assessments"]:
            op.execute(
                sa.text(
                    f"ALTER TABLE {tbl} ADD COLUMN geom geography(Point, 4326) "
                    f"GENERATED ALWAYS AS (ST_SetSRID(ST_MakePoint(longitude, latitude), 4326)::geography) STORED"
                )
            )
            op.execute(sa.text(f"CREATE INDEX ix_{tbl}_geom ON {tbl} USING GIST (geom)"))


def downgrade() -> None:
    op.drop_table("road_impact_assessments")
    op.drop_table("infrastructure_exposure")
    op.drop_table("scenario_comparisons")
    op.drop_table("simulation_model_registry")
    op.drop_table("simulation_layers")
    op.drop_table("simulation_results")
    op.drop_table("simulation_inputs")
    op.drop_table("simulation_jobs")
    op.drop_table("simulation_scenarios")
