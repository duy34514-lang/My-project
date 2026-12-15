"""add_released_at_to_job_histories

Revision ID: 68a3103e084f
Revises: 09fa310741cb
Create Date: 2026-12-11 18:52:27.296603

"""
from typing import Sequence, Union

from alembic import op
import sqlalchemy as sa


# revision identifiers, used by Alembic.
revision: str = '68a3103e084f'
down_revision: Union[str, Sequence[str], None] = '09fa310741cb'
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    """Upgrade schema."""
    op.add_column("job_histories", sa.Column("released_at", sa.DateTime(), nullable=True))


def downgrade() -> None:
    """Downgrade schema."""
    op.drop_column("job_histories", "released_at")
