"""Phase 21 Data Governance, Retention, Legal Holds, Security Incidents & AI Human Oversight

Revision ID: 0007_phase21_governance
Revises: 0006_phase20_interoperability
Create Date: 2026-12-09
"""
from typing import Sequence, Union

from alembic import op
import sqlalchemy as sa
from sqlalchemy.dialects import postgresql

revision: str = "0007_phase21_governance"
down_revision: Union[str, None] = "0006_phase20_interoperability"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    op.add_column("media_assets", sa.Column("exif_stripped", sa.Boolean(), nullable=False, server_default=sa.true()))
    op.add_column("media_assets", sa.Column("evidence_sha256", sa.String(length=64), nullable=True))
    op.add_column("media_assets", sa.Column("anonymized_storage_key", sa.String(length=255), nullable=True))

    op.create_table(
        "data_retention_policies",
        sa.Column("id", postgresql.UUID(as_uuid=True), primary_key=True),
        sa.Column("policy_key", sa.String(64), unique=True, nullable=False, index=True),
        sa.Column("data_category", sa.String(120), nullable=False),
        sa.Column("classification", sa.String(40), nullable=False),
        sa.Column("retention_days", sa.Integer, nullable=False),
        sa.Column("anonymize_after_days", sa.Integer, nullable=True),
        sa.Column("legal_hold_supported", sa.Boolean, nullable=False, server_default=sa.true()),
        sa.Column("deletion_method", sa.Text, nullable=False),
        sa.Column("owner_role", sa.String(64), nullable=False),
        sa.Column("last_evaluated_at", sa.DateTime(timezone=True), nullable=True),
        sa.Column("notes", sa.Text, nullable=False, server_default=""),
    )

    op.create_table(
        "legal_holds",
        sa.Column("id", postgresql.UUID(as_uuid=True), primary_key=True),
        sa.Column("target_type", sa.String(32), nullable=False, index=True),  # incident | report | user
        sa.Column("target_id", sa.String(120), nullable=False, index=True),
        sa.Column("reason", sa.Text, nullable=False),
        sa.Column("authorized_by_user_id", postgresql.UUID(as_uuid=True), nullable=True),
        sa.Column("authorized_by_name", sa.String(140), nullable=False),
        sa.Column("is_active", sa.Boolean, nullable=False, server_default=sa.true(), index=True),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("released_at", sa.DateTime(timezone=True), nullable=True),
    )

    op.create_table(
        "deletion_requests",
        sa.Column("id", postgresql.UUID(as_uuid=True), primary_key=True),
        sa.Column("user_id", postgresql.UUID(as_uuid=True), nullable=False, index=True),
        sa.Column("requester_role", sa.String(32), nullable=False),
        sa.Column("reason", sa.Text, nullable=False, server_default="User privacy request"),
        sa.Column("status", sa.String(40), nullable=False, index=True),
        sa.Column("legal_hold_active", sa.Boolean, nullable=False, server_default=sa.false()),
        sa.Column("hold_reason", sa.Text, nullable=True),
        sa.Column("records_anonymized_count", sa.Integer, nullable=False, server_default="0"),
        sa.Column("requested_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("reviewed_at", sa.DateTime(timezone=True), nullable=True),
        sa.Column("reviewed_by_name", sa.String(140), nullable=True),
    )

    op.create_table(
        "security_incidents",
        sa.Column("id", postgresql.UUID(as_uuid=True), primary_key=True),
        sa.Column("incident_code", sa.String(48), unique=True, nullable=False, index=True),
        sa.Column("title", sa.String(220), nullable=False),
        sa.Column("severity", sa.String(24), nullable=False, index=True),
        sa.Column("status", sa.String(32), nullable=False, index=True),
        sa.Column("affected_classification", sa.String(40), nullable=False),
        sa.Column("summary", sa.Text, nullable=False),
        sa.Column("containment_actions", sa.Text, nullable=False, server_default="Pending containment"),
        sa.Column("notification_assessment", sa.Text, nullable=False, server_default="Requires legal & CERT-In assessment"),
        sa.Column("reported_by_name", sa.String(140), nullable=False),
        sa.Column("detected_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("resolved_at", sa.DateTime(timezone=True), nullable=True),
    )

    op.create_table(
        "ai_human_overrides",
        sa.Column("id", postgresql.UUID(as_uuid=True), primary_key=True),
        sa.Column("incident_id", postgresql.UUID(as_uuid=True), nullable=False, index=True),
        sa.Column("model_name", sa.String(120), nullable=False),
        sa.Column("model_version", sa.String(64), nullable=False),
        sa.Column("ai_recommendation", sa.String(160), nullable=False),
        sa.Column("human_decision", sa.String(160), nullable=False),
        sa.Column("override_reason_code", sa.String(64), nullable=False, index=True),
        sa.Column("justification", sa.Text, nullable=False),
        sa.Column("reviewer_user_id", postgresql.UUID(as_uuid=True), nullable=True),
        sa.Column("reviewer_name", sa.String(140), nullable=False),
        sa.Column("reviewer_role", sa.String(32), nullable=False),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False),
    )


def downgrade() -> None:
    op.drop_table("ai_human_overrides")
    op.drop_table("security_incidents")
    op.drop_table("deletion_requests")
    op.drop_table("legal_holds")
    op.drop_table("data_retention_policies")
    op.drop_column("media_assets", "anonymized_storage_key")
    op.drop_column("media_assets", "evidence_sha256")
    op.drop_column("media_assets", "exif_stripped")
