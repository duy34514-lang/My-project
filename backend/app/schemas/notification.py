from datetime import datetime
from pydantic import BaseModel


class NotificationOut(BaseModel):
    id: int
    user_id: int
    event_type: str
    title: str
    body: str
    link_url: str | None = None
    related_id: int | None = None
    is_read: bool
    created_at: datetime


class NotificationListOut(BaseModel):
    items: list[NotificationOut]
    unread_count: int


class NotificationUnreadCountOut(BaseModel):
    unread_count: int


class NotificationMarkReadOut(BaseModel):
    updated_count: int
    unread_count: int
