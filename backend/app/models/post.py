from datetime import datetime
from decimal import Decimal
from typing import Any
from sqlalchemy import (
    BigInteger,
    Boolean,
    CheckConstraint,
    DateTime,
    ForeignKey,
    Index,
    Integer,
    JSON,
    Numeric,
    String,
    Text,
    desc,
    func,
    text,
)
from sqlalchemy.orm import Mapped, mapped_column
from app.database.session import Base, utc_now


class Post(Base):
    __tablename__ = "posts"
    __table_args__ = (
        CheckConstraint(
            "post_type IN ('hiring', 'seeking', 'social')",
            name="ck_posts_post_type",
        ),
        CheckConstraint(
            "status IN ('open', 'closed')",
            name="ck_posts_status",
        ),
        CheckConstraint(
            "wage_amount IS NULL OR wage_amount >= 0",
            name="ck_posts_wage_amount",
        ),
        CheckConstraint(
            "wage_unit IS NULL OR wage_unit IN ('shift', 'hour')",
            name="ck_posts_wage_unit",
        ),
        CheckConstraint("max_workers >= 1", name="ck_posts_max_workers"),
        CheckConstraint("backup_slots >= 0", name="ck_posts_backup_slots"),
        CheckConstraint("urgent_bonus >= 0", name="ck_posts_urgent_bonus"),
        Index(
            "ix_posts_feed",
            "is_deleted",
            "status",
            "post_type",
            desc("created_at"),
        ),
        Index(
            "ix_posts_urgent_feed",
            "is_deleted",
            "status",
            "is_urgent",
            desc("created_at"),
        ),
        Index("ix_posts_location", "lat", "lng"),
        Index("ix_posts_user_created", "user_id", desc("created_at")),
    )

    id: Mapped[int] = mapped_column(BigInteger, primary_key=True, autoincrement=True)
    user_id: Mapped[int] = mapped_column(
        BigInteger, ForeignKey("users.id"), nullable=False
    )
    post_type: Mapped[str] = mapped_column(String(20), nullable=False)
    status: Mapped[str] = mapped_column(
        String(20), default="open", server_default="open", nullable=False
    )
    title: Mapped[str] = mapped_column(String(200), nullable=False)
    content: Mapped[str | None] = mapped_column(Text, nullable=True)
    image_urls: Mapped[list[Any] | dict[str, Any] | None] = mapped_column(
        JSON, nullable=True
    )
    wage_amount: Mapped[int | None] = mapped_column(BigInteger, nullable=True)
    wage_unit: Mapped[str | None] = mapped_column(String(20), nullable=True)
    max_workers: Mapped[int] = mapped_column(
        Integer, default=1, server_default=text("1"), nullable=False
    )
    backup_slots: Mapped[int] = mapped_column(
        Integer, default=0, server_default=text("0"), nullable=False
    )
    is_guaranteed: Mapped[bool] = mapped_column(
        Boolean, default=False, server_default=text("0"), nullable=False
    )
    is_urgent: Mapped[bool] = mapped_column(
        Boolean, default=False, server_default=text("0"), nullable=False
    )
    urgent_bonus: Mapped[int] = mapped_column(
        BigInteger, default=0, server_default=text("0"), nullable=False
    )
    work_address: Mapped[str | None] = mapped_column(String(255), nullable=True)
    lat: Mapped[Decimal | None] = mapped_column(Numeric(9, 6), nullable=True)
    lng: Mapped[Decimal | None] = mapped_column(Numeric(9, 6), nullable=True)
    start_time: Mapped[datetime | None] = mapped_column(DateTime, nullable=True)
    end_time: Mapped[datetime | None] = mapped_column(DateTime, nullable=True)
    note: Mapped[str | None] = mapped_column(Text, nullable=True)
    search_text: Mapped[str | None] = mapped_column(Text, nullable=True)
    reaction_count: Mapped[int] = mapped_column(
        Integer, default=0, server_default=text("0"), nullable=False
    )
    comment_count: Mapped[int] = mapped_column(
        Integer, default=0, server_default=text("0"), nullable=False
    )
    is_deleted: Mapped[bool] = mapped_column(
        Boolean, default=False, server_default=text("0"), nullable=False
    )
    created_at: Mapped[datetime] = mapped_column(
        DateTime, default=utc_now, server_default=func.now(), nullable=False
    )
    updated_at: Mapped[datetime] = mapped_column(
        DateTime,
        default=utc_now,
        onupdate=utc_now,
        server_default=func.now(),
        nullable=False,
    )


class SavedPost(Base):
    __tablename__ = "saved_posts"
    __table_args__ = (
        Index("ix_saved_posts_user_created", "user_id", desc("created_at")),
    )

    user_id: Mapped[int] = mapped_column(
        BigInteger, ForeignKey("users.id", ondelete="CASCADE"), primary_key=True
    )
    post_id: Mapped[int] = mapped_column(
        BigInteger, ForeignKey("posts.id", ondelete="CASCADE"), primary_key=True
    )
    created_at: Mapped[datetime] = mapped_column(
        DateTime, default=utc_now, server_default=func.now(), nullable=False
    )


class PostReaction(Base):
    __tablename__ = "post_reactions"
    __table_args__ = (Index("ix_post_reactions_post_id", "post_id"),)

    user_id: Mapped[int] = mapped_column(
        BigInteger, ForeignKey("users.id", ondelete="CASCADE"), primary_key=True
    )
    post_id: Mapped[int] = mapped_column(
        BigInteger, ForeignKey("posts.id", ondelete="CASCADE"), primary_key=True
    )
    emoji_type: Mapped[str] = mapped_column(String(20), nullable=False)


class Comment(Base):
    __tablename__ = "comments"
    __table_args__ = (Index("ix_comments_post_created", "post_id", "created_at"),)

    id: Mapped[int] = mapped_column(BigInteger, primary_key=True, autoincrement=True)
    post_id: Mapped[int] = mapped_column(
        BigInteger, ForeignKey("posts.id", ondelete="CASCADE"), nullable=False
    )
    user_id: Mapped[int] = mapped_column(
        BigInteger, ForeignKey("users.id"), nullable=False
    )
    parent_id: Mapped[int | None] = mapped_column(
        BigInteger, ForeignKey("comments.id"), nullable=True
    )
    reply_to_user_id: Mapped[int | None] = mapped_column(
        BigInteger, ForeignKey("users.id"), nullable=True
    )
    content: Mapped[str] = mapped_column(Text, nullable=False)
    is_deleted: Mapped[bool] = mapped_column(
        Boolean, default=False, server_default=text("0"), nullable=False
    )
    created_at: Mapped[datetime] = mapped_column(
        DateTime, default=utc_now, server_default=func.now(), nullable=False
    )


class CommentReaction(Base):
    __tablename__ = "comment_reactions"
    __table_args__ = (Index("ix_comment_reactions_comment_id", "comment_id"),)

    user_id: Mapped[int] = mapped_column(
        BigInteger, ForeignKey("users.id", ondelete="CASCADE"), primary_key=True
    )
    comment_id: Mapped[int] = mapped_column(
        BigInteger, ForeignKey("comments.id", ondelete="CASCADE"), primary_key=True
    )
    emoji_type: Mapped[str] = mapped_column(String(20), nullable=False)
