from sqlalchemy import func, or_
from sqlalchemy.orm import Session, aliased
from app.database.session import utc_now
from app.models.job import Dispute, JobHistory, JobRequest, Review
from app.models.post import Post
from app.models.user import User, UserDetail
from app.models.wallet import Wallet


def get_by_id(
    db: Session, request_id: int, *, for_update: bool = False
) -> JobRequest | None:
    query = db.query(JobRequest).filter(JobRequest.id == request_id)
    if for_update:
        query = query.with_for_update()
    return query.first()


def get_by_pair(
    db: Session,
    *,
    post_id: int,
    hirer_id: int,
    worker_id: int,
    for_update: bool = False,
) -> JobRequest | None:
    query = db.query(JobRequest).filter(
        JobRequest.post_id == post_id,
        JobRequest.hirer_id == hirer_id,
        JobRequest.worker_id == worker_id,
    )
    if for_update:
        query = query.with_for_update()
    return query.first()


def get_history_by_request_id(
    db: Session, request_id: int, *, for_update: bool = False
) -> JobHistory | None:
    query = db.query(JobHistory).filter(JobHistory.job_request_id == request_id)
    if for_update:
        query = query.with_for_update()
    return query.first()


def get_dispute_by_history_id(
    db: Session, history_id: int, *, for_update: bool = False
) -> Dispute | None:
    query = db.query(Dispute).filter(Dispute.job_history_id == history_id)
    if for_update:
        query = query.with_for_update()
    return query.first()


def count_taken_slots(db: Session, post_id: int) -> tuple[int, int]:
    """Count active accepted main workers (not abandoned) and standby backups for a post."""
    main_count = (
        db.query(func.count(JobRequest.id))
        .outerjoin(JobHistory, JobHistory.job_request_id == JobRequest.id)
        .filter(
            JobRequest.post_id == post_id,
            JobRequest.slot_type == "main",
            JobRequest.status.in_(("accepted", "moving")),
            or_(JobHistory.id.is_(None), JobHistory.status != "abandoned"),
        )
        .scalar()
        or 0
    )
    backup_count = (
        db.query(func.count(JobRequest.id))
        .filter(
            JobRequest.post_id == post_id,
            JobRequest.slot_type == "backup",
            JobRequest.status == "standby",
        )
        .scalar()
        or 0
    )
    return int(main_count), int(backup_count)


def get_slot_counts_for_posts(
    db: Session, post_ids: list[int]
) -> dict[int, tuple[int, int]]:
    """Batch-count active main and standby slots per post_id."""
    if not post_ids:
        return {}
    main_rows = (
        db.query(JobRequest.post_id, func.count(JobRequest.id))
        .outerjoin(JobHistory, JobHistory.job_request_id == JobRequest.id)
        .filter(
            JobRequest.post_id.in_(post_ids),
            JobRequest.slot_type == "main",
            JobRequest.status.in_(("accepted", "moving")),
            or_(JobHistory.id.is_(None), JobHistory.status != "abandoned"),
        )
        .group_by(JobRequest.post_id)
        .all()
    )
    backup_rows = (
        db.query(JobRequest.post_id, func.count(JobRequest.id))
        .filter(
            JobRequest.post_id.in_(post_ids),
            JobRequest.slot_type == "backup",
            JobRequest.status == "standby",
        )
        .group_by(JobRequest.post_id)
        .all()
    )
    main_map = {int(pid): int(cnt) for pid, cnt in main_rows}
    backup_map = {int(pid): int(cnt) for pid, cnt in backup_rows}
    return {
        pid: (main_map.get(pid, 0), backup_map.get(pid, 0)) for pid in set(post_ids)
    }


def list_my_open_hiring_posts(db: Session, user_id: int) -> list[Post]:
    now = utc_now()
    return (
        db.query(Post)
        .filter(
            Post.user_id == user_id,
            Post.post_type == "hiring",
            Post.status == "open",
            Post.is_deleted.is_(False),
            or_(Post.end_time.is_(None), Post.end_time > now),
        )
        .order_by(Post.created_at.desc(), Post.id.desc())
        .all()
    )


def get_user_rating_stats(
    db: Session, user_ids: list[int]
) -> dict[int, tuple[float | None, int]]:
    if not user_ids:
        return {}
    rows = (
        db.query(Review.reviewee_id, func.avg(Review.rating), func.count(Review.id))
        .filter(Review.reviewee_id.in_(user_ids))
        .group_by(Review.reviewee_id)
        .all()
    )
    return {
        uid: (round(float(avg_r), 1) if avg_r is not None else None, int(cnt))
        for uid, avg_r, cnt in rows
    }


def list_requests_for_user(
    db: Session, *, user_id: int, scope: str, limit: int = 50, offset: int = 0
) -> list[tuple]:
    hirer_u = aliased(User)
    worker_u = aliased(User)
    hirer_d = aliased(UserDetail)
    worker_d = aliased(UserDetail)

    query = (
        db.query(
            JobRequest,
            Post,
            hirer_u,
            hirer_d.avatar_url,
            worker_u,
            worker_d.avatar_url,
            JobHistory,
            Dispute,
        )
        .join(Post, JobRequest.post_id == Post.id)
        .join(hirer_u, JobRequest.hirer_id == hirer_u.id)
        .outerjoin(hirer_d, hirer_d.user_id == hirer_u.id)
        .join(worker_u, JobRequest.worker_id == worker_u.id)
        .outerjoin(worker_d, worker_d.user_id == worker_u.id)
        .outerjoin(JobHistory, JobHistory.job_request_id == JobRequest.id)
        .outerjoin(Dispute, Dispute.job_history_id == JobHistory.id)
        .filter(
            Post.is_deleted.is_(False),
            hirer_u.is_deleted.is_(False),
            worker_u.is_deleted.is_(False),
        )
    )

    if scope == "received_invites":
        query = query.filter(
            JobRequest.worker_id == user_id,
            JobRequest.request_type == "invite",
            JobRequest.status == "pending",
        )
    elif scope == "received_applies":
        query = query.filter(
            JobRequest.hirer_id == user_id,
            JobRequest.request_type == "apply",
            JobRequest.status == "pending",
        )
    elif scope == "sent_applies":
        query = query.filter(
            JobRequest.worker_id == user_id,
            JobRequest.request_type == "apply",
            JobRequest.status == "pending",
        )
    elif scope == "invites_history":
        query = query.filter(
            or_(JobRequest.worker_id == user_id, JobRequest.hirer_id == user_id),
            JobRequest.status != "pending",
        )
    elif scope == "applied_working":
        query = query.filter(
            JobRequest.worker_id == user_id,
            JobRequest.slot_type == "main",
            JobRequest.status.in_(("accepted", "moving")),
            JobHistory.status == "working",
            JobHistory.checkin_at.is_not(None),
            JobHistory.checkout_at.is_(None),
        )
    elif scope == "applied_upcoming":
        query = query.filter(
            JobRequest.worker_id == user_id,
            JobRequest.slot_type == "main",
            JobRequest.status.in_(("accepted", "moving")),
            or_(
                JobHistory.id.is_(None),
                (JobHistory.status == "working")
                & (JobHistory.checkin_at.is_(None))
                & (JobHistory.checkout_at.is_(None)),
            ),
        )
    elif scope == "applied_standby":
        query = query.filter(
            or_(JobRequest.worker_id == user_id, JobRequest.hirer_id == user_id),
            JobRequest.slot_type == "backup",
            JobRequest.status == "standby",
        )
    elif scope == "applied_hiring":
        query = query.filter(
            JobRequest.hirer_id == user_id,
            JobRequest.status.in_(("accepted", "moving", "standby")),
            or_(
                JobHistory.id.is_(None),
                JobHistory.status == "working",
                (JobHistory.status == "completed") & (JobHistory.released_at.is_(None)),
            ),
        )
    elif scope == "work_history":
        query = query.filter(
            or_(
                (JobRequest.worker_id == user_id)
                & JobHistory.status.in_(("completed", "abandoned", "disputed")),
                (JobRequest.hirer_id == user_id)
                & or_(
                    JobHistory.status.in_(("abandoned", "disputed")),
                    (JobHistory.status == "completed")
                    & (JobHistory.released_at.is_not(None)),
                ),
            )
        )
    elif scope == "applied_all":
        query = query.filter(
            or_(JobRequest.worker_id == user_id, JobRequest.hirer_id == user_id),
            JobRequest.status.in_(("accepted", "moving", "standby")),
        )
    else:
        query = query.filter(
            or_(JobRequest.worker_id == user_id, JobRequest.hirer_id == user_id)
        )

    return (
        query.order_by(JobRequest.updated_at.desc(), JobRequest.id.desc())
        .offset(offset)
        .limit(limit)
        .all()
    )


def get_summary_counts(db: Session, user_id: int) -> dict:
    received_invites_pending = (
        db.query(func.count(JobRequest.id))
        .join(Post, JobRequest.post_id == Post.id)
        .filter(
            Post.is_deleted.is_(False),
            JobRequest.worker_id == user_id,
            JobRequest.request_type == "invite",
            JobRequest.status == "pending",
        )
        .scalar()
        or 0
    )
    received_applies_pending = (
        db.query(func.count(JobRequest.id))
        .join(Post, JobRequest.post_id == Post.id)
        .filter(
            Post.is_deleted.is_(False),
            JobRequest.hirer_id == user_id,
            JobRequest.request_type == "apply",
            JobRequest.status == "pending",
        )
        .scalar()
        or 0
    )
    sent_applies_pending = (
        db.query(func.count(JobRequest.id))
        .join(Post, JobRequest.post_id == Post.id)
        .filter(
            Post.is_deleted.is_(False),
            JobRequest.worker_id == user_id,
            JobRequest.request_type == "apply",
            JobRequest.status == "pending",
        )
        .scalar()
        or 0
    )
    active_working_count = (
        db.query(func.count(JobRequest.id))
        .join(Post, JobRequest.post_id == Post.id)
        .join(JobHistory, JobHistory.job_request_id == JobRequest.id)
        .filter(
            Post.is_deleted.is_(False),
            JobRequest.worker_id == user_id,
            JobRequest.slot_type == "main",
            JobRequest.status.in_(("accepted", "moving")),
            JobHistory.status == "working",
            JobHistory.checkin_at.is_not(None),
            JobHistory.checkout_at.is_(None),
        )
        .scalar()
        or 0
    )
    upcoming_accepted_count = (
        db.query(func.count(JobRequest.id))
        .join(Post, JobRequest.post_id == Post.id)
        .outerjoin(JobHistory, JobHistory.job_request_id == JobRequest.id)
        .filter(
            Post.is_deleted.is_(False),
            JobRequest.worker_id == user_id,
            JobRequest.slot_type == "main",
            JobRequest.status.in_(("accepted", "moving")),
            or_(
                JobHistory.id.is_(None),
                (JobHistory.status == "working")
                & (JobHistory.checkin_at.is_(None))
                & (JobHistory.checkout_at.is_(None)),
            ),
        )
        .scalar()
        or 0
    )
    standby_count = (
        db.query(func.count(JobRequest.id))
        .join(Post, JobRequest.post_id == Post.id)
        .filter(
            Post.is_deleted.is_(False),
            or_(JobRequest.worker_id == user_id, JobRequest.hirer_id == user_id),
            JobRequest.slot_type == "backup",
            JobRequest.status == "standby",
        )
        .scalar()
        or 0
    )
    hiring_active_count = (
        db.query(func.count(JobRequest.id))
        .join(Post, JobRequest.post_id == Post.id)
        .outerjoin(JobHistory, JobHistory.job_request_id == JobRequest.id)
        .filter(
            Post.is_deleted.is_(False),
            JobRequest.hirer_id == user_id,
            JobRequest.status.in_(("accepted", "moving", "standby")),
            or_(
                JobHistory.id.is_(None),
                JobHistory.status == "working",
                (JobHistory.status == "completed") & (JobHistory.released_at.is_(None)),
            ),
        )
        .scalar()
        or 0
    )

    return {
        "received_invites_pending": int(received_invites_pending),
        "received_applies_pending": int(received_applies_pending),
        "sent_applies_pending": int(sent_applies_pending),
        "active_working_count": int(active_working_count),
        "upcoming_accepted_count": int(upcoming_accepted_count),
        "standby_count": int(standby_count),
        "hiring_active_count": int(hiring_active_count),
        "badge_total": int(received_invites_pending + received_applies_pending),
    }


def get_my_reviews_for_histories(
    db: Session, *, reviewer_id: int, history_ids: list[int]
) -> dict[int, Review]:
    if not history_ids:
        return {}
    rows = (
        db.query(Review)
        .filter(
            Review.reviewer_id == reviewer_id,
            Review.job_history_id.in_(history_ids),
        )
        .all()
    )
    return {r.job_history_id: r for r in rows}


def get_wallet_by_user_id(
    db: Session, user_id: int, *, for_update: bool = False
) -> Wallet | None:
    query = db.query(Wallet).filter(Wallet.user_id == user_id)
    if for_update:
        query = query.with_for_update()
    return query.first()


def get_work_history_summary(db: Session, user_id: int) -> dict:
    """Aggregate completed shifts, released worker income, ratings, and completion rate."""
    status_rows = (
        db.query(JobHistory.status, func.count(JobHistory.id))
        .join(JobRequest, JobHistory.job_request_id == JobRequest.id)
        .join(Post, JobRequest.post_id == Post.id)
        .filter(
            Post.is_deleted.is_(False),
            or_(
                (JobRequest.worker_id == user_id)
                & JobHistory.status.in_(("completed", "abandoned", "disputed")),
                (JobRequest.hirer_id == user_id)
                & or_(
                    JobHistory.status.in_(("abandoned", "disputed")),
                    (JobHistory.status == "completed")
                    & (JobHistory.released_at.is_not(None)),
                ),
            ),
        )
        .group_by(JobHistory.status)
        .all()
    )
    counts = {st: int(cnt) for st, cnt in status_rows}
    completed_count = counts.get("completed", 0)
    abandoned_count = counts.get("abandoned", 0)
    disputed_count = counts.get("disputed", 0)
    total_history_count = completed_count + abandoned_count + disputed_count
    completion_rate = (
        round(completed_count * 100 / total_history_count)
        if total_history_count > 0
        else None
    )

    total_income = (
        db.query(func.coalesce(func.sum(JobHistory.final_payout), 0))
        .join(JobRequest, JobHistory.job_request_id == JobRequest.id)
        .join(Post, JobRequest.post_id == Post.id)
        .filter(
            Post.is_deleted.is_(False),
            JobRequest.worker_id == user_id,
            JobHistory.status == "completed",
            JobHistory.released_at.is_not(None),
        )
        .scalar()
        or 0
    )

    avg_rating, review_count = (
        db.query(func.avg(Review.rating), func.count(Review.id))
        .filter(Review.reviewee_id == user_id)
        .one()
    )
    return {
        "completed_count": completed_count,
        "total_income": int(total_income),
        "avg_rating": round(float(avg_rating), 1) if avg_rating is not None else None,
        "review_count": int(review_count or 0),
        "completion_rate": completion_rate,
        "abandoned_count": abandoned_count,
        "disputed_count": disputed_count,
        "total_history_count": total_history_count,
    }
