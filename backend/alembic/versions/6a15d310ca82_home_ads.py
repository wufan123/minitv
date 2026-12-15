"""Ordered homepage icon ads."""
import sqlalchemy as sa
from alembic import op
from sqlalchemy.dialects.postgresql import JSONB

revision = "6a15d310ca82"
down_revision = "a3c9f1e28b70"
branch_labels = None
depends_on = None


def upgrade():
    op.create_table(
        "home_ads",
        sa.Column("id", sa.Integer(), primary_key=True),
        sa.Column("enabled", sa.Boolean(), nullable=False),
        sa.Column("items", JSONB(), nullable=False),
    )


def downgrade():
    op.drop_table("home_ads")
