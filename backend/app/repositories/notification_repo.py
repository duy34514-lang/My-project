from sqlalchemy.orm import Session
from app.models.notification import Notification
from app.models.user import User


def create_notification(
    db: Session,
    *,
    user_id: int,
    event_type: str,
    title: str,
    body: str,
    link_url: str | None = None,
    related_id: int | None = None,
    commit: bool = True,
) -> Notification:
    row = Notification(
        user_id=user_id,
        event_type=event_type[:40],
        title=title[:180],
        body=body[:500],
        link_url=link_url[:255] if link_url else None,
        related_id=related_id,
    )
    db.add(row)
    if commit:
        db.commit()
        db.refresh(row)
    else:
        db.flush()
    return row


def get_by_id_for_user(
    db: Session, user_id: int, notification_id: int
) -> Notification | None:
    return (
        db.query(Notification)
        .filter(
            Notification.id == notification_id,
            Notification.user_id == user_id,
        )
        .first()
    )


def list_for_user(
    db: Session,
    user_id: int,
    *,
    limit: int = 30,
    offset: int = 0,
    unread_only: bool = False,
) -> list[Notification]:
    query = db.query(Notification).filter(Notification.user_id == user_id)
    if unread_only:
        query = query.filter(Notification.is_read.is_(False))
    return (
        query.order_by(Notification.created_at.desc(), Notification.id.desc())
        .offset(offset)
        .limit(limit)
        .all()
    )


def count_unread(db: Session, user_id: int) -> int:
    return int(
        db.query(Notification)
        .filter(
            Notification.user_id == user_id,
            Notification.is_read.is_(False),
        )
        .count()
    )


def mark_read(db: Session, user_id: int, notification_id: int) -> tuple[bool, int]:
    row = get_by_id_for_user(db, user_id, notification_id)
    if row is None:
        return False, 0
    changed = 0
    if not row.is_read:
        row.is_read = True
        db.commit()
        changed = 1
    return True, changed


def mark_all_read(db: Session, user_id: int) -> int:
    updated = (
        db.query(Notification)
        .filter(
            Notification.user_id == user_id,
            Notification.is_read.is_(False),
        )
        .update({"is_read": True}, synchronize_session=False)
    )
    db.commit()
    return int(updated)


def list_active_admin_ids(db: Session) -> list[int]:
    rows = (
        db.query(User.id)
        .filter(
            User.role == "admin",
            User.is_active.is_(True),
            User.is_deleted.is_(False),
        )
        .all()
    )
    return [int(r[0]) for r in rows]
