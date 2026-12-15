"""add_bank_fields_to_wallets

Revision ID: c9d4a2b71e10
Revises: b4c2e1f9a830
Create Date: 2026-12-15 11:00:00.000000

"""
from typing import Sequence, Union

from alembic import op
import sqlalchemy as sa


# revision identifiers, used by Alembic.
revision: str = "c9d4a2b71e10"
down_revision: Union[str, Sequence[str], None] = "b4c2e1f9a830"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    """Upgrade schema."""
    op.add_column("wallets", sa.Column("bank_name", sa.String(length=80), nullable=True))
    op.add_column(
        "wallets", sa.Column("bank_account_number", sa.String(length=40), nullable=True)
    )
    op.add_column(
        "wallets", sa.Column("bank_account_holder", sa.String(length=120), nullable=True)
    )


def downgrade() -> None:
    """Downgrade schema."""
    op.drop_column("wallets", "bank_account_holder")
    op.drop_column("wallets", "bank_account_number")
    op.drop_column("wallets", "bank_name")
