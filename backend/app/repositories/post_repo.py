from sqlalchemy import func, or_
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session, aliased
from app.models.job import JobHistory, JobRequest
from app.models.post import Comment, Post, PostReaction, SavedPost
from app.models.user import User, UserDetail
from app.schemas.post import PostCreate, PostUpdate
from app.services.search_query import build_post_search_text
from app.services.search_services import invalidate_search_cache


def _get_author_username(db: Session, user_id: int) -> str | None:
    row = db.query(User.username).filter(User.id == user_id).first()
    return row[0] if row else None


def create_post(db: Session, *, user_id: int, post_in: PostCreate) -> Post:
    author_name = _get_author_username(db, user_id)
    effective_urgent_bonus = post_in.urgent_bonus if post_in.is_urgent else 0
    post = Post(
        user_id=user_id,
        post_type=post_in.post_type,
        status="open",
        title=post_in.title,
        content=post_in.content,
        image_urls=post_in.image_urls,
        wage_amount=post_in.wage_amount,
        wage_unit=post_in.wage_unit,
        max_workers=post_in.max_workers,
        backup_slots=post_in.backup_slots,
        is_guaranteed=post_in.is_guaranteed,
        is_urgent=post_in.is_urgent,
        urgent_bonus=post_in.urgent_bonus,
        work_address=post_in.work_address,
        lat=post_in.lat,
        lng=post_in.lng,
        start_time=post_in.start_time,
        end_time=post_in.end_time,
        note=post_in.note,
        search_text=build_post_search_text(
            title=post_in.title,
            content=post_in.content,
            work_address=post_in.work_address,
            note=post_in.note,
            author_name=author_name,
            post_type=post_in.post_type,
            is_urgent=post_in.is_urgent,
            is_guaranteed=post_in.is_guaranteed,
            wage_amount=post_in.wage_amount,
        ),
    )
    if post_in.post_type == "seeking":
        post.is_guaranteed = False
        post.urgent_bonus = 0
    elif effective_urgent_bonus != post_in.urgent_bonus:
        post.urgent_bonus = effective_urgent_bonus
    db.add(post)
    db.commit()
    db.refresh(post)
    invalidate_search_cache()
    return post


def get_active_post(
    db: Session, post_id: int, *, for_update: bool = False
) -> Post | None:
    query = db.query(Post).filter(
        Post.id == post_id,
        Post.is_deleted.is_(False),
    )
    if for_update:
        query = query.with_for_update()
    return query.first()


def list_open_posts(
    db: Session,
    *,
    post_type: str | None = None,
    is_urgent: bool | None = None,
    limit: int = 20,
    offset: int = 0,
) -> list[tuple[Post, User, str | None]]:
    query = (
        db.query(Post, User, UserDetail.avatar_url)
        .join(User, Post.user_id == User.id)
        .outerjoin(UserDetail, UserDetail.user_id == User.id)
        .filter(
            Post.is_deleted.is_(False),
            Post.status == "open",
            User.is_deleted.is_(False),
        )
    )
    if post_type is not None:
        query = query.filter(Post.post_type == post_type)
    if is_urgent is not None:
        query = query.filter(Post.is_urgent.is_(is_urgent))

    return (
        query.order_by(Post.created_at.desc(), Post.id.desc())
        .offset(offset)
        .limit(limit)
        .all()
    )


def list_saved_posts(
    db: Session,
    *,
    user_id: int,
    limit: int = 20,
    offset: int = 0,
) -> list[tuple[Post, User, str | None]]:
    return (
        db.query(Post, User, UserDetail.avatar_url)
        .join(SavedPost, SavedPost.post_id == Post.id)
        .join(User, Post.user_id == User.id)
        .outerjoin(UserDetail, UserDetail.user_id == User.id)
        .filter(
            SavedPost.user_id == user_id,
            Post.is_deleted.is_(False),
            User.is_deleted.is_(False),
        )
        .order_by(SavedPost.created_at.desc(), Post.id.desc())
        .offset(offset)
        .limit(limit)
        .all()
    )


def get_user_post_flags(
    db: Session, *, user_id: int, post_ids: list[int]
) -> tuple[dict[int, str], set[int]]:
    if not post_ids:
        return {}, set()

    reaction_rows = (
        db.query(PostReaction.post_id, PostReaction.emoji_type)
        .filter(
            PostReaction.user_id == user_id,
            PostReaction.post_id.in_(post_ids),
        )
        .all()
    )
    saved_rows = (
        db.query(SavedPost.post_id)
        .filter(
            SavedPost.user_id == user_id,
            SavedPost.post_id.in_(post_ids),
        )
        .all()
    )

    reaction_map = {post_id: emoji for post_id, emoji in reaction_rows}
    saved_set = {post_id for (post_id,) in saved_rows}
    return reaction_map, saved_set


def get_post_request_summaries(
    db: Session, *, user_id: int, post_ids: list[int]
) -> tuple[dict[int, int], dict[int, int], dict[int, tuple[int, str, str]]]:
    """Return accepted main counts, standby backup counts, and current user's request per post."""
    if not post_ids:
        return {}, {}, {}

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
    standby_rows = (
        db.query(JobRequest.post_id, func.count(JobRequest.id))
        .filter(
            JobRequest.post_id.in_(post_ids),
            JobRequest.slot_type == "backup",
            JobRequest.status == "standby",
        )
        .group_by(JobRequest.post_id)
        .all()
    )
    my_rows = (
        db.query(
            JobRequest.post_id,
            JobRequest.id,
            JobRequest.status,
            JobRequest.request_type,
            JobHistory.status,
        )
        .join(Post, JobRequest.post_id == Post.id)
        .outerjoin(JobHistory, JobHistory.job_request_id == JobRequest.id)
        .filter(
            JobRequest.post_id.in_(post_ids),
            JobRequest.status != "cancelled",
            Post.user_id != user_id,
            or_(JobRequest.worker_id == user_id, JobRequest.hirer_id == user_id),
        )
        .all()
    )

    accepted_map = {pid: int(cnt) for pid, cnt in main_rows}
    standby_map = {pid: int(cnt) for pid, cnt in standby_rows}
    my_req_map: dict[int, tuple[int, str, str]] = {}
    for pid, req_id, req_status, req_type, hist_status in my_rows:
        effective_status = (
            hist_status
            if hist_status in ("completed", "abandoned", "disputed")
            else req_status
        )
        my_req_map[pid] = (req_id, effective_status, req_type)

    return accepted_map, standby_map, my_req_map


def toggle_post_reaction(
    db: Session, *, post_id: int, user_id: int, emoji_type: str = "love"
) -> tuple[str | None, int] | None:
    post = get_active_post(db, post_id, for_update=True)
    if not post:
        return None

    existing = (
        db.query(PostReaction)
        .filter(
            PostReaction.user_id == user_id,
            PostReaction.post_id == post_id,
        )
        .first()
    )

    if existing:
        if existing.emoji_type == emoji_type:
            db.delete(existing)
            post.reaction_count = func.greatest(Post.reaction_count - 1, 0)
            next_reaction: str | None = None
        else:
            existing.emoji_type = emoji_type
            next_reaction = emoji_type
    else:
        db.add(
            PostReaction(
                user_id=user_id,
                post_id=post_id,
                emoji_type=emoji_type,
            )
        )
        post.reaction_count = Post.reaction_count + 1
        next_reaction = emoji_type

    db.commit()
    db.refresh(post)
    return next_reaction, post.reaction_count


def toggle_saved_post(db: Session, *, post_id: int, user_id: int) -> bool | None:
    post = get_active_post(db, post_id)
    if not post:
        return None

    existing = (
        db.query(SavedPost)
        .filter(
            SavedPost.user_id == user_id,
            SavedPost.post_id == post_id,
        )
        .with_for_update()
        .first()
    )

    if existing:
        db.delete(existing)
        db.commit()
        invalidate_search_cache()
        return False

    try:
        db.add(SavedPost(user_id=user_id, post_id=post_id))
        db.commit()
        invalidate_search_cache()
        return True
    except IntegrityError:
        db.rollback()
        return True


def list_post_comments(
    db: Session, *, post_id: int, limit: int = 50, offset: int = 0
) -> list[tuple[Comment, User, str | None, str | None]]:
    reply_user = aliased(User)
    return (
        db.query(Comment, User, UserDetail.avatar_url, reply_user.username)
        .join(User, Comment.user_id == User.id)
        .outerjoin(UserDetail, UserDetail.user_id == User.id)
        .outerjoin(reply_user, Comment.reply_to_user_id == reply_user.id)
        .filter(
            Comment.post_id == post_id,
            Comment.is_deleted.is_(False),
            User.is_deleted.is_(False),
        )
        .order_by(Comment.created_at.asc(), Comment.id.asc())
        .offset(offset)
        .limit(limit)
        .all()
    )


def create_comment(
    db: Session,
    *,
    post_id: int,
    user_id: int,
    content: str,
    parent_id: int | None = None,
) -> tuple[Comment, str | None]:
    post = get_active_post(db, post_id, for_update=True)
    if not post:
        raise LookupError("POST_NOT_FOUND")

    root_parent_id: int | None = None
    reply_to_user_id: int | None = None
    reply_to_username: str | None = None

    if parent_id is not None:
        parent = (
            db.query(Comment)
            .filter(
                Comment.id == parent_id,
                Comment.post_id == post_id,
                Comment.is_deleted.is_(False),
            )
            .first()
        )
        if not parent:
            raise LookupError("PARENT_NOT_FOUND")

        root_parent_id = parent.parent_id or parent.id
        reply_to_user_id = parent.user_id
        reply_user = (
            db.query(User.username)
            .filter(User.id == reply_to_user_id, User.is_deleted.is_(False))
            .first()
        )
        reply_to_username = reply_user[0] if reply_user else None

    comment = Comment(
        post_id=post_id,
        user_id=user_id,
        parent_id=root_parent_id,
        reply_to_user_id=reply_to_user_id,
        content=content,
    )
    db.add(comment)
    post.comment_count = Post.comment_count + 1
    db.commit()
    db.refresh(comment)
    return comment, reply_to_username


def soft_delete_comment(
    db: Session, *, post_id: int, comment_id: int, user_id: int, is_admin: bool
) -> int:
    post = get_active_post(db, post_id, for_update=True)
    if not post:
        raise LookupError("POST_NOT_FOUND")

    comment = (
        db.query(Comment)
        .filter(
            Comment.id == comment_id,
            Comment.post_id == post_id,
            Comment.is_deleted.is_(False),
        )
        .with_for_update()
        .first()
    )
    if not comment:
        raise LookupError("COMMENT_NOT_FOUND")

    if comment.user_id != user_id and not is_admin:
        raise PermissionError("FORBIDDEN")

    comment.is_deleted = True
    removed_count = 1

    if comment.parent_id is None:
        child_removed = (
            db.query(Comment)
            .filter(
                Comment.post_id == post_id,
                Comment.parent_id == comment.id,
                Comment.is_deleted.is_(False),
            )
            .update({"is_deleted": True}, synchronize_session=False)
        )
        removed_count += child_removed

    post.comment_count = func.greatest(Post.comment_count - removed_count, 0)
    db.commit()
    db.refresh(post)
    invalidate_search_cache()
    return post.comment_count


def update_post(
    db: Session, *, post_id: int, user_id: int, post_in: PostUpdate
) -> Post:
    post = get_active_post(db, post_id, for_update=True)
    if not post:
        raise LookupError("POST_NOT_FOUND")
    if post.user_id != user_id:
        raise PermissionError("FORBIDDEN")

    post.title = post_in.title
    post.content = post_in.content
    post.note = post_in.note
    post.image_urls = post_in.image_urls
    post.start_time = post_in.start_time
    post.end_time = post_in.end_time
    post.wage_amount = post_in.wage_amount
    post.wage_unit = post_in.wage_unit
    post.is_urgent = post_in.is_urgent
    post.work_address = post_in.work_address
    post.lat = post_in.lat
    post.lng = post_in.lng

    if post.post_type == "seeking":
        post.max_workers = 1
        post.backup_slots = 0
        post.is_guaranteed = False
        post.urgent_bonus = 0
    else:
        post.max_workers = post_in.max_workers
        post.backup_slots = post_in.backup_slots
        post.is_guaranteed = post_in.is_guaranteed
        post.urgent_bonus = post_in.urgent_bonus if post_in.is_urgent else 0

    author_name = _get_author_username(db, post.user_id)
    post.search_text = build_post_search_text(
        title=post.title,
        content=post.content,
        work_address=post.work_address,
        note=post.note,
        author_name=author_name,
        post_type=post.post_type,
        is_urgent=bool(post.is_urgent),
        is_guaranteed=bool(post.is_guaranteed),
        wage_amount=post.wage_amount,
    )

    db.commit()
    db.refresh(post)
    invalidate_search_cache()
    return post


def soft_delete_post(db: Session, *, post_id: int, user_id: int) -> None:
    post = get_active_post(db, post_id, for_update=True)
    if not post:
        raise LookupError("POST_NOT_FOUND")
    if post.user_id != user_id:
        raise PermissionError("FORBIDDEN")

    has_active_request = (
        db.query(JobRequest.id)
        .filter(
            JobRequest.post_id == post_id,
            JobRequest.status.in_(("accepted", "standby", "moving")),
        )
        .first()
    )
    if has_active_request:
        raise ValueError("ACTIVE_JOB_REQUESTS")

    post.is_deleted = True
    post.status = "closed"
    db.commit()
    invalidate_search_cache()
