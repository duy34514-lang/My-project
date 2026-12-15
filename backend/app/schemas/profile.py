from datetime import datetime
import re
from typing import Literal
from pydantic import BaseModel, field_validator, model_validator
from app.services.upload_service import AVATAR_PATH_RE

PHONE_PATTERN = re.compile(r"^[0-9+][0-9\s\-]{7,19}$")


def _clean_optional_text(value: str | None) -> str | None:
    if value is None:
        return None
    cleaned = value.strip()
    return cleaned or None


class ProfileResponse(BaseModel):
    id: int
    email: str
    username: str
    phone_number: str | None = None
    role: str
    trust_score: int
    auth_provider: str
    has_password: bool
    created_at: datetime
    address: str | None = None
    height: float | None = None
    weight: float | None = None
    avatar_url: str | None = None
    gender: str | None = None
    birth_year: int | None = None
    description: str | None = None
    is_ready: bool = True
    last_lat: float | None = None
    last_lng: float | None = None


class ProfileUpdate(BaseModel):
    username: str
    phone_number: str | None = None
    gender: Literal["Nam", "Nữ", "Khác"] | None = None
    birth_year: int | None = None
    height: float | None = None
    weight: float | None = None
    address: str | None = None
    description: str | None = None
    avatar_url: str | None = None
    is_ready: bool = True
    last_lat: float | None = None
    last_lng: float | None = None

    @field_validator("username")
    @classmethod
    def validate_username(cls, value: str) -> str:
        cleaned = value.strip()
        if not cleaned or len(cleaned) > 50:
            raise ValueError("Tên người dùng phải từ 1 đến 50 ký tự")
        return cleaned

    @field_validator("phone_number")
    @classmethod
    def validate_phone_number(cls, value: str | None) -> str | None:
        cleaned = _clean_optional_text(value)
        if cleaned is None:
            return None
        if len(cleaned) > 20 or not PHONE_PATTERN.match(cleaned):
            raise ValueError("Số điện thoại không hợp lệ (8-20 ký tự)")
        return cleaned

    @field_validator("gender", mode="before")
    @classmethod
    def validate_gender(cls, value: str | None) -> str | None:
        return _clean_optional_text(value)

    @field_validator("birth_year")
    @classmethod
    def validate_birth_year(cls, value: int | None) -> int | None:
        if value is not None and not (1940 <= value <= 2015):
            raise ValueError("Năm sinh phải nằm trong khoảng 1940 - 2015")
        return value

    @field_validator("height")
    @classmethod
    def validate_height(cls, value: float | None) -> float | None:
        if value is not None and not (100 <= value <= 250):
            raise ValueError("Chiều cao phải nằm trong khoảng 100 - 250 cm")
        return value

    @field_validator("weight")
    @classmethod
    def validate_weight(cls, value: float | None) -> float | None:
        if value is not None and not (25 <= value <= 250):
            raise ValueError("Cân nặng phải nằm trong khoảng 25 - 250 kg")
        return value

    @field_validator("address")
    @classmethod
    def validate_address(cls, value: str | None) -> str | None:
        cleaned = _clean_optional_text(value)
        if cleaned and len(cleaned) > 255:
            raise ValueError("Địa chỉ không được vượt quá 255 ký tự")
        return cleaned

    @field_validator("description")
    @classmethod
    def validate_description(cls, value: str | None) -> str | None:
        cleaned = _clean_optional_text(value)
        if cleaned and len(cleaned) > 2000:
            raise ValueError("Giới thiệu bản thân tối đa 2000 ký tự")
        return cleaned

    @field_validator("avatar_url")
    @classmethod
    def validate_avatar_url(cls, value: str | None) -> str | None:
        cleaned = _clean_optional_text(value)
        if cleaned is None:
            return None
        if len(cleaned) > 255 or not AVATAR_PATH_RE.match(cleaned):
            raise ValueError("Đường dẫn ảnh đại diện không hợp lệ")
        return cleaned

    @field_validator("last_lat")
    @classmethod
    def validate_lat(cls, value: float | None) -> float | None:
        if value is not None and not (-90 <= value <= 90):
            raise ValueError("Vĩ độ không hợp lệ")
        return value

    @field_validator("last_lng")
    @classmethod
    def validate_lng(cls, value: float | None) -> float | None:
        if value is not None and not (-180 <= value <= 180):
            raise ValueError("Kinh độ không hợp lệ")
        return value

    @model_validator(mode="after")
    def validate_coords_pair(self) -> "ProfileUpdate":
        if (self.last_lat is None) != (self.last_lng is None):
            raise ValueError("Vĩ độ và kinh độ phải đi cùng nhau")
        return self


class PublicProfileResponse(BaseModel):
    id: int
    username: str
    role: str
    trust_score: int
    created_at: datetime
    avatar_url: str | None = None
    gender: str | None = None
    birth_year: int | None = None
    height: float | None = None
    weight: float | None = None
    general_area: str | None = None
    description: str | None = None
    is_ready: bool = True
    completed_jobs_count: int = 0
    completion_rate: int | None = None
    dispute_count: int = 0
    review_count: int = 0
    avg_rating: float | None = None


class PublicReviewItemResponse(BaseModel):
    id: int
    rating: int
    comment: str | None = None
    created_at: datetime
    reviewer_id: int
    reviewer_username: str
    reviewer_avatar_url: str | None = None
    reviewer_role: str
