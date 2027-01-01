"""Preserve display metadata when branching without duplicating run accounting."""

import sqlalchemy as sa
from alembic import op

revision = "e5f6a708192a"
down_revision = "d4e5f6a70819"
branch_labels = None
depends_on = None


def upgrade():
    op.add_column("conversation_messages", sa.Column("render_snapshot", sa.JSON()))


def downgrade():
    op.drop_column("conversation_messages", "render_snapshot")
