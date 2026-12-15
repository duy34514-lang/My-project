from fastapi import APIRouter, Depends, Path, Query
from sqlalchemy.orm import Session

from app.core.deps import get_current_user
from app.database.session import get_db
from app.models.user import User
from app.schemas.notification import (
    NotificationListOut,
    NotificationMarkReadOut,
    NotificationUnreadCountOut,
)
from app.services import notification_services

router = APIRouter(prefix="/api/notifications", tags=["Notifications"])


@router.get("", response_model=NotificationListOut)
def list_my_notifications(
    limit: int = Query(default=30, ge=1, le=100),
    offset: int = Query(default=0, ge=0),
    unread_only: bool = Query(default=False),
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    return notification_services.list_notifications(
        db,
        user_id=current_user.id,
        limit=limit,
        offset=offset,
        unread_only=unread_only,
    )


@router.get("/unread-count", response_model=NotificationUnreadCountOut)
def get_my_unread_count(
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    return notification_services.get_unread_count(db, user_id=current_user.id)


@router.post("/{notification_id}/read", response_model=NotificationMarkReadOut)
def mark_notification_read(
    notification_id: int = Path(..., ge=1),
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    return notification_services.mark_read(
        db, user_id=current_user.id, notification_id=notification_id
    )


@router.post("/read-all", response_model=NotificationMarkReadOut)
def mark_all_notifications_read(
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    return notification_services.mark_all_read(db, user_id=current_user.id)
