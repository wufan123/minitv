"""Single-row feature switches table (starting with platform language toggles)."""

import sqlalchemy as sa
from alembic import op
from sqlalchemy.dialects.postgresql import JSONB

revision = "8c3f1a6e9d12"
down_revision = "7b2e9d4c1f05"
branch_labels = None
depends_on = None


def upgrade():
    op.create_table(
        "feature_switches",
        sa.Column("id", sa.Integer(), primary_key=True),
        sa.Column("config", JSONB(), nullable=False, server_default=sa.text("'{}'::jsonb")),
        sa.Column("updated_by", sa.BigInteger(), nullable=True),
        sa.Column("updated_at", sa.DateTime(timezone=True), server_default=sa.func.now(), nullable=False),
    )


def downgrade():
    op.drop_table("feature_switches")
