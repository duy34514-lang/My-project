from datetime import datetime, timezone
from decimal import Decimal
from typing import Literal
from pydantic import BaseModel, ConfigDict, field_serializer, field_validator, model_validator
from app.services.upload_service import MAX_POST_FILES, POST_MEDIA_PATH_RE


def _to_naive_utc(value: datetime | None) -> datetime | None:
    if value is None:
        return None
    if value.tzinfo is not None:
        return value.astimezone(timezone.utc).replace(tzinfo=None)
    return value


class _PostFieldsBase(BaseModel):
    title: str
    content: str | None = None
    note: str | None = None
    image_urls: list[str] | None = None
    start_time: datetime | None = None
    end_time: datetime | None = None
    wage_amount: int | None = None
    wage_unit: Literal["shift", "hour"] | None = None
    max_workers: int = 1
    backup_slots: int = 0
    is_urgent: bool = False
    urgent_bonus: int = 0
    is_guaranteed: bool = False
    work_address: str | None = None
    lat: Decimal | None = None
    lng: Decimal | None = None

    @field_validator("title")
    @classmethod
    def validate_title(cls, value: str) -> str:
        cleaned = value.strip()
        if not cleaned or len(cleaned) > 200:
            raise ValueError("Tiêu đề phải từ 1 đến 200 ký tự")
        return cleaned

    @field_validator("content", "note")
    @classmethod
    def clean_optional_text(cls, value: str | None) -> str | None:
        if value is None:
            return None
        cleaned = value.strip()
        return cleaned or None

    @field_validator("work_address")
    @classmethod
    def validate_work_address(cls, value: str | None) -> str | None:
        if value is None:
            return None
        cleaned = value.strip()
        if len(cleaned) > 255:
            raise ValueError("Địa điểm làm việc tối đa 255 ký tự")
        return cleaned or None

    @field_validator("image_urls")
    @classmethod
    def validate_image_urls(cls, value: list[str] | None) -> list[str] | None:
        if value is None:
            return None
        if len(value) > MAX_POST_FILES:
            raise ValueError(f"Tối đa {MAX_POST_FILES} ảnh hoặc video")
        cleaned: list[str] = []
        for item in value:
            path = item.strip()
            if not POST_MEDIA_PATH_RE.match(path):
                raise ValueError("Đường dẫn tệp đính kèm không hợp lệ")
            cleaned.append(path)
        return cleaned or None

    @field_validator("wage_amount")
    @classmethod
    def validate_wage_amount(cls, value: int | None) -> int | None:
        if value is not None and value < 0:
            raise ValueError("Mức lương không được âm")
        return value

    @field_validator("max_workers")
    @classmethod
    def validate_max_workers(cls, value: int) -> int:
        if value < 1:
            raise ValueError("Số lượng tuyển tối thiểu là 1")
        return value

    @field_validator("backup_slots")
    @classmethod
    def validate_backup_slots(cls, value: int) -> int:
        if value < 0:
            raise ValueError("Suất dự phòng không được âm")
        return value

    @field_validator("urgent_bonus")
    @classmethod
    def validate_urgent_bonus(cls, value: int) -> int:
        if value < 0:
            raise ValueError("Thưởng khẩn cấp không được âm")
        return value

    @field_validator("lat")
    @classmethod
    def validate_lat(cls, value: Decimal | None) -> Decimal | None:
        if value is not None and (value < Decimal("-90") or value > Decimal("90")):
            raise ValueError("Vĩ độ (lat) phải nằm trong [-90, 90]")
        return value

    @field_validator("lng")
    @classmethod
    def validate_lng(cls, value: Decimal | None) -> Decimal | None:
        if value is not None and (value < Decimal("-180") or value > Decimal("180")):
            raise ValueError("Kinh độ (lng) phải nằm trong [-180, 180]")
        return value

    @model_validator(mode="after")
    def validate_common_fields(self) -> "_PostFieldsBase":
        self.start_time = _to_naive_utc(self.start_time)
        self.end_time = _to_naive_utc(self.end_time)

        if self.start_time and self.end_time and self.end_time <= self.start_time:
            raise ValueError("Thời gian kết thúc phải sau thời gian bắt đầu")

        if (self.lat is None) != (self.lng is None):
            raise ValueError("Tọa độ lat và lng phải đi cùng nhau")

        if self.wage_amount is not None and self.wage_unit is None:
            self.wage_unit = "shift"
        elif self.wage_amount is None:
            self.wage_unit = None

        return self


class PostCreate(_PostFieldsBase):
    post_type: Literal["hiring", "seeking"]

    @model_validator(mode="after")
    def validate_post_type_fields(self) -> "PostCreate":
        if self.post_type == "seeking":
            self.max_workers = 1
            self.backup_slots = 0
            self.is_guaranteed = False
            self.urgent_bonus = 0
        elif not self.is_urgent:
            self.urgent_bonus = 0
        return self


class PostUpdate(_PostFieldsBase):
    pass


class PostAuthorResponse(BaseModel):
    id: int
    username: str
    role: str
    trust_score: int
    avatar_url: str | None = None

    model_config = ConfigDict(from_attributes=True)


class PostResponse(BaseModel):
    id: int
    user_id: int
    post_type: str
    status: str
    title: str
    content: str | None
    image_urls: list[str] | None
    wage_amount: int | None
    wage_unit: str | None
    max_workers: int
    backup_slots: int
    is_guaranteed: bool
    is_urgent: bool
    urgent_bonus: int
    work_address: str | None
    lat: Decimal | None
    lng: Decimal | None
    start_time: datetime | None
    end_time: datetime | None
    note: str | None
    reaction_count: int
    comment_count: int
    my_reaction: str | None = None
    is_saved: bool = False
    my_request_id: int | None = None
    my_request_status: str | None = None
    my_request_type: str | None = None
    accepted_workers_count: int = 0
    standby_workers_count: int = 0
    created_at: datetime
    author: PostAuthorResponse

    @field_serializer("start_time", "end_time", "created_at")
    def serialize_utc_datetime(self, value: datetime | None) -> str | None:
        if value is None:
            return None
        aware = value.replace(tzinfo=timezone.utc) if value.tzinfo is None else value.astimezone(timezone.utc)
        return aware.isoformat().replace("+00:00", "Z")


class PostReactionRequest(BaseModel):
    emoji_type: Literal["love", "like", "haha", "wow"] = "love"


class PostReactionResponse(BaseModel):
    post_id: int
    my_reaction: str | None
    reaction_count: int


class PostSaveResponse(BaseModel):
    post_id: int
    is_saved: bool


class CommentCreate(BaseModel):
    content: str
    parent_id: int | None = None

    @field_validator("content")
    @classmethod
    def validate_content(cls, value: str) -> str:
        cleaned = value.strip()
        if not cleaned or len(cleaned) > 1000:
            raise ValueError("Nội dung bình luận phải từ 1 đến 1000 ký tự")
        return cleaned


class CommentResponse(BaseModel):
    id: int
    post_id: int
    user_id: int
    parent_id: int | None
    reply_to_user_id: int | None
    reply_to_username: str | None = None
    content: str
    created_at: datetime
    author: PostAuthorResponse

    @field_serializer("created_at")
    def serialize_created_at(self, value: datetime) -> str:
        aware = value.replace(tzinfo=timezone.utc) if value.tzinfo is None else value.astimezone(timezone.utc)
        return aware.isoformat().replace("+00:00", "Z")


class CommentDeleteResponse(BaseModel):
    comment_id: int
    comment_count: int
