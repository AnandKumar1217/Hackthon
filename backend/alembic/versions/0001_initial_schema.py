"""Initial FLOODGUARD Phase 2 schema (21 tables + conditional PostGIS spatial columns)

Revision ID: 0001_initial_schema
Revises:
Create Date: 2026-12-08
"""
from typing import Sequence, Union

from alembic import op
import sqlalchemy as sa
from sqlalchemy.dialects import postgresql

revision: str = "0001_initial_schema"
down_revision: Union[str, None] = None
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def _postgis_available(conn) -> bool:
    row = conn.execute(
        sa.text("SELECT 1 FROM pg_available_extensions WHERE name = 'postgis'")
    ).scalar()
    return bool(row)


def upgrade() -> None:
    conn = op.get_bind()
    has_postgis = _postgis_available(conn)
    if has_postgis:
        conn.execute(sa.text("CREATE EXTENSION IF NOT EXISTS postgis"))

    # 1. wards
    op.create_table(
        "wards",
        sa.Column("id", postgresql.UUID(as_uuid=True), primary_key=True),
        sa.Column("code", sa.String(32), nullable=False, unique=True),
        sa.Column("name", sa.String(140), nullable=False),
        sa.Column("zone", sa.String(80), nullable=False),
        sa.Column("ward_number", sa.Integer(), nullable=False, unique=True),
        sa.Column("population_estimate", sa.Integer(), nullable=False),
        sa.Column("vulnerability_index", sa.Integer(), nullable=False),
        sa.Column("drainage_bottleneck_score", sa.Integer(), nullable=False),
        sa.Column("latitude", sa.Float(), nullable=False),
        sa.Column("longitude", sa.Float(), nullable=False),
        sa.Column("map_x", sa.Float(), nullable=False),
        sa.Column("map_y", sa.Float(), nullable=False),
        sa.Column("elevation_meters", sa.Float(), nullable=False),
        sa.Column("sla_target_minutes", sa.Integer(), nullable=False, server_default="40"),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False),
    )
    op.create_index("ix_wards_code", "wards", ["code"])
    op.create_index("ix_wards_zone", "wards", ["zone"])
    op.create_index("ix_wards_lat_lng", "wards", ["latitude", "longitude"])

    # 2. departments
    op.create_table(
        "departments",
        sa.Column("id", postgresql.UUID(as_uuid=True), primary_key=True),
        sa.Column("code", sa.String(40), nullable=False, unique=True),
        sa.Column("name", sa.String(160), nullable=False),
        sa.Column("short_name", sa.String(64), nullable=False),
        sa.Column("responsibilities", sa.Text(), nullable=False),
        sa.Column("sla_minutes", sa.Integer(), nullable=False, server_default="35"),
        sa.Column("official_mapping_verified", sa.Boolean(), nullable=False, server_default="false"),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False),
    )
    op.create_index("ix_departments_code", "departments", ["code"])

    # 3. users
    user_role_enum = postgresql.ENUM(
        "CITIZEN", "RESPONDER", "OPERATOR", "ADMIN", name="user_role_enum", create_type=True
    )
    op.create_table(
        "users",
        sa.Column("id", postgresql.UUID(as_uuid=True), primary_key=True),
        sa.Column("email", sa.String(255), nullable=False, unique=True),
        sa.Column("phone", sa.String(32), nullable=True),
        sa.Column("full_name", sa.String(160), nullable=False),
        sa.Column("password_hash", sa.String(255), nullable=False),
        sa.Column("role", user_role_enum, nullable=False, server_default="CITIZEN"),
        sa.Column("ward_id", postgresql.UUID(as_uuid=True), sa.ForeignKey("wards.id", ondelete="SET NULL"), nullable=True),
        sa.Column("department_id", postgresql.UUID(as_uuid=True), sa.ForeignKey("departments.id", ondelete="SET NULL"), nullable=True),
        sa.Column("assigned_zones", postgresql.JSONB(), nullable=False, server_default="[]"),
        sa.Column("preferred_language", sa.String(8), nullable=False, server_default="en"),
        sa.Column("is_guest", sa.Boolean(), nullable=False, server_default="false"),
        sa.Column("is_active", sa.Boolean(), nullable=False, server_default="true"),
        sa.Column("is_verified_reporter", sa.Boolean(), nullable=False, server_default="false"),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("updated_at", sa.DateTime(timezone=True), nullable=False),
    )
    op.create_index("ix_users_email", "users", ["email"])
    op.create_index("ix_users_role", "users", ["role"])

    # 4. user_consents
    op.create_table(
        "user_consents",
        sa.Column("id", postgresql.UUID(as_uuid=True), primary_key=True),
        sa.Column("user_id", postgresql.UUID(as_uuid=True), sa.ForeignKey("users.id", ondelete="CASCADE"), nullable=False),
        sa.Column("consent_type", sa.String(64), nullable=False),
        sa.Column("policy_version", sa.String(32), nullable=False, server_default="v1.0"),
        sa.Column("granted", sa.Boolean(), nullable=False, server_default="true"),
        sa.Column("ip_address", sa.String(64), nullable=True),
        sa.Column("granted_at", sa.DateTime(timezone=True), nullable=False),
    )
    op.create_index("ix_user_consents_user_id", "user_consents", ["user_id"])

    # 5. refresh_tokens
    op.create_table(
        "refresh_tokens",
        sa.Column("id", postgresql.UUID(as_uuid=True), primary_key=True),
        sa.Column("user_id", postgresql.UUID(as_uuid=True), sa.ForeignKey("users.id", ondelete="CASCADE"), nullable=False),
        sa.Column("token_hash", sa.String(128), nullable=False, unique=True),
        sa.Column("family_id", postgresql.UUID(as_uuid=True), nullable=False),
        sa.Column("replaced_by_token_id", postgresql.UUID(as_uuid=True), nullable=True),
        sa.Column("revoked_at", sa.DateTime(timezone=True), nullable=True),
        sa.Column("expires_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("user_agent", sa.Text(), nullable=True),
    )
    op.create_index("ix_refresh_tokens_token_hash", "refresh_tokens", ["token_hash"])
    op.create_index("ix_refresh_tokens_user_active", "refresh_tokens", ["user_id", "revoked_at"])

    # 6. teams
    op.create_table(
        "teams",
        sa.Column("id", postgresql.UUID(as_uuid=True), primary_key=True),
        sa.Column("code", sa.String(40), nullable=False, unique=True),
        sa.Column("name", sa.String(140), nullable=False),
        sa.Column("department_id", postgresql.UUID(as_uuid=True), sa.ForeignKey("departments.id", ondelete="RESTRICT"), nullable=False),
        sa.Column("department_code", sa.String(40), nullable=False),
        sa.Column("vehicle_id", sa.String(40), nullable=False),
        sa.Column("crew_size", sa.Integer(), nullable=False, server_default="4"),
        sa.Column("equipment", postgresql.JSONB(), nullable=False, server_default="[]"),
        sa.Column("base_ward_id", postgresql.UUID(as_uuid=True), sa.ForeignKey("wards.id", ondelete="SET NULL"), nullable=True),
        sa.Column("status", sa.String(32), nullable=False, server_default="available"),
        sa.Column("active_incident_id", postgresql.UUID(as_uuid=True), nullable=True),
        sa.Column("latitude", sa.Float(), nullable=False),
        sa.Column("longitude", sa.Float(), nullable=False),
        sa.Column("map_x", sa.Float(), nullable=False),
        sa.Column("map_y", sa.Float(), nullable=False),
        sa.Column("updated_at", sa.DateTime(timezone=True), nullable=False),
    )
    op.create_index("ix_teams_code", "teams", ["code"])
    op.create_index("ix_teams_department_code", "teams", ["department_code"])
    op.create_index("ix_teams_status", "teams", ["status"])

    # 7. historical_hotspots
    op.create_table(
        "historical_hotspots",
        sa.Column("id", postgresql.UUID(as_uuid=True), primary_key=True),
        sa.Column("code", sa.String(32), nullable=False, unique=True),
        sa.Column("name", sa.String(180), nullable=False),
        sa.Column("ward_id", postgresql.UUID(as_uuid=True), sa.ForeignKey("wards.id", ondelete="CASCADE"), nullable=False),
        sa.Column("latitude", sa.Float(), nullable=False),
        sa.Column("longitude", sa.Float(), nullable=False),
        sa.Column("map_x", sa.Float(), nullable=False),
        sa.Column("map_y", sa.Float(), nullable=False),
        sa.Column("events_last_5_years", sa.Integer(), nullable=False),
        sa.Column("avg_peak_depth_cm", sa.Integer(), nullable=False),
        sa.Column("primary_cause", sa.Text(), nullable=False),
        sa.Column("recommended_mitigation", sa.Text(), nullable=False),
        sa.Column("risk_tier", sa.String(24), nullable=False),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False),
    )
    op.create_index("ix_historical_hotspots_ward_id", "historical_hotspots", ["ward_id"])

    # 8. citizen_reports
    op.create_table(
        "citizen_reports",
        sa.Column("id", postgresql.UUID(as_uuid=True), primary_key=True),
        sa.Column("reference_code", sa.String(40), nullable=False, unique=True),
        sa.Column("reporter_user_id", postgresql.UUID(as_uuid=True), sa.ForeignKey("users.id", ondelete="SET NULL"), nullable=True),
        sa.Column("reporter_display_name", sa.String(120), nullable=False),
        sa.Column("category", sa.String(64), nullable=False),
        sa.Column("title", sa.String(220), nullable=False),
        sa.Column("description", sa.Text(), nullable=False),
        sa.Column("ward_id", postgresql.UUID(as_uuid=True), sa.ForeignKey("wards.id", ondelete="SET NULL"), nullable=True),
        sa.Column("address_label", sa.String(240), nullable=False),
        sa.Column("latitude", sa.Float(), nullable=False),
        sa.Column("longitude", sa.Float(), nullable=False),
        sa.Column("location_accuracy_meters", sa.Float(), nullable=True),
        sa.Column("location_source", sa.String(24), nullable=False, server_default="manual"),
        sa.Column("map_x", sa.Float(), nullable=False),
        sa.Column("map_y", sa.Float(), nullable=False),
        sa.Column("voice_transcript", sa.Text(), nullable=True),
        sa.Column("consent_given", sa.Boolean(), nullable=False),
        sa.Column("submission_source", sa.String(32), nullable=False, server_default="citizen_app"),
        sa.Column("idempotency_key", sa.String(128), nullable=True, unique=True),
        sa.Column("report_status", sa.String(32), nullable=False, server_default="REPORTED"),
        sa.Column("reported_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("updated_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("deleted_at", sa.DateTime(timezone=True), nullable=True),
        sa.CheckConstraint("latitude >= -90 AND latitude <= 90", name="ck_report_lat_range"),
        sa.CheckConstraint("longitude >= -180 AND longitude <= 180", name="ck_report_lng_range"),
    )
    op.create_index("ix_citizen_reports_reference_code", "citizen_reports", ["reference_code"])
    op.create_index("ix_citizen_reports_reporter_user_id", "citizen_reports", ["reporter_user_id"])
    op.create_index("ix_citizen_reports_ward_id", "citizen_reports", ["ward_id"])
    op.create_index("ix_citizen_reports_lat_lng", "citizen_reports", ["latitude", "longitude"])

    # 9. media_assets
    op.create_table(
        "media_assets",
        sa.Column("id", postgresql.UUID(as_uuid=True), primary_key=True),
        sa.Column("report_id", postgresql.UUID(as_uuid=True), sa.ForeignKey("citizen_reports.id", ondelete="CASCADE"), nullable=False),
        sa.Column("uploaded_by_user_id", postgresql.UUID(as_uuid=True), sa.ForeignKey("users.id", ondelete="SET NULL"), nullable=True),
        sa.Column("media_type", sa.String(32), nullable=False, server_default="photo"),
        sa.Column("mime_type", sa.String(64), nullable=False),
        sa.Column("byte_size", sa.Integer(), nullable=False),
        sa.Column("storage_backend", sa.String(24), nullable=False, server_default="local"),
        sa.Column("storage_key", sa.String(255), nullable=True),
        sa.Column("inline_data_uri", sa.Text(), nullable=True),
        sa.Column("caption", sa.String(240), nullable=False),
        sa.Column("is_simulated_asset", sa.Boolean(), nullable=False, server_default="false"),
        sa.Column("captured_at", sa.DateTime(timezone=True), nullable=False),
    )
    op.create_index("ix_media_assets_report_id", "media_assets", ["report_id"])

    # 10. incidents
    op.create_table(
        "incidents",
        sa.Column("id", postgresql.UUID(as_uuid=True), primary_key=True),
        sa.Column("reference_code", sa.String(40), nullable=False, unique=True),
        sa.Column("title", sa.String(220), nullable=False),
        sa.Column("summary", sa.Text(), nullable=False),
        sa.Column("category", sa.String(64), nullable=False),
        sa.Column("severity", sa.String(24), nullable=False),
        sa.Column("status", sa.String(32), nullable=False, server_default="REPORTED"),
        sa.Column("ward_id", postgresql.UUID(as_uuid=True), sa.ForeignKey("wards.id", ondelete="RESTRICT"), nullable=False),
        sa.Column("address_label", sa.String(240), nullable=False),
        sa.Column("latitude", sa.Float(), nullable=False),
        sa.Column("longitude", sa.Float(), nullable=False),
        sa.Column("public_latitude", sa.Float(), nullable=False),
        sa.Column("public_longitude", sa.Float(), nullable=False),
        sa.Column("map_x", sa.Float(), nullable=False),
        sa.Column("map_y", sa.Float(), nullable=False),
        sa.Column("elevation_meters", sa.Float(), nullable=False, server_default="890"),
        sa.Column("recommended_department_code", sa.String(40), nullable=False),
        sa.Column("jurisdiction_confidence", sa.Float(), nullable=False, server_default="0.75"),
        sa.Column("jurisdiction_requires_verification", sa.Boolean(), nullable=False, server_default="true"),
        sa.Column("fpi_score", sa.Integer(), nullable=False, server_default="50"),
        sa.Column("rank_band", sa.String(32), nullable=False, server_default="P3-Scheduled"),
        sa.Column("merged_into_incident_id", postgresql.UUID(as_uuid=True), sa.ForeignKey("incidents.id", ondelete="SET NULL"), nullable=True),
        sa.Column("rejection_reason", sa.Text(), nullable=True),
        sa.Column("close_reason", sa.Text(), nullable=True),
        sa.Column("is_demo_data", sa.Boolean(), nullable=False, server_default="true"),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("updated_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("deleted_at", sa.DateTime(timezone=True), nullable=True),
        sa.CheckConstraint("latitude >= -90 AND latitude <= 90", name="ck_incident_lat_range"),
        sa.CheckConstraint("longitude >= -180 AND longitude <= 180", name="ck_incident_lng_range"),
    )
    op.create_index("ix_incidents_reference_code", "incidents", ["reference_code"])
    op.create_index("ix_incidents_status", "incidents", ["status"])
    op.create_index("ix_incidents_severity", "incidents", ["severity"])
    op.create_index("ix_incidents_fpi_score", "incidents", ["fpi_score"])
    op.create_index("ix_incidents_lat_lng", "incidents", ["latitude", "longitude"])

    # 11. incident_reports
    op.create_table(
        "incident_reports",
        sa.Column("id", postgresql.UUID(as_uuid=True), primary_key=True),
        sa.Column("incident_id", postgresql.UUID(as_uuid=True), sa.ForeignKey("incidents.id", ondelete="CASCADE"), nullable=False),
        sa.Column("report_id", postgresql.UUID(as_uuid=True), sa.ForeignKey("citizen_reports.id", ondelete="CASCADE"), nullable=False),
        sa.Column("linked_by_user_id", postgresql.UUID(as_uuid=True), nullable=True),
        sa.Column("link_reason", sa.String(80), nullable=False, server_default="initial_submission"),
        sa.Column("linked_at", sa.DateTime(timezone=True), nullable=False),
        sa.UniqueConstraint("incident_id", "report_id", name="uq_incident_report"),
    )
    op.create_index("ix_incident_reports_incident_id", "incident_reports", ["incident_id"])
    op.create_index("ix_incident_reports_report_id", "incident_reports", ["report_id"])

    # 12. incident_evidence
    op.create_table(
        "incident_evidence",
        sa.Column("id", postgresql.UUID(as_uuid=True), primary_key=True),
        sa.Column("incident_id", postgresql.UUID(as_uuid=True), sa.ForeignKey("incidents.id", ondelete="CASCADE"), nullable=False),
        sa.Column("media_asset_id", postgresql.UUID(as_uuid=True), sa.ForeignKey("media_assets.id", ondelete="SET NULL"), nullable=True),
        sa.Column("source_report_id", postgresql.UUID(as_uuid=True), sa.ForeignKey("citizen_reports.id", ondelete="SET NULL"), nullable=True),
        sa.Column("evidence_type", sa.String(32), nullable=False, server_default="photo"),
        sa.Column("caption", sa.String(240), nullable=False),
        sa.Column("transcript", sa.Text(), nullable=True),
        sa.Column("added_by_role", sa.String(32), nullable=False, server_default="CITIZEN"),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False),
    )
    op.create_index("ix_incident_evidence_incident_id", "incident_evidence", ["incident_id"])

    # 13. ai_assessments
    op.create_table(
        "ai_assessments",
        sa.Column("id", postgresql.UUID(as_uuid=True), primary_key=True),
        sa.Column("incident_id", postgresql.UUID(as_uuid=True), sa.ForeignKey("incidents.id", ondelete="CASCADE"), nullable=False),
        sa.Column("version_number", sa.Integer(), nullable=False, server_default="1"),
        sa.Column("vision_model_version", sa.String(64), nullable=False),
        sa.Column("detected_depth_cm_estimate", sa.Integer(), nullable=False),
        sa.Column("depth_uncertainty_cm", sa.Integer(), nullable=False),
        sa.Column("water_coverage_pct", sa.Integer(), nullable=False),
        sa.Column("detected_category", sa.String(64), nullable=False),
        sa.Column("severity_recommendation", sa.String(24), nullable=False),
        sa.Column("confidence_score", sa.Float(), nullable=False),
        sa.Column("exposure_range_min", sa.Integer(), nullable=False),
        sa.Column("exposure_range_max", sa.Integer(), nullable=False),
        sa.Column("critical_assets_nearby", postgresql.JSONB(), nullable=False, server_default="[]"),
        sa.Column("duplicate_cluster_id", sa.String(64), nullable=True),
        sa.Column("duplicate_similarity_score", sa.Float(), nullable=True),
        sa.Column("explanation_summary", sa.Text(), nullable=False),
        sa.Column("is_advisory_only", sa.Boolean(), nullable=False, server_default="true"),
        sa.Column("evaluated_at", sa.DateTime(timezone=True), nullable=False),
    )
    op.create_index("ix_ai_assessments_incident_id", "ai_assessments", ["incident_id"])

    # 14. risk_assessments
    op.create_table(
        "risk_assessments",
        sa.Column("id", postgresql.UUID(as_uuid=True), primary_key=True),
        sa.Column("incident_id", postgresql.UUID(as_uuid=True), sa.ForeignKey("incidents.id", ondelete="CASCADE"), nullable=False),
        sa.Column("version_number", sa.Integer(), nullable=False, server_default="1"),
        sa.Column("life_safety_severity_score", sa.Integer(), nullable=False),
        sa.Column("potential_exposure_score", sa.Integer(), nullable=False),
        sa.Column("flood_intensity_score", sa.Integer(), nullable=False),
        sa.Column("critical_infra_impact_score", sa.Integer(), nullable=False),
        sa.Column("evidence_confidence_score", sa.Integer(), nullable=False),
        sa.Column("emergency_override_applied", sa.Boolean(), nullable=False, server_default="false"),
        sa.Column("emergency_override_reason", sa.Text(), nullable=True),
        sa.Column("fpi_score", sa.Integer(), nullable=False),
        sa.Column("rank_band", sa.String(32), nullable=False),
        sa.Column("weights_used", postgresql.JSONB(), nullable=False),
        sa.Column("weights_disclaimer", sa.Text(), nullable=False),
        sa.Column("factors", postgresql.JSONB(), nullable=False),
        sa.Column("explanation", sa.Text(), nullable=False),
        sa.Column("computed_at", sa.DateTime(timezone=True), nullable=False),
    )
    op.create_index("ix_risk_assessments_incident_id", "risk_assessments", ["incident_id"])

    # 15. assignments
    op.create_table(
        "assignments",
        sa.Column("id", postgresql.UUID(as_uuid=True), primary_key=True),
        sa.Column("incident_id", postgresql.UUID(as_uuid=True), sa.ForeignKey("incidents.id", ondelete="CASCADE"), nullable=False),
        sa.Column("team_id", postgresql.UUID(as_uuid=True), sa.ForeignKey("teams.id", ondelete="RESTRICT"), nullable=False),
        sa.Column("department_code", sa.String(40), nullable=False),
        sa.Column("assigned_by_user_id", postgresql.UUID(as_uuid=True), sa.ForeignKey("users.id", ondelete="SET NULL"), nullable=True),
        sa.Column("assigned_by_name", sa.String(140), nullable=False),
        sa.Column("eta_minutes", sa.Integer(), nullable=False, server_default="15"),
        sa.Column("status", sa.String(32), nullable=False, server_default="active"),
        sa.Column("notes", sa.Text(), nullable=True),
        sa.Column("reassigned_from_assignment_id", postgresql.UUID(as_uuid=True), nullable=True),
        sa.Column("assigned_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("completed_at", sa.DateTime(timezone=True), nullable=True),
    )
    op.create_index("ix_assignments_incident_id", "assignments", ["incident_id"])
    op.create_index("ix_assignments_team_id", "assignments", ["team_id"])

    # 16. response_events
    op.create_table(
        "response_events",
        sa.Column("id", postgresql.UUID(as_uuid=True), primary_key=True),
        sa.Column("incident_id", postgresql.UUID(as_uuid=True), sa.ForeignKey("incidents.id", ondelete="CASCADE"), nullable=False),
        sa.Column("report_id", postgresql.UUID(as_uuid=True), sa.ForeignKey("citizen_reports.id", ondelete="SET NULL"), nullable=True),
        sa.Column("actor_user_id", postgresql.UUID(as_uuid=True), nullable=True),
        sa.Column("actor_name", sa.String(140), nullable=False),
        sa.Column("actor_role", sa.String(64), nullable=False),
        sa.Column("event_type", sa.String(48), nullable=False),
        sa.Column("title", sa.String(200), nullable=False),
        sa.Column("description", sa.Text(), nullable=False),
        sa.Column("is_public_to_citizen", sa.Boolean(), nullable=False, server_default="true"),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False),
    )
    op.create_index("ix_response_events_incident_id", "response_events", ["incident_id"])
    op.create_index("ix_response_events_created_at", "response_events", ["created_at"])

    # 17. official_complaints
    op.create_table(
        "official_complaints",
        sa.Column("id", postgresql.UUID(as_uuid=True), primary_key=True),
        sa.Column("incident_id", postgresql.UUID(as_uuid=True), sa.ForeignKey("incidents.id", ondelete="CASCADE"), nullable=False),
        sa.Column("package_reference", sa.String(48), nullable=False, unique=True),
        sa.Column("external_reference_id", sa.String(64), nullable=True),
        sa.Column("gateway_name", sa.String(120), nullable=False),
        sa.Column("integration_status", sa.String(32), nullable=False, server_default="NOT_CONNECTED"),
        sa.Column("department_code", sa.String(40), nullable=False),
        sa.Column("title", sa.String(220), nullable=False),
        sa.Column("summary", sa.Text(), nullable=False),
        sa.Column("payload_snapshot", postgresql.JSONB(), nullable=False, server_default="{}"),
        sa.Column("evidence_count", sa.Integer(), nullable=False, server_default="0"),
        sa.Column("status", sa.String(32), nullable=False, server_default="PREPARED"),
        sa.Column("created_by_name", sa.String(140), nullable=False),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("updated_at", sa.DateTime(timezone=True), nullable=False),
    )
    op.create_index("ix_official_complaints_incident_id", "official_complaints", ["incident_id"])

    # 18. notifications
    op.create_table(
        "notifications",
        sa.Column("id", postgresql.UUID(as_uuid=True), primary_key=True),
        sa.Column("recipient_user_id", postgresql.UUID(as_uuid=True), sa.ForeignKey("users.id", ondelete="CASCADE"), nullable=True),
        sa.Column("recipient_scope", sa.String(24), nullable=False, server_default="all"),
        sa.Column("category", sa.String(48), nullable=False),
        sa.Column("severity", sa.String(24), nullable=False),
        sa.Column("title", sa.String(220), nullable=False),
        sa.Column("message", sa.Text(), nullable=False),
        sa.Column("ward_id", postgresql.UUID(as_uuid=True), nullable=True),
        sa.Column("incident_id", postgresql.UUID(as_uuid=True), nullable=True),
        sa.Column("is_forecast_advisory", sa.Boolean(), nullable=False, server_default="false"),
        sa.Column("is_read", sa.Boolean(), nullable=False, server_default="false"),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False),
    )
    op.create_index("ix_notifications_scope", "notifications", ["recipient_scope"])

    # 19. audit_logs
    op.create_table(
        "audit_logs",
        sa.Column("id", postgresql.UUID(as_uuid=True), primary_key=True),
        sa.Column("actor_user_id", postgresql.UUID(as_uuid=True), nullable=True),
        sa.Column("actor_name", sa.String(140), nullable=False),
        sa.Column("actor_role", sa.String(48), nullable=False),
        sa.Column("action", sa.String(80), nullable=False),
        sa.Column("target_id", sa.String(120), nullable=False),
        sa.Column("details", sa.Text(), nullable=False),
        sa.Column("metadata_json", postgresql.JSONB(), nullable=False, server_default="{}"),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False),
    )
    op.create_index("ix_audit_logs_action", "audit_logs", ["action"])
    op.create_index("ix_audit_logs_created_at", "audit_logs", ["created_at"])

    # 20. data_sources
    op.create_table(
        "data_sources",
        sa.Column("id", postgresql.UUID(as_uuid=True), primary_key=True),
        sa.Column("code", sa.String(48), nullable=False, unique=True),
        sa.Column("name", sa.String(180), nullable=False),
        sa.Column("provider", sa.String(160), nullable=False),
        sa.Column("category", sa.String(48), nullable=False),
        sa.Column("connection_state", sa.String(48), nullable=False),
        sa.Column("last_sync_label", sa.String(120), nullable=False),
        sa.Column("coverage_note", sa.Text(), nullable=False),
        sa.Column("honesty_disclosure", sa.Text(), nullable=False),
        sa.Column("updated_at", sa.DateTime(timezone=True), nullable=False),
    )

    # 21. source_observations
    op.create_table(
        "source_observations",
        sa.Column("id", postgresql.UUID(as_uuid=True), primary_key=True),
        sa.Column("data_source_id", postgresql.UUID(as_uuid=True), sa.ForeignKey("data_sources.id", ondelete="CASCADE"), nullable=False),
        sa.Column("ward_id", postgresql.UUID(as_uuid=True), sa.ForeignKey("wards.id", ondelete="SET NULL"), nullable=True),
        sa.Column("metric_name", sa.String(80), nullable=False),
        sa.Column("metric_value", sa.Float(), nullable=False),
        sa.Column("unit", sa.String(32), nullable=False),
        sa.Column("is_simulated", sa.Boolean(), nullable=False, server_default="true"),
        sa.Column("observed_at", sa.DateTime(timezone=True), nullable=False),
    )
    op.create_index("ix_source_obs_source_time", "source_observations", ["data_source_id", "observed_at"])

    # Optional PostGIS Geography columns + GIST indexes when PostGIS extension exists
    if has_postgis:
        for table in ["wards", "teams", "citizen_reports", "incidents", "historical_hotspots"]:
            conn.execute(
                sa.text(
                    f"ALTER TABLE {table} ADD COLUMN IF NOT EXISTS geom geography(Point, 4326) "
                    f"GENERATED ALWAYS AS (ST_SetSRID(ST_MakePoint(longitude, latitude), 4326)::geography) STORED"
                )
            )
            conn.execute(
                sa.text(f"CREATE INDEX IF NOT EXISTS ix_{table}_geom_gist ON {table} USING GIST (geom)")
            )


def downgrade() -> None:
    tables = [
        "source_observations",
        "data_sources",
        "audit_logs",
        "notifications",
        "official_complaints",
        "response_events",
        "assignments",
        "risk_assessments",
        "ai_assessments",
        "incident_evidence",
        "incident_reports",
        "incidents",
        "media_assets",
        "citizen_reports",
        "historical_hotspots",
        "teams",
        "refresh_tokens",
        "user_consents",
        "users",
        "departments",
        "wards",
    ]
    for t in tables:
        op.drop_table(t)
    op.execute("DROP TYPE IF EXISTS user_role_enum")
