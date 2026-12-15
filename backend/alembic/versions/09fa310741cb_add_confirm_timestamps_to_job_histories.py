"""add_confirm_timestamps_to_job_histories

Revision ID: 09fa310741cb
Revises: 6fe4fcb4671c
Create Date: 2026-12-11 18:25:23.890295

"""
from typing import Sequence, Union

from alembic import op
import sqlalchemy as sa


# revision identifiers, used by Alembic.
revision: str = '09fa310741cb'
down_revision: Union[str, Sequence[str], None] = '6fe4fcb4671c'
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    """Upgrade schema."""
    op.add_column("job_histories", sa.Column("checkin_confirmed_at", sa.DateTime(), nullable=True))
    op.add_column("job_histories", sa.Column("checkout_confirmed_at", sa.DateTime(), nullable=True))


def downgrade() -> None:
    """Downgrade schema."""
    op.drop_column("job_histories", "checkout_confirmed_at")
    op.drop_column("job_histories", "checkin_confirmed_at")
