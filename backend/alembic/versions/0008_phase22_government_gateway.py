"""Phase 22 Smart City & Government Integration Gateway Tables

Revision ID: 0008_phase22_government_gateway
Revises: 0007_phase21_governance
Create Date: 2026-12-09
"""
from typing import Sequence, Union

from alembic import op
import sqlalchemy as sa
from sqlalchemy.dialects import postgresql

revision: str = "0008_phase22_government_gateway"
down_revision: Union[str, None] = "0007_phase21_governance"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    op.create_table(
        "agency_routing_rules",
        sa.Column("id", postgresql.UUID(as_uuid=True), primary_key=True),
        sa.Column("rule_code", sa.String(64), nullable=False, index=True),
        sa.Column("version", sa.String(24), nullable=False),
        sa.Column("category", sa.String(64), nullable=False, index=True),
        sa.Column("zone", sa.String(64), nullable=False, server_default="ALL"),
        sa.Column("severity_min", sa.String(24), nullable=False, server_default="low"),
        sa.Column("target_department_code", sa.String(48), nullable=False),
        sa.Column("secondary_department_codes", postgresql.JSONB, nullable=False, server_default="[]"),
        sa.Column("escalation_department_code", sa.String(48), nullable=True),
        sa.Column("priority_weight", sa.Integer, nullable=False, server_default="100"),
        sa.Column("official_verified", sa.Boolean, nullable=False, server_default=sa.false()),
        sa.Column("is_active", sa.Boolean, nullable=False, server_default=sa.true()),
        sa.Column("effective_from", sa.DateTime(timezone=True), nullable=False),
        sa.Column("effective_to", sa.DateTime(timezone=True), nullable=True),
        sa.Column("notes", sa.Text, nullable=False, server_default=""),
        sa.UniqueConstraint("rule_code", "version", name="uq_routing_rule_version"),
    )

    op.create_table(
        "integration_outbox_events",
        sa.Column("id", postgresql.UUID(as_uuid=True), primary_key=True),
        sa.Column("idempotency_key", sa.String(128), unique=True, nullable=False, index=True),
        sa.Column("correlation_id", sa.String(64), nullable=False, index=True),
        sa.Column("event_type", sa.String(64), nullable=False, index=True),
        sa.Column("event_version", sa.String(16), nullable=False, server_default="1.0"),
        sa.Column("target_provider_code", sa.String(64), nullable=False, index=True),
        sa.Column("payload_json", postgresql.JSONB, nullable=False, server_default="{}"),
        sa.Column("hmac_signature", sa.String(128), nullable=False),
        sa.Column("delivery_status", sa.String(32), nullable=False, index=True),
        sa.Column("attempt_count", sa.Integer, nullable=False, server_default="0"),
        sa.Column("max_attempts", sa.Integer, nullable=False, server_default="3"),
        sa.Column("last_error", sa.Text, nullable=True),
        sa.Column("is_simulated", sa.Boolean, nullable=False, server_default=sa.false()),
        sa.Column("next_retry_at", sa.DateTime(timezone=True), nullable=True),
        sa.Column("delivered_at", sa.DateTime(timezone=True), nullable=True),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False, index=True),
    )

    op.create_table(
        "government_gateway_audits",
        sa.Column("id", postgresql.UUID(as_uuid=True), primary_key=True),
        sa.Column("provider_code", sa.String(64), nullable=False, index=True),
        sa.Column("operation", sa.String(64), nullable=False),
        sa.Column("correlation_id", sa.String(64), nullable=False, index=True),
        sa.Column("idempotency_key", sa.String(128), nullable=True),
        sa.Column("status", sa.String(40), nullable=False, index=True),
        sa.Column("is_simulated", sa.Boolean, nullable=False, server_default=sa.false()),
        sa.Column("actor_user_id", postgresql.UUID(as_uuid=True), nullable=True),
        sa.Column("actor_role", sa.String(48), nullable=False),
        sa.Column("summary", sa.Text, nullable=False),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False, index=True),
    )


def downgrade() -> None:
    op.drop_table("government_gateway_audits")
    op.drop_table("integration_outbox_events")
    op.drop_table("agency_routing_rules")
