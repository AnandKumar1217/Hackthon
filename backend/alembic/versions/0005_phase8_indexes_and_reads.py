"""Phase 8 Per-User Notification Read Receipts & Missing Performance Indexes

Revision ID: 0005_phase8_indexes_and_reads
Revises: 0004_phase5_simulations
Create Date: 2026-12-09
"""
from typing import Sequence, Union

from alembic import op
import sqlalchemy as sa
from sqlalchemy.dialects import postgresql

revision: str = "0005_phase8_indexes_and_reads"
down_revision: Union[str, None] = "0004_phase5_simulations"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    op.create_table(
        "notification_reads",
        sa.Column("id", postgresql.UUID(as_uuid=True), primary_key=True),
        sa.Column(
            "notification_id",
            postgresql.UUID(as_uuid=True),
            sa.ForeignKey("notifications.id", ondelete="CASCADE"),
            nullable=False,
        ),
        sa.Column(
            "user_id",
            postgresql.UUID(as_uuid=True),
            sa.ForeignKey("users.id", ondelete="CASCADE"),
            nullable=False,
        ),
        sa.Column("read_at", sa.DateTime(timezone=True), nullable=False),
        sa.UniqueConstraint("notification_id", "user_id", name="uq_notification_read_user"),
    )
    op.create_index("ix_notification_reads_user_id", "notification_reads", ["user_id"])

    op.create_index("ix_incidents_ward_status", "incidents", ["ward_id", "status"])
    op.create_index("ix_incidents_deleted_fpi", "incidents", ["deleted_at", "fpi_score"])
    op.create_index("ix_incidents_created_at", "incidents", ["created_at"])

    op.create_index("ix_notifications_recipient_created", "notifications", ["recipient_user_id", "created_at"])
    op.create_index("ix_notifications_scope_created", "notifications", ["recipient_scope", "created_at"])

    op.create_index("ix_audit_logs_target_id", "audit_logs", ["target_id"])
    op.create_index("ix_response_events_inc_public_created", "response_events", ["incident_id", "is_public_to_citizen", "created_at"])
    op.create_index("ix_citizen_reports_user_reported", "citizen_reports", ["reporter_user_id", "deleted_at", "reported_at"])
    op.create_index("ix_ai_assessments_inc_version", "ai_assessments", ["incident_id", "version_number"])
    op.create_index("ix_risk_assessments_inc_version", "risk_assessments", ["incident_id", "version_number"])
    op.create_index("ix_assignments_team_status", "assignments", ["team_id", "status"])


def downgrade() -> None:
    op.drop_index("ix_assignments_team_status", table_name="assignments")
    op.drop_index("ix_risk_assessments_inc_version", table_name="risk_assessments")
    op.drop_index("ix_ai_assessments_inc_version", table_name="ai_assessments")
    op.drop_index("ix_citizen_reports_user_reported", table_name="citizen_reports")
    op.drop_index("ix_response_events_inc_public_created", table_name="response_events")
    op.drop_index("ix_audit_logs_target_id", table_name="audit_logs")
    op.drop_index("ix_notifications_scope_created", table_name="notifications")
    op.drop_index("ix_notifications_recipient_created", table_name="notifications")
    op.drop_index("ix_incidents_created_at", table_name="incidents")
    op.drop_index("ix_incidents_deleted_fpi", table_name="incidents")
    op.drop_index("ix_incidents_ward_status", table_name="incidents")
    op.drop_index("ix_notification_reads_user_id", table_name="notification_reads")
    op.drop_table("notification_reads")
