"""Persist per-library pins and branch navigation."""

import sqlalchemy as sa
from alembic import op

revision = "d4e5f6a70819"
down_revision = "c2d3e4f5a6b7"
branch_labels = None
depends_on = None


def upgrade():
    op.add_column(
        "conversations",
        sa.Column("pinned", sa.Boolean(), nullable=False, server_default=sa.false()),
    )
    op.add_column("conversations", sa.Column("parent_id", sa.String(36)))
    op.add_column("conversations", sa.Column("fork_turn", sa.Integer()))


def downgrade():
    for name in ("fork_turn", "parent_id", "pinned"):
        op.drop_column("conversations", name)
