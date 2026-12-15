from datetime import datetime, timezone
from typing import Any, Literal
from pydantic import BaseModel, Field, field_serializer, field_validator
from app.services.upload_service import PROOF_IMAGE_PATH_RE


def _reject_bool(value: Any) -> Any:
    if isinstance(value, bool):
        raise ValueError("Giá trị không được là kiểu boolean")
    return value


def _clean_optional_text(value: str | None) -> str | None:
    if value is None:
        return None
    cleaned = value.strip()
    return cleaned or None


def _serialize_dt(value: datetime | None) -> str | None:
    if value is None:
        return None
    aware = (
        value.replace(tzinfo=timezone.utc)
        if value.tzinfo is None
        else value.astimezone(timezone.utc)
    )
    return aware.isoformat().replace("+00:00", "Z")


class JobRequestCreate(BaseModel):
    post_id: int = Field(..., ge=1)
    request_type: Literal["apply", "invite"]
    worker_id: int | None = Field(default=None, ge=1)
    slot_type: Literal["main", "backup"] = "main"
    agreed_wage: int | None = Field(default=None, ge=0)
    message: str | None = None

    @field_validator("message")
    @classmethod
    def validate_message(cls, value: str | None) -> str | None:
        cleaned = _clean_optional_text(value)
        if cleaned and len(cleaned) > 500:
            raise ValueError("Lời nhắn tối đa 500 ký tự")
        return cleaned


class JobRequestRespond(BaseModel):
    action: Literal["accept", "cancel"]
    slot_type: Literal["main", "backup"] | None = None


class PromoteBackupRequest(BaseModel):
    backup_bonus: int = Field(default=0, ge=0, le=50_000_000)
    agreed_wage: int | None = Field(default=None, ge=0, le=50_000_000)

    @field_validator("backup_bonus", "agreed_wage", mode="before")
    @classmethod
    def check_not_bool(cls, value: Any) -> Any:
        return _reject_bool(value)


class ShiftProofRequest(BaseModel):
    img_url: str
    lat: float = Field(..., ge=-90, le=90)
    lng: float = Field(..., ge=-180, le=180)

    @field_validator("img_url")
    @classmethod
    def validate_img_url(cls, value: str) -> str:
        cleaned = value.strip()
        if not PROOF_IMAGE_PATH_RE.match(cleaned):
            raise ValueError("Đường dẫn ảnh bằng chứng không hợp lệ")
        return cleaned


class DisputeCreateRequest(BaseModel):
    description_proof: str

    @field_validator("description_proof")
    @classmethod
    def validate_description(cls, value: str) -> str:
        cleaned = value.strip()
        if len(cleaned) < 5 or len(cleaned) > 2000:
            raise ValueError("Nội dung khiếu nại phải từ 5 đến 2000 ký tự")
        return cleaned


class ReviewCreateRequest(BaseModel):
    rating: int = Field(..., ge=1, le=5)
    comment: str | None = None

    @field_validator("comment")
    @classmethod
    def validate_comment(cls, value: str | None) -> str | None:
        cleaned = _clean_optional_text(value)
        if cleaned and len(cleaned) > 1000:
            raise ValueError("Nhận xét tối đa 1000 ký tự")
        return cleaned


class WorkHistorySummaryResponse(BaseModel):
    completed_count: int = 0
    total_income: int = 0
    avg_rating: float | None = None
    review_count: int = 0
    completion_rate: int | None = None
    abandoned_count: int = 0
    disputed_count: int = 0
    total_history_count: int = 0


class JobRequestSummaryResponse(BaseModel):
    received_invites_pending: int = 0
    received_applies_pending: int = 0
    sent_applies_pending: int = 0
    active_working_count: int = 0
    upcoming_accepted_count: int = 0
    standby_count: int = 0
    hiring_active_count: int = 0
    badge_total: int = 0


class OpenHiringPostOption(BaseModel):
    id: int
    title: str
    wage_amount: int | None = None
    wage_unit: str | None = None
    max_workers: int
    accepted_workers_count: int = 0
    backup_slots: int
    standby_workers_count: int = 0
    work_address: str | None = None
    start_time: datetime | None = None
    end_time: datetime | None = None
    is_urgent: bool = False
    is_guaranteed: bool = False

    @field_serializer("start_time", "end_time")
    def serialize_times(self, value: datetime | None) -> str | None:
        return _serialize_dt(value)


class JobPartnerResponse(BaseModel):
    id: int
    username: str
    role: str
    trust_score: int
    avatar_url: str | None = None
    phone_number: str | None = None
    avg_rating: float | None = None
    review_count: int = 0


class JobPostSnippetResponse(BaseModel):
    id: int
    user_id: int
    post_type: str
    status: str
    title: str
    work_address: str | None = None
    lat: float | None = None
    lng: float | None = None
    start_time: datetime | None = None
    end_time: datetime | None = None
    wage_amount: int | None = None
    wage_unit: str | None = None
    max_workers: int
    accepted_workers_count: int = 0
    backup_slots: int
    standby_workers_count: int = 0
    shift_hours: float | None = None
    is_urgent: bool
    urgent_bonus: int
    is_guaranteed: bool

    @field_serializer("start_time", "end_time")
    def serialize_times(self, value: datetime | None) -> str | None:
        return _serialize_dt(value)


class DisputeInfoResponse(BaseModel):
    id: int
    disputed_by_id: int
    description_proof: str
    status: str
    created_at: datetime

    @field_serializer("created_at")
    def serialize_created(self, value: datetime) -> str:
        return _serialize_dt(value) or ""


class MyReviewInfoResponse(BaseModel):
    id: int
    rating: int
    comment: str | None = None
    created_at: datetime

    @field_serializer("created_at")
    def serialize_created(self, value: datetime) -> str:
        return _serialize_dt(value) or ""


class JobHistoryInfoResponse(BaseModel):
    id: int
    status: str
    checkin_at: datetime | None = None
    checkout_at: datetime | None = None
    checkin_confirmed_at: datetime | None = None
    checkout_confirmed_at: datetime | None = None
    checkin_img_url: str | None = None
    checkout_img_url: str | None = None
    checkin_lat: float | None = None
    checkin_lng: float | None = None
    checkout_lat: float | None = None
    checkout_lng: float | None = None
    checkin_distance_m: int | None = None
    checkin_gps_status: str | None = None
    checkout_distance_m: int | None = None
    checkout_gps_status: str | None = None
    final_payout: int | None = None
    auto_release_at: datetime | None = None
    released_at: datetime | None = None
    dispute: DisputeInfoResponse | None = None
    my_review: MyReviewInfoResponse | None = None

    @field_serializer(
        "checkin_at",
        "checkout_at",
        "checkin_confirmed_at",
        "checkout_confirmed_at",
        "auto_release_at",
        "released_at",
    )
    def serialize_dt_fields(self, value: datetime | None) -> str | None:
        return _serialize_dt(value)


class JobRequestDetailResponse(BaseModel):
    id: int
    post_id: int
    hirer_id: int
    worker_id: int
    request_type: str
    slot_type: str
    agreed_wage: int | None = None
    message: str | None = None
    status: str
    created_at: datetime
    updated_at: datetime
    distance_km: float | None = None
    post: JobPostSnippetResponse
    hirer: JobPartnerResponse
    worker: JobPartnerResponse
    history: JobHistoryInfoResponse | None = None

    @field_serializer("created_at", "updated_at")
    def serialize_dt_fields(self, value: datetime) -> str:
        return _serialize_dt(value) or ""
