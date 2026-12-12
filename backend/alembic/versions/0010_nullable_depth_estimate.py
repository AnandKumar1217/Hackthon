"""Make AI flood depth estimates nullable with explicit unmeasurable status

Revision ID: 0010_nullable_depth_estimate
Revises: 0009_post_release_sprint
Create Date: 2026-12-09
"""
from alembic import op
import sqlalchemy as sa


revision = "0010_nullable_depth_estimate"
down_revision = "0009_post_release_sprint"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.alter_column("ai_assessments", "detected_depth_cm_estimate", existing_type=sa.Integer(), nullable=True)
    op.alter_column("ai_assessments", "depth_uncertainty_cm", existing_type=sa.Integer(), nullable=True)
    op.execute(
        "UPDATE ai_assessments SET detected_depth_cm_estimate = NULL, depth_uncertainty_cm = NULL "
        "WHERE detected_depth_cm_estimate = 0"
    )


def downgrade() -> None:
    op.execute(
        "UPDATE ai_assessments SET detected_depth_cm_estimate = COALESCE(detected_depth_cm_estimate, 0), "
        "depth_uncertainty_cm = COALESCE(depth_uncertainty_cm, 0)"
    )
    op.alter_column("ai_assessments", "depth_uncertainty_cm", existing_type=sa.Integer(), nullable=False)
    op.alter_column("ai_assessments", "detected_depth_cm_estimate", existing_type=sa.Integer(), nullable=False)
