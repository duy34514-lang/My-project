"""add_chat_media_and_active_post

Revision ID: b4c2e1f9a830
Revises: 68a3103e084f
Create Date: 2026-12-14 22:50:00.000000

"""
from typing import Sequence, Union

from alembic import op
import sqlalchemy as sa


# revision identifiers, used by Alembic.
revision: str = "b4c2e1f9a830"
down_revision: Union[str, Sequence[str], None] = "68a3103e084f"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    """Upgrade schema."""
    op.add_column("chat_boxes", sa.Column("active_post_id", sa.BigInteger(), nullable=True))
    op.create_foreign_key(
        "fk_chat_boxes_active_post",
        "chat_boxes",
        "posts",
        ["active_post_id"],
        ["id"],
        ondelete="SET NULL",
    )

    op.add_column(
        "chat_messages",
        sa.Column(
            "message_type",
            sa.String(length=20),
            server_default="text",
            nullable=False,
        ),
    )
    op.add_column(
        "chat_messages",
        sa.Column("attachment_url", sa.String(length=255), nullable=True),
    )
    op.add_column(
        "chat_messages",
        sa.Column("attachment_name", sa.String(length=255), nullable=True),
    )
    op.add_column(
        "chat_messages",
        sa.Column("lat", sa.Numeric(precision=9, scale=6), nullable=True),
    )
    op.add_column(
        "chat_messages",
        sa.Column("lng", sa.Numeric(precision=9, scale=6), nullable=True),
    )
    op.create_check_constraint(
        "ck_chat_messages_type",
        "chat_messages",
        "message_type IN ('text', 'image', 'file', 'location')",
    )


def downgrade() -> None:
    """Downgrade schema."""
    op.drop_constraint("ck_chat_messages_type", "chat_messages", type_="check")
    op.drop_column("chat_messages", "lng")
    op.drop_column("chat_messages", "lat")
    op.drop_column("chat_messages", "attachment_name")
    op.drop_column("chat_messages", "attachment_url")
    op.drop_column("chat_messages", "message_type")

    op.drop_constraint("fk_chat_boxes_active_post", "chat_boxes", type_="foreignkey")
    op.drop_column("chat_boxes", "active_post_id")
