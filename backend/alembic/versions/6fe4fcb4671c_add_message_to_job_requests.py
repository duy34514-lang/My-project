"""add_message_to_job_requests

Revision ID: 6fe4fcb4671c
Revises: c75584a72447
Create Date: 2026-12-11 17:54:44.011272

"""
from typing import Sequence, Union

from alembic import op
import sqlalchemy as sa


# revision identifiers, used by Alembic.
revision: str = '6fe4fcb4671c'
down_revision: Union[str, Sequence[str], None] = 'c75584a72447'
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    """Upgrade schema."""
    op.add_column("job_requests", sa.Column("message", sa.Text(), nullable=True))


def downgrade() -> None:
    """Downgrade schema."""
    op.drop_column("job_requests", "message")
