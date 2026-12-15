from datetime import datetime, timezone
from fastapi import HTTPException, status
from sqlalchemy.orm import Session

from app.models.chat import ChatBox, ChatMessage
from app.models.job import JobHistory, JobRequest
from app.models.post import Post
from app.models.user import User, UserDetail
from app.repositories import chat_repo, job_request_repo, post_repo, user_repo
from app.schemas.chat import OpenChatBoxRequest, SendMessageRequest
from app.services.chat_ws import chat_ws_manager


def _as_utc(value: datetime) -> datetime:
    if value.tzinfo is None:
        return value.replace(tzinfo=timezone.utc)
    return value.astimezone(timezone.utc)


def _as_utc_opt(value: datetime | None) -> datetime | None:
    return _as_utc(value) if value is not None else None


def _build_preview(payload: SendMessageRequest) -> str:
    if payload.message_type == "image":
        return payload.content or "[Hình ảnh]"
    if payload.message_type == "file":
        name = payload.attachment_name or "Tài liệu"
        return f"[Tệp] {name}"
    if payload.message_type == "location":
        return "[Vị trí hiện tại]"
    return payload.content


def _serialize_message(msg: ChatMessage) -> dict:
    return {
        "id": msg.id,
        "chat_box_id": msg.chat_box_id,
        "sender_id": msg.sender_id,
        "post_id": msg.post_id,
        "message_type": msg.message_type,
        "content": msg.content,
        "attachment_url": msg.attachment_url,
        "attachment_name": msg.attachment_name,
        "lat": float(msg.lat) if msg.lat is not None else None,
        "lng": float(msg.lng) if msg.lng is not None else None,
        "is_read": bool(msg.is_read),
        "created_at": _as_utc(msg.created_at),
    }


def _serialize_post_context(
    post: Post | None,
    rel: tuple[JobRequest, JobHistory | None] | None,
) -> dict | None:
    if post is None:
        return None
    req = rel[0] if rel else None
    hist = rel[1] if rel else None
    return {
        "id": post.id,
        "user_id": post.user_id,
        "post_type": post.post_type,
        "status": post.status,
        "title": post.title,
        "content": post.content,
        "wage_amount": post.wage_amount,
        "wage_unit": post.wage_unit,
        "urgent_bonus": post.urgent_bonus,
        "is_urgent": bool(post.is_urgent),
        "is_guaranteed": bool(post.is_guaranteed),
        "work_address": post.work_address,
        "lat": float(post.lat) if post.lat is not None else None,
        "lng": float(post.lng) if post.lng is not None else None,
        "start_time": _as_utc_opt(post.start_time),
        "end_time": _as_utc_opt(post.end_time),
        "max_workers": post.max_workers,
        "backup_slots": post.backup_slots,
        "job_request_id": req.id if req else None,
        "job_request_status": req.status if req else None,
        "job_history_id": hist.id if hist else None,
        "job_history_status": hist.status if hist else None,
    }


def _serialize_boxes(
    db: Session, viewer_id: int, boxes: list[ChatBox]
) -> list[dict]:
    if not boxes:
        return []

    box_ids = [b.id for b in boxes]
    peer_ids = [b.user2_id if b.user1_id == viewer_id else b.user1_id for b in boxes]
    post_ids = list({b.active_post_id for b in boxes if b.active_post_id is not None})

    peers_map = chat_repo.get_peers_map(db, peer_ids)
    posts_map = chat_repo.get_posts_map(db, post_ids)
    ratings_map = job_request_repo.get_user_rating_stats(db, peer_ids)
    unread_map = chat_repo.count_unread_by_box(db, viewer_id, box_ids)
    callable_peers, post_peer_map = chat_repo.get_relationship_context(
        db, viewer_id, peer_ids
    )

    items: list[dict] = []
    for box in boxes:
        peer_id = box.user2_id if box.user1_id == viewer_id else box.user1_id
        peer_row: tuple[User, UserDetail | None] | None = peers_map.get(peer_id)
        if peer_row is None:
            continue
        peer_user, peer_detail = peer_row
        avg_rating, review_count = ratings_map.get(peer_id, (None, 0))
        can_call = peer_id in callable_peers and bool(peer_user.phone_number)
        active_post = posts_map.get(box.active_post_id) if box.active_post_id else None
        rel = (
            post_peer_map.get((active_post.id, peer_id))
            if active_post is not None
            else None
        )

        items.append(
            {
                "id": box.id,
                "peer": {
                    "id": peer_user.id,
                    "username": peer_user.username,
                    "avatar_url": peer_detail.avatar_url if peer_detail else None,
                    "role": peer_user.role,
                    "trust_score": peer_user.trust_score,
                    "avg_rating": avg_rating,
                    "review_count": review_count,
                    "is_online": chat_ws_manager.is_online(peer_id),
                    "can_call": can_call,
                    "phone_number": peer_user.phone_number if can_call else None,
                },
                "active_post": _serialize_post_context(active_post, rel),
                "last_message": box.last_message,
                "last_sender_id": box.last_sender_id,
                "is_read": bool(box.is_read),
                "unread_count": unread_map.get(box.id, 0),
                "updated_at": _as_utc(box.updated_at),
            }
        )
    return items


def _get_participant_box(db: Session, box_id: int, user_id: int) -> tuple[ChatBox, int]:
    box = chat_repo.get_box_by_id(db, box_id)
    if not box:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Không tìm thấy cuộc trò chuyện",
        )
    if user_id not in (box.user1_id, box.user2_id):
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Bạn không có quyền truy cập cuộc trò chuyện này",
        )
    peer_id = box.user2_id if box.user1_id == user_id else box.user1_id
    return box, peer_id


def open_or_get_box(
    db: Session, current_user: User, payload: OpenChatBoxRequest
) -> dict:
    if payload.peer_user_id == current_user.id:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Không thể nhắn tin với chính mình",
        )
    peer = user_repo.get_by_id(db, payload.peer_user_id)
    if not peer or not peer.is_active:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Không tìm thấy người dùng",
        )

    if payload.post_id is not None:
        post = post_repo.get_active_post(db, payload.post_id)
        if not post:
            raise HTTPException(
                status_code=status.HTTP_404_NOT_FOUND,
                detail="Không tìm thấy bài đăng",
            )

    box = chat_repo.get_or_create_box(
        db,
        current_user.id,
        payload.peer_user_id,
        active_post_id=payload.post_id,
    )
    serialized = _serialize_boxes(db, current_user.id, [box])
    if not serialized:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Không thể mở cuộc trò chuyện",
        )
    return serialized[0]


def list_my_boxes(
    db: Session,
    current_user: User,
    *,
    tab: str = "all",
    q: str = "",
) -> list[dict]:
    boxes = chat_repo.list_boxes_for_user(db, current_user.id)
    items = _serialize_boxes(db, current_user.id, boxes)

    if tab == "unread":
        items = [item for item in items if item["unread_count"] > 0]
    elif tab == "jobs":
        items = [item for item in items if item["active_post"] is not None]

    needle = q.strip().lower()
    if needle:
        items = [
            item
            for item in items
            if needle in (item["peer"]["username"] or "").lower()
            or needle in (item["last_message"] or "").lower()
            or needle in ((item["active_post"] or {}).get("title") or "").lower()
        ]
    return items


def get_box_messages(
    db: Session,
    current_user: User,
    box_id: int,
    *,
    before_id: int | None = None,
    limit: int = 50,
) -> dict:
    box, _ = _get_participant_box(db, box_id, current_user.id)
    serialized_boxes = _serialize_boxes(db, current_user.id, [box])
    if not serialized_boxes:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Không tìm thấy cuộc trò chuyện",
        )
    rows, has_more = chat_repo.list_messages(
        db, box.id, before_id=before_id, limit=limit
    )
    return {
        "box": serialized_boxes[0],
        "messages": [_serialize_message(m) for m in rows],
        "has_more": has_more,
    }


def send_message(
    db: Session,
    current_user: User,
    box_id: int,
    payload: SendMessageRequest,
) -> tuple[dict, int, dict, dict]:
    box, peer_id = _get_participant_box(db, box_id, current_user.id)

    peer = user_repo.get_by_id(db, peer_id)
    if not peer or not peer.is_active:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Người nhận hiện không khả dụng",
        )

    if payload.post_id is not None:
        post = post_repo.get_active_post(db, payload.post_id)
        if not post:
            raise HTTPException(
                status_code=status.HTTP_404_NOT_FOUND,
                detail="Không tìm thấy bài đăng gắn kèm",
            )

    preview_text = _build_preview(payload)
    msg = chat_repo.create_message(
        db,
        box,
        sender_id=current_user.id,
        message_type=payload.message_type,
        content=payload.content,
        preview_text=preview_text,
        post_id=payload.post_id,
        attachment_url=payload.attachment_url,
        attachment_name=payload.attachment_name,
        lat=payload.lat,
        lng=payload.lng,
    )

    msg_data = _serialize_message(msg)
    sender_box = _serialize_boxes(db, current_user.id, [box])[0]
    recipient_box = _serialize_boxes(db, peer_id, [box])[0]
    return msg_data, peer_id, sender_box, recipient_box


def mark_read(db: Session, current_user: User, box_id: int) -> tuple[int, int]:
    box, peer_id = _get_participant_box(db, box_id, current_user.id)
    updated_count = chat_repo.mark_box_read(db, box, current_user.id)
    return peer_id, updated_count


def get_unread_summary(db: Session, current_user: User) -> dict:
    unread_messages, unread_boxes = chat_repo.count_total_unread(db, current_user.id)
    return {
        "unread_messages": unread_messages,
        "unread_boxes": unread_boxes,
    }
