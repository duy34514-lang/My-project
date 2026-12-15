from datetime import datetime, timezone
import logging
from fastapi import BackgroundTasks, HTTPException, status
from sqlalchemy.orm import Session

from app.repositories import notification_repo
from app.services.chat_ws import chat_ws_manager

logger = logging.getLogger(__name__)


def _as_utc(dt: datetime) -> datetime:
    if dt.tzinfo is None:
        return dt.replace(tzinfo=timezone.utc)
    return dt.astimezone(timezone.utc)


def format_vnd(amount: int | float | None) -> str:
    return f"{int(amount or 0):,}đ".replace(",", ".")


def serialize_notification(row) -> dict:
    return {
        "id": row.id,
        "user_id": row.user_id,
        "event_type": row.event_type,
        "title": row.title,
        "body": row.body,
        "link_url": row.link_url,
        "related_id": row.related_id,
        "is_read": bool(row.is_read),
        "created_at": _as_utc(row.created_at),
    }


def serialize_notification_ws(row) -> dict:
    data = serialize_notification(row)
    data["created_at"] = data["created_at"].isoformat()
    return data


async def _push_notification_ws(user_id: int, payload: dict) -> None:
    await chat_ws_manager.send_to_user(user_id, payload)


def dispatch_notification(
    db: Session,
    background_tasks: BackgroundTasks | None,
    *,
    user_id: int,
    event_type: str,
    title: str,
    body: str,
    link_url: str | None = None,
    related_id: int | None = None,
) -> dict:
    row = notification_repo.create_notification(
        db,
        user_id=user_id,
        event_type=event_type,
        title=title,
        body=body,
        link_url=link_url,
        related_id=related_id,
        commit=True,
    )
    unread_count = notification_repo.count_unread(db, user_id)
    if background_tasks is not None:
        ws_frame = {
            "type": "notification",
            "notification": serialize_notification_ws(row),
            "unread_count": unread_count,
        }
        background_tasks.add_task(_push_notification_ws, user_id, ws_frame)
    return serialize_notification(row)


def safe_notify(
    db: Session,
    background_tasks: BackgroundTasks | None,
    *,
    user_id: int | None,
    event_type: str,
    title: str,
    body: str,
    link_url: str | None = None,
    related_id: int | None = None,
) -> None:
    """Persist and enqueue a realtime notification without failing an already-committed operation."""
    if not user_id:
        return
    try:
        dispatch_notification(
            db,
            background_tasks,
            user_id=int(user_id),
            event_type=event_type,
            title=title,
            body=body,
            link_url=link_url,
            related_id=related_id,
        )
    except Exception:
        logger.exception(
            "Failed to dispatch notification event=%s to user_id=%s",
            event_type,
            user_id,
        )
        try:
            db.rollback()
        except Exception:
            logger.exception("Rollback after notification failure also failed")


def safe_notify_admins(
    db: Session,
    background_tasks: BackgroundTasks | None,
    *,
    event_type: str,
    title: str,
    body: str,
    link_url: str | None = None,
    related_id: int | None = None,
    exclude_user_id: int | None = None,
) -> None:
    """Send a notification to all active admin users without failing the parent transaction."""
    try:
        admin_ids = notification_repo.list_active_admin_ids(db)
    except Exception:
        logger.exception("Failed to list active admin IDs for event=%s", event_type)
        return

    for admin_id in admin_ids:
        if exclude_user_id is not None and admin_id == exclude_user_id:
            continue
        safe_notify(
            db,
            background_tasks,
            user_id=admin_id,
            event_type=event_type,
            title=title,
            body=body,
            link_url=link_url,
            related_id=related_id,
        )


def list_notifications(
    db: Session,
    *,
    user_id: int,
    limit: int = 30,
    offset: int = 0,
    unread_only: bool = False,
) -> dict:
    rows = notification_repo.list_for_user(
        db, user_id, limit=limit, offset=offset, unread_only=unread_only
    )
    unread_count = notification_repo.count_unread(db, user_id)
    return {
        "items": [serialize_notification(r) for r in rows],
        "unread_count": unread_count,
    }


def get_unread_count(db: Session, *, user_id: int) -> dict:
    return {"unread_count": notification_repo.count_unread(db, user_id)}


def mark_read(db: Session, *, user_id: int, notification_id: int) -> dict:
    found, changed = notification_repo.mark_read(db, user_id, notification_id)
    if not found:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Không tìm thấy thông báo",
        )
    return {
        "updated_count": changed,
        "unread_count": notification_repo.count_unread(db, user_id),
    }


def mark_all_read(db: Session, *, user_id: int) -> dict:
    updated = notification_repo.mark_all_read(db, user_id)
    return {
        "updated_count": updated,
        "unread_count": notification_repo.count_unread(db, user_id),
    }
