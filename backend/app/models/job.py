from datetime import datetime
from decimal import Decimal
from typing import Any
from sqlalchemy import (
    BigInteger,
    CheckConstraint,
    DateTime,
    ForeignKey,
    Index,
    JSON,
    Numeric,
    SmallInteger,
    String,
    Text,
    UniqueConstraint,
    desc,
    func,
)
from sqlalchemy.orm import Mapped, mapped_column
from app.database.session import Base, utc_now


class JobRequest(Base):
    __tablename__ = "job_requests"
    __table_args__ = (
        UniqueConstraint(
            "post_id", "hirer_id", "worker_id", name="uq_job_requests_post_hirer_worker"
        ),
        CheckConstraint("hirer_id <> worker_id", name="ck_job_requests_no_self_hire"),
        CheckConstraint(
            "request_type IN ('apply', 'invite')", name="ck_job_requests_request_type"
        ),
        CheckConstraint(
            "slot_type IN ('main', 'backup')", name="ck_job_requests_slot_type"
        ),
        CheckConstraint(
            "status IN ('pending', 'accepted', 'standby', 'moving', 'cancelled')",
            name="ck_job_requests_status",
        ),
        Index("ix_job_requests_worker_status", "worker_id", "status"),
        Index("ix_job_requests_hirer_status", "hirer_id", "status"),
    )

    id: Mapped[int] = mapped_column(BigInteger, primary_key=True, autoincrement=True)
    post_id: Mapped[int] = mapped_column(
        BigInteger, ForeignKey("posts.id"), nullable=False
    )
    hirer_id: Mapped[int] = mapped_column(
        BigInteger, ForeignKey("users.id"), nullable=False
    )
    worker_id: Mapped[int] = mapped_column(
        BigInteger, ForeignKey("users.id"), nullable=False
    )
    request_type: Mapped[str] = mapped_column(String(20), nullable=False)
    slot_type: Mapped[str] = mapped_column(
        String(20), default="main", server_default="main", nullable=False
    )
    agreed_wage: Mapped[int | None] = mapped_column(BigInteger, nullable=True)
    message: Mapped[str | None] = mapped_column(Text, nullable=True)
    status: Mapped[str] = mapped_column(
        String(20), default="pending", server_default="pending", nullable=False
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


class JobHistory(Base):
    __tablename__ = "job_histories"
    __table_args__ = (
        CheckConstraint(
            "status IN ('working', 'completed', 'abandoned', 'disputed')",
            name="ck_job_histories_status",
        ),
        Index("ix_job_histories_status_autorelease", "status", "auto_release_at"),
    )

    id: Mapped[int] = mapped_column(BigInteger, primary_key=True, autoincrement=True)
    job_request_id: Mapped[int] = mapped_column(
        BigInteger, ForeignKey("job_requests.id"), unique=True, nullable=False
    )
    status: Mapped[str] = mapped_column(
        String(20), default="working", server_default="working", nullable=False
    )
    checkin_at: Mapped[datetime | None] = mapped_column(DateTime, nullable=True)
    checkout_at: Mapped[datetime | None] = mapped_column(DateTime, nullable=True)
    checkin_confirmed_at: Mapped[datetime | None] = mapped_column(DateTime, nullable=True)
    checkout_confirmed_at: Mapped[datetime | None] = mapped_column(DateTime, nullable=True)
    checkin_img_url: Mapped[str | None] = mapped_column(String(255), nullable=True)
    checkout_img_url: Mapped[str | None] = mapped_column(String(255), nullable=True)
    checkin_lat: Mapped[Decimal | None] = mapped_column(Numeric(9, 6), nullable=True)
    checkin_lng: Mapped[Decimal | None] = mapped_column(Numeric(9, 6), nullable=True)
    checkout_lat: Mapped[Decimal | None] = mapped_column(Numeric(9, 6), nullable=True)
    checkout_lng: Mapped[Decimal | None] = mapped_column(Numeric(9, 6), nullable=True)
    final_payout: Mapped[int | None] = mapped_column(BigInteger, nullable=True)
    auto_release_at: Mapped[datetime | None] = mapped_column(DateTime, nullable=True)
    released_at: Mapped[datetime | None] = mapped_column(DateTime, nullable=True)


class Dispute(Base):
    __tablename__ = "disputes"
    __table_args__ = (
        CheckConstraint(
            "status IN ('open', 'review', 'resolved_worker', 'resolved_hirer', 'resolved_split')",
            name="ck_disputes_status",
        ),
        Index("ix_disputes_status", "status"),
    )

    id: Mapped[int] = mapped_column(BigInteger, primary_key=True, autoincrement=True)
    job_history_id: Mapped[int] = mapped_column(
        BigInteger, ForeignKey("job_histories.id"), unique=True, nullable=False
    )
    disputed_by_id: Mapped[int] = mapped_column(
        BigInteger, ForeignKey("users.id"), nullable=False
    )
    description_proof: Mapped[str] = mapped_column(Text, nullable=False)
    media_urls: Mapped[list[Any] | dict[str, Any] | None] = mapped_column(
        JSON, nullable=True
    )
    counter_proof: Mapped[str | None] = mapped_column(Text, nullable=True)
    counter_media_urls: Mapped[list[Any] | dict[str, Any] | None] = mapped_column(
        JSON, nullable=True
    )
    status: Mapped[str] = mapped_column(
        String(30), default="open", server_default="open", nullable=False
    )
    worker_payout_amount: Mapped[int | None] = mapped_column(BigInteger, nullable=True)
    decision_note: Mapped[str | None] = mapped_column(Text, nullable=True)
    created_at: Mapped[datetime] = mapped_column(
        DateTime, default=utc_now, server_default=func.now(), nullable=False
    )
    resolved_at: Mapped[datetime | None] = mapped_column(DateTime, nullable=True)


class Review(Base):
    __tablename__ = "reviews"
    __table_args__ = (
        UniqueConstraint(
            "job_history_id", "reviewer_id", name="uq_reviews_job_history_reviewer"
        ),
        CheckConstraint("reviewer_id <> reviewee_id", name="ck_reviews_no_self_review"),
        CheckConstraint("rating >= 1 AND rating <= 5", name="ck_reviews_rating"),
        Index("ix_reviews_reviewee_created", "reviewee_id", desc("created_at")),
    )

    id: Mapped[int] = mapped_column(BigInteger, primary_key=True, autoincrement=True)
    job_history_id: Mapped[int] = mapped_column(
        BigInteger, ForeignKey("job_histories.id"), nullable=False
    )
    reviewer_id: Mapped[int] = mapped_column(
        BigInteger, ForeignKey("users.id"), nullable=False
    )
    reviewee_id: Mapped[int] = mapped_column(
        BigInteger, ForeignKey("users.id"), nullable=False
    )
    rating: Mapped[int] = mapped_column(SmallInteger, nullable=False)
    comment: Mapped[str | None] = mapped_column(Text, nullable=True)
    created_at: Mapped[datetime] = mapped_column(
        DateTime, default=utc_now, server_default=func.now(), nullable=False
    )
