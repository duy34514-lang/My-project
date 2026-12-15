from sqlalchemy import and_, case, func, or_
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session

from app.database.session import utc_now
from app.models.chat import ChatBox, ChatMessage
from app.models.job import JobHistory, JobRequest
from app.models.post import Post
from app.models.user import User, UserDetail


def normalize_pair(user_a_id: int, user_b_id: int) -> tuple[int, int]:
    return (user_a_id, user_b_id) if user_a_id < user_b_id else (user_b_id, user_a_id)


def get_box_by_id(db: Session, box_id: int) -> ChatBox | None:
    return db.query(ChatBox).filter(ChatBox.id == box_id).first()


def get_box_by_pair(db: Session, user_a_id: int, user_b_id: int) -> ChatBox | None:
    u1, u2 = normalize_pair(user_a_id, user_b_id)
    return (
        db.query(ChatBox)
        .filter(ChatBox.user1_id == u1, ChatBox.user2_id == u2)
        .first()
    )


def get_or_create_box(
    db: Session,
    user_a_id: int,
    user_b_id: int,
    active_post_id: int | None = None,
) -> ChatBox:
    u1, u2 = normalize_pair(user_a_id, user_b_id)
    box = get_box_by_pair(db, u1, u2)
    if box is None:
        box = ChatBox(
            user1_id=u1,
            user2_id=u2,
            active_post_id=active_post_id,
            is_read=True,
        )
        db.add(box)
        try:
            db.commit()
            db.refresh(box)
            return box
        except IntegrityError:
            db.rollback()
            box = get_box_by_pair(db, u1, u2)
            if box is None:
                raise

    if active_post_id is not None and box.active_post_id != active_post_id:
        box.active_post_id = active_post_id
        db.commit()
        db.refresh(box)
    return box


def list_boxes_for_user(db: Session, user_id: int) -> list[ChatBox]:
    return (
        db.query(ChatBox)
        .filter(or_(ChatBox.user1_id == user_id, ChatBox.user2_id == user_id))
        .order_by(ChatBox.updated_at.desc(), ChatBox.id.desc())
        .all()
    )


def get_peer_ids(db: Session, user_id: int) -> list[int]:
    rows = (
        db.query(
            case(
                (ChatBox.user1_id == user_id, ChatBox.user2_id),
                else_=ChatBox.user1_id,
            )
        )
        .filter(or_(ChatBox.user1_id == user_id, ChatBox.user2_id == user_id))
        .all()
    )
    return [row[0] for row in rows]


def count_unread_by_box(
    db: Session, user_id: int, box_ids: list[int]
) -> dict[int, int]:
    if not box_ids:
        return {}
    rows = (
        db.query(ChatMessage.chat_box_id, func.count(ChatMessage.id))
        .filter(
            ChatMessage.chat_box_id.in_(box_ids),
            ChatMessage.sender_id != user_id,
            ChatMessage.is_read.is_(False),
            ChatMessage.is_deleted.is_(False),
        )
        .group_by(ChatMessage.chat_box_id)
        .all()
    )
    return {int(box_id): int(cnt) for box_id, cnt in rows}


def count_total_unread(db: Session, user_id: int) -> tuple[int, int]:
    rows = (
        db.query(ChatMessage.chat_box_id, func.count(ChatMessage.id))
        .join(ChatBox, ChatBox.id == ChatMessage.chat_box_id)
        .filter(
            or_(ChatBox.user1_id == user_id, ChatBox.user2_id == user_id),
            ChatMessage.sender_id != user_id,
            ChatMessage.is_read.is_(False),
            ChatMessage.is_deleted.is_(False),
        )
        .group_by(ChatMessage.chat_box_id)
        .all()
    )
    total_messages = sum(int(cnt) for _, cnt in rows)
    total_boxes = len(rows)
    return total_messages, total_boxes


def get_peers_map(
    db: Session, peer_ids: list[int]
) -> dict[int, tuple[User, UserDetail | None]]:
    if not peer_ids:
        return {}
    rows = (
        db.query(User, UserDetail)
        .outerjoin(UserDetail, UserDetail.user_id == User.id)
        .filter(User.id.in_(peer_ids))
        .all()
    )
    return {user.id: (user, detail) for user, detail in rows}


def get_posts_map(db: Session, post_ids: list[int]) -> dict[int, Post]:
    if not post_ids:
        return {}
    rows = (
        db.query(Post)
        .filter(Post.id.in_(post_ids), Post.is_deleted.is_(False))
        .all()
    )
    return {post.id: post for post in rows}


def get_relationship_context(
    db: Session, user_id: int, peer_ids: list[int]
) -> tuple[set[int], dict[tuple[int, int], tuple[JobRequest, JobHistory | None]]]:
    """Return peers who can see phone numbers and latest request/history per (post_id, peer_id)."""
    if not peer_ids:
        return set(), {}

    rows = (
        db.query(JobRequest, JobHistory)
        .outerjoin(JobHistory, JobHistory.job_request_id == JobRequest.id)
        .filter(
            or_(
                and_(
                    JobRequest.hirer_id == user_id,
                    JobRequest.worker_id.in_(peer_ids),
                ),
                and_(
                    JobRequest.worker_id == user_id,
                    JobRequest.hirer_id.in_(peer_ids),
                ),
            )
        )
        .order_by(JobRequest.updated_at.desc(), JobRequest.id.desc())
        .all()
    )

    callable_peers: set[int] = set()
    post_peer_map: dict[tuple[int, int], tuple[JobRequest, JobHistory | None]] = {}
    for req, hist in rows:
        peer_id = req.worker_id if req.hirer_id == user_id else req.hirer_id
        if req.status in ("accepted", "moving", "standby") or hist is not None:
            callable_peers.add(peer_id)
        key = (req.post_id, peer_id)
        if key not in post_peer_map:
            post_peer_map[key] = (req, hist)
    return callable_peers, post_peer_map


def list_messages(
    db: Session,
    box_id: int,
    *,
    before_id: int | None = None,
    limit: int = 50,
) -> tuple[list[ChatMessage], bool]:
    query = db.query(ChatMessage).filter(
        ChatMessage.chat_box_id == box_id,
        ChatMessage.is_deleted.is_(False),
    )
    if before_id is not None:
        query = query.filter(ChatMessage.id < before_id)

    rows = query.order_by(ChatMessage.id.desc()).limit(limit + 1).all()
    has_more = len(rows) > limit
    items = list(reversed(rows[:limit]))
    return items, has_more


def create_message(
    db: Session,
    box: ChatBox,
    *,
    sender_id: int,
    message_type: str,
    content: str,
    preview_text: str,
    post_id: int | None = None,
    attachment_url: str | None = None,
    attachment_name: str | None = None,
    lat: float | None = None,
    lng: float | None = None,
) -> ChatMessage:
    now = utc_now()
    msg = ChatMessage(
        chat_box_id=box.id,
        sender_id=sender_id,
        post_id=post_id,
        message_type=message_type,
        content=content,
        attachment_url=attachment_url,
        attachment_name=attachment_name,
        lat=lat,
        lng=lng,
        is_read=False,
        is_deleted=False,
        created_at=now,
    )
    db.add(msg)

    box.last_message = preview_text
    box.last_sender_id = sender_id
    box.is_read = False
    box.updated_at = now
    if post_id is not None:
        box.active_post_id = post_id

    db.commit()
    db.refresh(msg)
    db.refresh(box)
    return msg


def mark_box_read(db: Session, box: ChatBox, reader_id: int) -> int:
    updated_count = (
        db.query(ChatMessage)
        .filter(
            ChatMessage.chat_box_id == box.id,
            ChatMessage.sender_id != reader_id,
            ChatMessage.is_read.is_(False),
            ChatMessage.is_deleted.is_(False),
        )
        .update({"is_read": True}, synchronize_session=False)
    )
    if box.last_sender_id != reader_id and not box.is_read:
        box.is_read = True
    if updated_count > 0 or box.is_read:
        db.commit()
    return int(updated_count)
