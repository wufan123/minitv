"""Independent polymorphic translations table for backend-configured text."""

import sqlalchemy as sa
from alembic import op

revision = "7b2e9d4c1f05"
down_revision = "6a15d310ca82"
branch_labels = None
depends_on = None


def upgrade():
    op.create_table(
        "translations",
        sa.Column("id", sa.BigInteger(), primary_key=True, autoincrement=True),
        sa.Column("entity_type", sa.String(32), nullable=False),
        sa.Column("entity_id", sa.String(64), nullable=False),
        sa.Column("entity_field", sa.String(32), nullable=False),
        sa.Column("locale", sa.String(8), nullable=False),
        sa.Column("value", sa.Text(), nullable=False, server_default=""),
        sa.Column("created_at", sa.DateTime(timezone=True), server_default=sa.func.now(), nullable=False),
        sa.Column("updated_at", sa.DateTime(timezone=True), server_default=sa.func.now(), nullable=False),
        sa.UniqueConstraint(
            "entity_type",
            "entity_id",
            "entity_field",
            "locale",
            name="uq_translations_entity_field_locale",
        ),
    )
    op.create_index("ix_translations_entity_locale", "translations", ["entity_type", "locale"])


def downgrade():
    op.drop_index("ix_translations_entity_locale", table_name="translations")
    op.drop_table("translations")
