"""Post-Release Improvement Sprint Tables & Evidence/Offline Metadata Columns

Revision ID: 0009_post_release_sprint
Revises: 0008_phase22_government_gateway
Create Date: 2026-12-09
"""
from typing import Sequence, Union

from alembic import op
import sqlalchemy as sa
from sqlalchemy.dialects import postgresql

revision: str = "0009_post_release_sprint"
down_revision: Union[str, None] = "0008_phase22_government_gateway"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    op.add_column("citizen_reports", sa.Column("client_captured_at", sa.DateTime(timezone=True), nullable=True))
    op.add_column(
        "citizen_reports",
        sa.Column("is_delayed_offline_submission", sa.Boolean(), nullable=False, server_default=sa.text("false")),
    )
    op.add_column("citizen_reports", sa.Column("snapped_road_name", sa.String(160), nullable=True))
    op.add_column("citizen_reports", sa.Column("snapping_confidence", sa.Float(), nullable=True))
    op.add_column("citizen_reports", sa.Column("snapping_status", sa.String(48), nullable=True))

    op.add_column(
        "media_assets",
        sa.Column("capture_source", sa.String(32), nullable=False, server_default="unknown"),
    )
    op.add_column("media_assets", sa.Column("client_captured_at", sa.DateTime(timezone=True), nullable=True))
    op.add_column(
        "media_assets",
        sa.Column("server_received_at", sa.DateTime(timezone=True), nullable=False, server_default=sa.text("now()")),
    )
    op.add_column("media_assets", sa.Column("dhash_hex", sa.String(24), nullable=True))
    op.add_column(
        "media_assets",
        sa.Column("exif_summary_json", postgresql.JSONB(), nullable=False, server_default="{}"),
    )

    op.create_table(
        "evidence_authenticity_assessments",
        sa.Column("id", postgresql.UUID(as_uuid=True), primary_key=True),
        sa.Column("report_id", postgresql.UUID(as_uuid=True), sa.ForeignKey("citizen_reports.id", ondelete="CASCADE"), nullable=False, index=True),
        sa.Column("media_asset_id", postgresql.UUID(as_uuid=True), sa.ForeignKey("media_assets.id", ondelete="SET NULL"), nullable=True),
        sa.Column("version_number", sa.Integer(), nullable=False, server_default="1"),
        sa.Column("status", sa.String(48), nullable=False, index=True),
        sa.Column("capture_source", sa.String(32), nullable=False, server_default="unknown"),
        sa.Column("timestamp_delta_seconds", sa.Float(), nullable=True),
        sa.Column("gps_accuracy_meters", sa.Float(), nullable=True),
        sa.Column("duplicate_media_match_id", postgresql.UUID(as_uuid=True), nullable=True),
        sa.Column("perceptual_similarity", sa.Float(), nullable=False, server_default="0.0"),
        sa.Column("indicators_json", postgresql.JSONB(), nullable=False, server_default="[]"),
        sa.Column("explanations_json", postgresql.JSONB(), nullable=False, server_default="[]"),
        sa.Column("operator_decision", sa.String(32), nullable=False, server_default="pending_review"),
        sa.Column("reviewed_by_name", sa.String(140), nullable=True),
        sa.Column("review_note", sa.Text(), nullable=True),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False, server_default=sa.text("now()")),
    )

    op.create_table(
        "visual_severity_assessments",
        sa.Column("id", postgresql.UUID(as_uuid=True), primary_key=True),
        sa.Column("incident_id", postgresql.UUID(as_uuid=True), sa.ForeignKey("incidents.id", ondelete="CASCADE"), nullable=False, index=True),
        sa.Column("report_id", postgresql.UUID(as_uuid=True), sa.ForeignKey("citizen_reports.id", ondelete="SET NULL"), nullable=True),
        sa.Column("version_number", sa.Integer(), nullable=False, server_default="1"),
        sa.Column("scene_classification", sa.String(64), nullable=False),
        sa.Column("severity_indicator", sa.String(64), nullable=False),
        sa.Column("reference_objects_json", postgresql.JSONB(), nullable=False, server_default="[]"),
        sa.Column("occlusion_evidence_json", postgresql.JSONB(), nullable=False, server_default="[]"),
        sa.Column("condition_flags_json", postgresql.JSONB(), nullable=False, server_default="[]"),
        sa.Column("image_quality_score", sa.Float(), nullable=False, server_default="0.0"),
        sa.Column("confidence", sa.Float(), nullable=False, server_default="0.0"),
        sa.Column("uncertainty_note", sa.Text(), nullable=False),
        sa.Column("human_review_recommended", sa.Boolean(), nullable=False, server_default=sa.text("true")),
        sa.Column("model_version", sa.String(64), nullable=False),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False, server_default=sa.text("now()")),
    )

    op.create_table(
        "crowd_corroboration_records",
        sa.Column("id", postgresql.UUID(as_uuid=True), primary_key=True),
        sa.Column("incident_id", postgresql.UUID(as_uuid=True), sa.ForeignKey("incidents.id", ondelete="CASCADE"), nullable=False, index=True),
        sa.Column("corroboration_level", sa.String(48), nullable=False, index=True),
        sa.Column("linked_report_count", sa.Integer(), nullable=False, server_default="1"),
        sa.Column("unique_reporter_count", sa.Integer(), nullable=False, server_default="1"),
        sa.Column("unique_media_digest_count", sa.Integer(), nullable=False, server_default="0"),
        sa.Column("suspicious_repeat_count", sa.Integer(), nullable=False, server_default="0"),
        sa.Column("confidence_boost", sa.Float(), nullable=False, server_default="0.0"),
        sa.Column("spatial_window_meters", sa.Float(), nullable=False, server_default="250.0"),
        sa.Column("time_window_minutes", sa.Integer(), nullable=False, server_default="120"),
        sa.Column("notes_json", postgresql.JSONB(), nullable=False, server_default="[]"),
        sa.Column("evaluated_at", sa.DateTime(timezone=True), nullable=False, server_default=sa.text("now()")),
    )

    op.create_table(
        "external_channel_messages",
        sa.Column("id", postgresql.UUID(as_uuid=True), primary_key=True),
        sa.Column("channel_type", sa.String(32), nullable=False, index=True),
        sa.Column("provider_message_id", sa.String(128), nullable=False, unique=True, index=True),
        sa.Column("sender_hash", sa.String(64), nullable=False),
        sa.Column("consent_confirmed", sa.Boolean(), nullable=False, server_default=sa.text("false")),
        sa.Column("processing_status", sa.String(32), nullable=False),
        sa.Column("linked_report_id", postgresql.UUID(as_uuid=True), sa.ForeignKey("citizen_reports.id", ondelete="SET NULL"), nullable=True),
        sa.Column("payload_sanitized_json", postgresql.JSONB(), nullable=False, server_default="{}"),
        sa.Column("message_timestamp", sa.DateTime(timezone=True), nullable=False),
        sa.Column("received_at", sa.DateTime(timezone=True), nullable=False, server_default=sa.text("now()")),
    )

    op.create_table(
        "location_resolution_records",
        sa.Column("id", postgresql.UUID(as_uuid=True), primary_key=True),
        sa.Column("report_id", postgresql.UUID(as_uuid=True), sa.ForeignKey("citizen_reports.id", ondelete="CASCADE"), nullable=False, index=True),
        sa.Column("raw_latitude", sa.Float(), nullable=False),
        sa.Column("raw_longitude", sa.Float(), nullable=False),
        sa.Column("gps_accuracy_meters", sa.Float(), nullable=True),
        sa.Column("resolution_status", sa.String(48), nullable=False),
        sa.Column("selected_road_name", sa.String(160), nullable=True),
        sa.Column("snapped_latitude", sa.Float(), nullable=True),
        sa.Column("snapped_longitude", sa.Float(), nullable=True),
        sa.Column("confidence", sa.Float(), nullable=False, server_default="0.0"),
        sa.Column("ambiguity_flags_json", postgresql.JSONB(), nullable=False, server_default="[]"),
        sa.Column("candidates_json", postgresql.JSONB(), nullable=False, server_default="[]"),
        sa.Column("algorithm_version", sa.String(48), nullable=False, server_default="RoadSnap-v1.0"),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False, server_default=sa.text("now()")),
    )

    op.create_table(
        "rainfall_context_observations",
        sa.Column("id", postgresql.UUID(as_uuid=True), primary_key=True),
        sa.Column("provider_code", sa.String(64), nullable=False, index=True),
        sa.Column("location_name", sa.String(140), nullable=False),
        sa.Column("rainfall_mm_hr", sa.Float(), nullable=False),
        sa.Column("observation_kind", sa.String(24), nullable=False),
        sa.Column("freshness_status", sa.String(24), nullable=False),
        sa.Column("observed_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("retrieved_at", sa.DateTime(timezone=True), nullable=False, server_default=sa.text("now()")),
        sa.Column("meta_json", postgresql.JSONB(), nullable=False, server_default="{}"),
    )

    op.create_table(
        "offline_submission_metadata",
        sa.Column("id", postgresql.UUID(as_uuid=True), primary_key=True),
        sa.Column("report_id", postgresql.UUID(as_uuid=True), sa.ForeignKey("citizen_reports.id", ondelete="CASCADE"), nullable=False, index=True),
        sa.Column("local_queue_id", sa.String(96), nullable=False),
        sa.Column("client_captured_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("synced_at", sa.DateTime(timezone=True), nullable=False, server_default=sa.text("now()")),
        sa.Column("delay_seconds", sa.Float(), nullable=False, server_default="0.0"),
        sa.Column("is_delayed_evidence", sa.Boolean(), nullable=False, server_default=sa.text("false")),
        sa.Column("user_reconfirmed", sa.Boolean(), nullable=False, server_default=sa.text("false")),
        sa.Column("compression_stats_json", postgresql.JSONB(), nullable=False, server_default="{}"),
    )

    op.create_table(
        "route_condition_assessments",
        sa.Column("id", postgresql.UUID(as_uuid=True), primary_key=True),
        sa.Column("corridor_name", sa.String(160), nullable=False, index=True),
        sa.Column("ward_name", sa.String(120), nullable=False),
        sa.Column("condition_status", sa.String(48), nullable=False),
        sa.Column("epistemic_label", sa.String(48), nullable=False),
        sa.Column("linked_incident_id", postgresql.UUID(as_uuid=True), nullable=True),
        sa.Column("freshness_minutes", sa.Float(), nullable=True),
        sa.Column("advisory_message", sa.Text(), nullable=False),
        sa.Column("assessed_at", sa.DateTime(timezone=True), nullable=False, server_default=sa.text("now()")),
    )


def downgrade() -> None:
    op.drop_table("route_condition_assessments")
    op.drop_table("offline_submission_metadata")
    op.drop_table("rainfall_context_observations")
    op.drop_table("location_resolution_records")
    op.drop_table("external_channel_messages")
    op.drop_table("crowd_corroboration_records")
    op.drop_table("visual_severity_assessments")
    op.drop_table("evidence_authenticity_assessments")

    for col in ("exif_summary_json", "dhash_hex", "server_received_at", "client_captured_at", "capture_source"):
        op.drop_column("media_assets", col)
    for col in (
        "snapping_status",
        "snapping_confidence",
        "snapped_road_name",
        "is_delayed_offline_submission",
        "client_captured_at",
    ):
        op.drop_column("citizen_reports", col)
