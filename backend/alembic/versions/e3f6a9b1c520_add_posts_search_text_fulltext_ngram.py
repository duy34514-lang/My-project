"""add_posts_search_text_fulltext_ngram

Revision ID: e3f6a9b1c520
Revises: d2e5f8a3b410
Create Date: 2026-12-15 22:25:00.000000

"""
from typing import Sequence, Union

from alembic import op
import sqlalchemy as sa

from app.services.search_query import build_post_search_text


# revision identifiers, used by Alembic.
revision: str = "e3f6a9b1c520"
down_revision: Union[str, Sequence[str], None] = "d2e5f8a3b410"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    """Add normalized search_text column, backfill rows, and create FULLTEXT ngram index."""
    op.add_column("posts", sa.Column("search_text", sa.Text(), nullable=True))

    conn = op.get_bind()
    rows = conn.execute(
        sa.text(
            """
            SELECT p.id, p.title, p.content, p.work_address, p.note,
                   p.post_type, p.is_urgent, p.is_guaranteed, p.wage_amount,
                   u.username
            FROM posts p
            LEFT JOIN users u ON u.id = p.user_id
            """
        )
    ).fetchall()

    inspector = sa.inspect(conn)
    existing_cols = [col["name"] for col in inspector.get_columns("posts")]
    if "search_text" not in existing_cols:
        op.add_column("posts", sa.Column(
            "search_text", sa.Text(), nullable=True))

    for row in rows:
        search_val = build_post_search_text(
            title=row.title,
            content=row.content,
            work_address=row.work_address,
            note=row.note,
            author_name=row.username,
            post_type=row.post_type,
            is_urgent=bool(row.is_urgent),
            is_guaranteed=bool(row.is_guaranteed),
            wage_amount=row.wage_amount,
        )
        conn.execute(
            sa.text("UPDATE posts SET search_text = :st WHERE id = :pid"),
            {"st": search_val, "pid": row.id},
        )

    db_version = str(conn.execute(
        sa.text("SELECT VERSION()")).scalar() or "").lower()
    existing_indexes = [idx["name"] for idx in inspector.get_indexes("posts")]
    if "tidb" not in db_version and "ft_posts_search_text" not in existing_indexes:
        op.execute(
            sa.text(
                "ALTER TABLE posts ADD FULLTEXT INDEX ft_posts_search_text (search_text) WITH PARSER ngram"
            )
        )


def downgrade() -> None:
    """Drop FULLTEXT ngram index and search_text column."""
    conn = op.get_bind()
    inspector = sa.inspect(conn)
    existing_indexes = [idx["name"] for idx in inspector.get_indexes("posts")]
    if "ft_posts_search_text" in existing_indexes:
        op.execute(sa.text("ALTER TABLE posts DROP INDEX ft_posts_search_text"))
    existing_cols = [col["name"] for col in inspector.get_columns("posts")]
    if "search_text" in existing_cols:
        op.drop_column("posts", "search_text")
