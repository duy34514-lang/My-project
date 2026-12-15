"""add_is_urgent_to_posts

Revision ID: c75584a72447
Revises: ddad787782b4
Create Date: 2026-12-07 12:08:55.191531

"""
from typing import Sequence, Union

from alembic import op
import sqlalchemy as sa


# revision identifiers, used by Alembic.
revision: str = 'c75584a72447'
down_revision: Union[str, Sequence[str], None] = 'ddad787782b4'
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    """Upgrade schema."""
    op.add_column(
        'posts',
        sa.Column('is_urgent', sa.Boolean(), server_default=sa.text('0'), nullable=False),
    )
    op.create_index(
        'ix_posts_urgent_feed',
        'posts',
        ['is_deleted', 'status', 'is_urgent', sa.literal_column('created_at DESC')],
        unique=False,
    )
    op.execute("UPDATE posts SET is_urgent = 1, status = 'open' WHERE status = 'urgent'")
    op.drop_constraint('ck_posts_status', 'posts', type_='check')
    op.create_check_constraint('ck_posts_status', 'posts', "status IN ('open', 'closed')")


def downgrade() -> None:
    """Downgrade schema."""
    op.drop_constraint('ck_posts_status', 'posts', type_='check')
    op.create_check_constraint(
        'ck_posts_status', 'posts', "status IN ('open', 'urgent', 'closed')"
    )
    op.drop_index('ix_posts_urgent_feed', table_name='posts')
    op.drop_column('posts', 'is_urgent')
