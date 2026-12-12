"""Phase 3 AI Intelligence tables and extended assessment metadata

Revision ID: 0002_phase3_intelligence
Revises: 0001_initial_schema
Create Date: 2026-12-08
"""
from typing import Sequence, Union

from alembic import op
import sqlalchemy as sa
from sqlalchemy.dialects import postgresql

revision: str = "0002_phase3_intelligence"
down_revision: Union[str, None] = "0001_initial_schema"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    op.add_column("ai_assessments", sa.Column("processing_status", sa.String(32), nullable=False, server_default="completed"))
    op.add_column("ai_assessments", sa.Column("inference_latency_ms", sa.Float(), nullable=False, server_default="0"))
    op.add_column("ai_assessments", sa.Column("quality_json", postgresql.JSONB(), nullable=False, server_default="{}"))
    op.add_column("ai_assessments", sa.Column("objects_detected_json", postgresql.JSONB(), nullable=False, server_default="[]"))
    op.add_column("ai_assessments", sa.Column("segmentation_json", postgresql.JSONB(), nullable=False, server_default="{}"))
    op.add_column("ai_assessments", sa.Column("limitations_json", postgresql.JSONB(), nullable=False, server_default="[]"))
    op.add_column("ai_assessments", sa.Column("evidence_provenance_json", postgresql.JSONB(), nullable=False, server_default="{}"))

    op.create_table(
        "ai_model_registry",
        sa.Column("id", postgresql.UUID(as_uuid=True), primary_key=True),
        sa.Column("model_name", sa.String(120), nullable=False),
        sa.Column("model_version", sa.String(48), nullable=False),
        sa.Column("task", sa.String(64), nullable=False),
        sa.Column("model_source", sa.String(180), nullable=False),
        sa.Column("licence", sa.String(80), nullable=False),
        sa.Column("artifact_location", sa.String(255), nullable=False),
        sa.Column("input_requirements", postgresql.JSONB(), nullable=False, server_default="{}"),
        sa.Column("output_schema", postgresql.JSONB(), nullable=False, server_default="{}"),
        sa.Column("evaluation_metrics", postgresql.JSONB(), nullable=False, server_default="{}"),
        sa.Column("deployment_status", sa.String(48), nullable=False, server_default="demo_heuristic_active"),
        sa.Column("last_updated", sa.DateTime(timezone=True), nullable=False),
        sa.UniqueConstraint("model_name", "model_version", name="uq_model_name_version"),
    )
    op.create_index("ix_ai_model_registry_task", "ai_model_registry", ["task"])

    op.create_table(
        "ai_pipeline_runs",
        sa.Column("id", postgresql.UUID(as_uuid=True), primary_key=True),
        sa.Column("report_id", postgresql.UUID(as_uuid=True), sa.ForeignKey("citizen_reports.id", ondelete="CASCADE"), nullable=False),
        sa.Column("incident_id", postgresql.UUID(as_uuid=True), sa.ForeignKey("incidents.id", ondelete="SET NULL"), nullable=True),
        sa.Column("overall_status", sa.String(32), nullable=False, server_default="queued"),
        sa.Column("current_stage", sa.String(64), nullable=False, server_default="report_validation"),
        sa.Column("stages_json", postgresql.JSONB(), nullable=False, server_default="[]"),
        sa.Column("error_message", sa.Text(), nullable=True),
        sa.Column("retry_count", sa.Integer(), nullable=False, server_default="0"),
        sa.Column("total_latency_ms", sa.Float(), nullable=False, server_default="0"),
        sa.Column("started_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("completed_at", sa.DateTime(timezone=True), nullable=True),
    )
    op.create_index("ix_ai_pipeline_runs_report_id", "ai_pipeline_runs", ["report_id"])
    op.create_index("ix_ai_pipeline_runs_incident_id", "ai_pipeline_runs", ["incident_id"])
    op.create_index("ix_ai_pipeline_runs_overall_status", "ai_pipeline_runs", ["overall_status"])

    op.create_table(
        "duplicate_suggestions",
        sa.Column("id", postgresql.UUID(as_uuid=True), primary_key=True),
        sa.Column("source_incident_id", postgresql.UUID(as_uuid=True), sa.ForeignKey("incidents.id", ondelete="CASCADE"), nullable=False),
        sa.Column("candidate_incident_id", postgresql.UUID(as_uuid=True), sa.ForeignKey("incidents.id", ondelete="CASCADE"), nullable=False),
        sa.Column("match_classification", sa.String(32), nullable=False),
        sa.Column("similarity_score", sa.Float(), nullable=False),
        sa.Column("distance_meters", sa.Float(), nullable=False),
        sa.Column("time_diff_minutes", sa.Float(), nullable=False),
        sa.Column("image_similarity", sa.Float(), nullable=False, server_default="0"),
        sa.Column("text_similarity", sa.Float(), nullable=False, server_default="0"),
        sa.Column("category_match", sa.Boolean(), nullable=False, server_default="false"),
        sa.Column("reasons_json", postgresql.JSONB(), nullable=False, server_default="[]"),
        sa.Column("operator_decision", sa.String(24), nullable=False, server_default="pending"),
        sa.Column("reviewed_by_name", sa.String(140), nullable=True),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("updated_at", sa.DateTime(timezone=True), nullable=False),
        sa.UniqueConstraint("source_incident_id", "candidate_incident_id", name="uq_dup_pair"),
    )
    op.create_index("ix_duplicate_suggestions_source", "duplicate_suggestions", ["source_incident_id"])
    op.create_index("ix_duplicate_suggestions_candidate", "duplicate_suggestions", ["candidate_incident_id"])
    op.create_index("ix_duplicate_suggestions_decision", "duplicate_suggestions", ["operator_decision"])


def downgrade() -> None:
    op.drop_table("duplicate_suggestions")
    op.drop_table("ai_pipeline_runs")
    op.drop_table("ai_model_registry")
    for col in [
        "evidence_provenance_json",
        "limitations_json",
        "segmentation_json",
        "objects_detected_json",
        "quality_json",
        "inference_latency_ms",
        "processing_status",
    ]:
        op.drop_column("ai_assessments", col)
