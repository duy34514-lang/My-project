from sqlalchemy import func, or_
from sqlalchemy.orm import Session
from app.models.job import Dispute, JobHistory, JobRequest, Review
from app.models.user import User, UserDetail
from app.models.wallet import Wallet


def get_by_id(db: Session, user_id: int, *, for_update: bool = False) -> User | None:
    query = db.query(User).filter(User.id == user_id, User.is_deleted.is_(False))
    if for_update:
        query = query.with_for_update()
    return query.first()


def get_by_email(db: Session, email: str) -> User | None:
    return (
        db.query(User)
        .filter(User.email == email, User.is_deleted.is_(False))
        .first()
    )


def get_detail_by_user_id(
    db: Session, user_id: int, *, for_update: bool = False
) -> UserDetail | None:
    query = db.query(UserDetail).filter(UserDetail.user_id == user_id)
    if for_update:
        query = query.with_for_update()
    return query.first()


def get_or_create_detail(db: Session, user_id: int) -> UserDetail:
    detail = get_detail_by_user_id(db, user_id, for_update=True)
    if detail is None:
        detail = UserDetail(user_id=user_id)
        db.add(detail)
        db.flush()
    return detail


def create_user_with_defaults(
    db: Session,
    *,
    username: str,
    email: str,
    hashed_password: str | None = None,
    auth_provider: str = "local",
    role: str = "user",
) -> User:
    """Create a user along with its default profile detail and wallet atomically."""
    user = User(
        username=username,
        email=email,
        hashed_password=hashed_password,
        auth_provider=auth_provider,
        role=role,
    )
    db.add(user)
    db.flush()

    db.add(UserDetail(user_id=user.id))
    db.add(Wallet(user_id=user.id))
    db.commit()
    db.refresh(user)
    return user


ALLOWED_USER_PROFILE_FIELDS = {"username", "phone_number"}
ALLOWED_DETAIL_PROFILE_FIELDS = {
    "address",
    "height",
    "weight",
    "avatar_url",
    "gender",
    "birth_year",
    "description",
    "is_ready",
    "last_lat",
    "last_lng",
}


def update_profile(
    db: Session,
    user_id: int,
    *,
    user_fields: dict,
    detail_fields: dict,
) -> tuple[User, UserDetail] | None:
    """Update locked User and UserDetail profile rows atomically (email excluded)."""
    user = get_by_id(db, user_id, for_update=True)
    if user is None:
        return None
    detail = get_or_create_detail(db, user_id)

    for key, value in user_fields.items():
        if key in ALLOWED_USER_PROFILE_FIELDS:
            setattr(user, key, value)

    for key, value in detail_fields.items():
        if key in ALLOWED_DETAIL_PROFILE_FIELDS:
            setattr(detail, key, value)

    db.commit()
    db.refresh(user)
    db.refresh(detail)
    return user, detail


def update_password(
    db: Session, user_id: int, hashed_password: str, commit: bool = True
) -> User | None:
    user = get_by_id(db, user_id, for_update=True)
    if user is None:
        return None
    user.hashed_password = hashed_password
    if commit:
        db.commit()
        db.refresh(user)
    return user


def get_public_stats(db: Session, user_id: int) -> dict:
    """Aggregate completed jobs, completion rate, disputes, and reviews for a member."""
    history_rows = (
        db.query(JobHistory.status, func.count(JobHistory.id))
        .join(JobRequest, JobHistory.job_request_id == JobRequest.id)
        .filter(JobRequest.worker_id == user_id)
        .group_by(JobHistory.status)
        .all()
    )
    status_counts = {status_val: int(cnt) for status_val, cnt in history_rows}
    completed = status_counts.get("completed", 0)
    finished = (
        completed
        + status_counts.get("abandoned", 0)
        + status_counts.get("disputed", 0)
    )
    completion_rate = round(completed * 100 / finished) if finished > 0 else None

    dispute_count = (
        db.query(func.count(Dispute.id))
        .join(JobHistory, Dispute.job_history_id == JobHistory.id)
        .join(JobRequest, JobHistory.job_request_id == JobRequest.id)
        .filter(
            or_(
                JobRequest.worker_id == user_id,
                JobRequest.hirer_id == user_id,
            )
        )
        .scalar()
        or 0
    )

    review_count, avg_rating = (
        db.query(func.count(Review.id), func.avg(Review.rating))
        .filter(Review.reviewee_id == user_id)
        .one()
    )
    return {
        "completed_jobs_count": completed,
        "completion_rate": completion_rate,
        "dispute_count": int(dispute_count),
        "review_count": int(review_count or 0),
        "avg_rating": round(float(avg_rating), 1) if avg_rating is not None else None,
    }


def list_user_reviews(
    db: Session, user_id: int, *, limit: int = 5, offset: int = 0
) -> list[tuple[Review, User, str | None]]:
    return (
        db.query(Review, User, UserDetail.avatar_url)
        .join(User, Review.reviewer_id == User.id)
        .outerjoin(UserDetail, UserDetail.user_id == User.id)
        .filter(Review.reviewee_id == user_id, User.is_deleted.is_(False))
        .order_by(Review.created_at.desc(), Review.id.desc())
        .offset(offset)
        .limit(limit)
        .all()
    )
