from datetime import datetime, timezone
import math
from typing import Any, Literal
from pydantic import BaseModel, Field, field_serializer, field_validator, model_validator
from app.services.upload_service import CHAT_MEDIA_PATH_RE


def _reject_bool(value: Any) -> Any:
    if isinstance(value, bool):
        raise ValueError("Giá trị không được là kiểu boolean")
    return value

IMAGE_SUFFIXES = (".jpg", ".png", ".webp")


def _serialize_dt(value: datetime | None) -> str | None:
    if value is None:
        return None
    aware = (
        value.replace(tzinfo=timezone.utc)
        if value.tzinfo is None
        else value.astimezone(timezone.utc)
    )
    return aware.isoformat().replace("+00:00", "Z")


class OpenChatBoxRequest(BaseModel):
    peer_user_id: int = Field(..., gt=0)
    post_id: int | None = Field(default=None, gt=0)

    @field_validator("peer_user_id", "post_id", mode="before")
    @classmethod
    def check_not_bool(cls, value: Any) -> Any:
        return _reject_bool(value)


class SendMessageRequest(BaseModel):
    message_type: Literal["text", "image", "file", "location"] = "text"
    content: str = Field(default="", max_length=2000)
    post_id: int | None = Field(default=None, gt=0)
    attachment_url: str | None = Field(default=None, max_length=255)
    attachment_name: str | None = Field(default=None, max_length=255)
    lat: float | None = None
    lng: float | None = None

    @field_validator("post_id", "lat", "lng", mode="before")
    @classmethod
    def check_numeric_not_bool(cls, value: Any) -> Any:
        return _reject_bool(value)

    @model_validator(mode="after")
    def validate_by_type(self) -> "SendMessageRequest":
        self.content = (self.content or "").strip()
        if self.attachment_url is not None:
            self.attachment_url = self.attachment_url.strip() or None
        if self.attachment_name is not None:
            self.attachment_name = self.attachment_name.strip() or None

        if self.message_type == "text":
            if not self.content:
                raise ValueError("Nội dung tin nhắn không được để trống")
            if self.attachment_url is not None or self.lat is not None or self.lng is not None:
                raise ValueError("Tin nhắn văn bản không được kèm tệp hoặc tọa độ")
            return self

        if self.message_type in ("image", "file"):
            if not self.attachment_url or not CHAT_MEDIA_PATH_RE.match(self.attachment_url):
                raise ValueError("Đường dẫn tệp đính kèm không hợp lệ")
            if self.message_type == "image" and not self.attachment_url.endswith(IMAGE_SUFFIXES):
                raise ValueError("Tin nhắn ảnh chỉ chấp nhận tệp .jpg, .png hoặc .webp")
            if self.lat is not None or self.lng is not None:
                raise ValueError("Tin nhắn tệp không được kèm tọa độ")
            return self

        # location
        if self.attachment_url is not None or self.attachment_name is not None:
            raise ValueError("Tin nhắn vị trí không được kèm tệp đính kèm")
        if self.lat is None or self.lng is None:
            raise ValueError("Vui lòng cung cấp đầy đủ tọa độ vĩ độ và kinh độ")
        if not (math.isfinite(self.lat) and math.isfinite(self.lng)):
            raise ValueError("Tọa độ GPS không hợp lệ")
        if not (-90.0 <= self.lat <= 90.0 and -180.0 <= self.lng <= 180.0):
            raise ValueError("Tọa độ GPS nằm ngoài phạm vi hợp lệ")
        return self


class ChatPeerOut(BaseModel):
    id: int
    username: str
    avatar_url: str | None = None
    role: str
    trust_score: int
    avg_rating: float | None = None
    review_count: int = 0
    is_online: bool = False
    can_call: bool = False
    phone_number: str | None = None


class ChatPostContextOut(BaseModel):
    id: int
    user_id: int
    post_type: str
    status: str
    title: str
    content: str | None = None
    wage_amount: int | None = None
    wage_unit: str | None = None
    urgent_bonus: int = 0
    is_urgent: bool = False
    is_guaranteed: bool = False
    work_address: str | None = None
    lat: float | None = None
    lng: float | None = None
    start_time: datetime | None = None
    end_time: datetime | None = None
    max_workers: int = 1
    backup_slots: int = 0
    job_request_id: int | None = None
    job_request_status: str | None = None
    job_history_id: int | None = None
    job_history_status: str | None = None

    @field_serializer("start_time", "end_time")
    def serialize_times(self, value: datetime | None) -> str | None:
        return _serialize_dt(value)


class ChatBoxOut(BaseModel):
    id: int
    peer: ChatPeerOut
    active_post: ChatPostContextOut | None = None
    last_message: str | None = None
    last_sender_id: int | None = None
    is_read: bool = False
    unread_count: int = 0
    updated_at: datetime

    @field_serializer("updated_at")
    def serialize_updated_at(self, value: datetime) -> str:
        return _serialize_dt(value) or ""


class ChatMessageOut(BaseModel):
    id: int
    chat_box_id: int
    sender_id: int
    post_id: int | None = None
    message_type: Literal["text", "image", "file", "location"]
    content: str
    attachment_url: str | None = None
    attachment_name: str | None = None
    lat: float | None = None
    lng: float | None = None
    is_read: bool = False
    created_at: datetime

    @field_serializer("created_at")
    def serialize_created_at(self, value: datetime) -> str:
        return _serialize_dt(value) or ""


class ChatMessagesPageOut(BaseModel):
    box: ChatBoxOut
    messages: list[ChatMessageOut]
    has_more: bool


class UnreadSummaryOut(BaseModel):
    unread_messages: int
    unread_boxes: int
