"""Phase 20 Geospatial Interoperability Exchange Provenance & Governance Log

Revision ID: 0006_phase20_interoperability
Revises: 0005_phase8_indexes_and_reads
Create Date: 2026-12-09
"""
from typing import Sequence, Union

from alembic import op
import sqlalchemy as sa
from sqlalchemy.dialects import postgresql

revision: str = "0006_phase20_interoperability"
down_revision: Union[str, None] = "0005_phase8_indexes_and_reads"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    op.create_table(
        "interoperability_exchanges",
        sa.Column("id", postgresql.UUID(as_uuid=True), primary_key=True),
        sa.Column("direction", sa.String(16), nullable=False, index=True),  # import | export | validate
        sa.Column("standard_name", sa.String(64), nullable=False, index=True),
        sa.Column("dataset_key", sa.String(80), nullable=False, index=True),
        sa.Column("source_classification", sa.String(32), nullable=False),
        sa.Column("source_owner", sa.String(180), nullable=False),
        sa.Column("source_identifier", sa.String(180), nullable=False, server_default=""),
        sa.Column("source_url", sa.Text, nullable=False, server_default=""),
        sa.Column("licence", sa.String(140), nullable=False),
        sa.Column("original_crs", sa.String(64), nullable=False, server_default="EPSG:4326"),
        sa.Column("target_crs", sa.String(64), nullable=False, server_default="EPSG:4326"),
        sa.Column("spatial_coverage", sa.String(180), nullable=False, server_default="Bengaluru"),
        sa.Column("temporal_coverage", sa.String(120), nullable=False, server_default="N/A"),
        sa.Column("resolution_or_units", sa.String(120), nullable=False, server_default="N/A"),
        sa.Column("acquisition_timestamp", sa.DateTime(timezone=True), nullable=True),
        sa.Column("imported_or_exported_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("transformation_history", postgresql.JSONB, nullable=False, server_default="[]"),
        sa.Column("validation_status", sa.String(32), nullable=False, index=True),
        sa.Column("records_accepted", sa.Integer, nullable=False, server_default="0"),
        sa.Column("records_rejected", sa.Integer, nullable=False, server_default="0"),
        sa.Column("validation_errors", postgresql.JSONB, nullable=False, server_default="[]"),
        sa.Column("actor_user_id", postgresql.UUID(as_uuid=True), nullable=True),
        sa.Column("actor_name", sa.String(140), nullable=False, server_default="system"),
        sa.Column("actor_role", sa.String(32), nullable=False, server_default="SYSTEM"),
        sa.Column("metadata_json", postgresql.JSONB, nullable=False, server_default="{}"),
    )
    op.create_index("ix_interop_exchanges_time", "interoperability_exchanges", ["imported_or_exported_at"])


def downgrade() -> None:
    op.drop_index("ix_interop_exchanges_time", table_name="interoperability_exchanges")
    op.drop_table("interoperability_exchanges")
