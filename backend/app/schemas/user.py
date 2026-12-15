from datetime import datetime
import re
from pydantic import BaseModel, ConfigDict, field_validator

EMAIL_PATTERN = re.compile(r"^[^@\s]+@[^@\s]+\.[^@\s]+$")


def _normalize_email(value: str) -> str:
    cleaned = value.strip().lower()
    if not cleaned or len(cleaned) > 100 or not EMAIL_PATTERN.match(cleaned):
        raise ValueError("Email không hợp lệ")
    return cleaned


def _validate_password_value(value: str) -> str:
    if len(value) < 8:
        raise ValueError("Mật khẩu phải có ít nhất 8 ký tự")
    if len(value.encode("utf-8")) > 72:
        raise ValueError("Mật khẩu không được vượt quá 72 byte")
    return value


class UserCreate(BaseModel):
    username: str
    email: str
    password: str

    @field_validator("username")
    @classmethod
    def validate_username(cls, value: str) -> str:
        cleaned = value.strip()
        if not cleaned or len(cleaned) > 50:
            raise ValueError("Tên hiển thị phải từ 1 đến 50 ký tự")
        return cleaned

    @field_validator("email")
    @classmethod
    def validate_email(cls, value: str) -> str:
        return _normalize_email(value)

    @field_validator("password")
    @classmethod
    def validate_password(cls, value: str) -> str:
        return _validate_password_value(value)


class GoogleLoginRequest(BaseModel):
    credential: str

    @field_validator("credential")
    @classmethod
    def validate_credential(cls, value: str) -> str:
        cleaned = value.strip()
        if not cleaned:
            raise ValueError("Thiếu Google credential")
        return cleaned


class UserLogin(BaseModel):
    email: str
    password: str

    @field_validator("email")
    @classmethod
    def validate_email(cls, value: str) -> str:
        return _normalize_email(value)


class UserResponse(BaseModel):
    id: int
    email: str
    username: str
    role: str
    trust_score: int
    auth_provider: str
    avatar_url: str | None = None

    model_config = ConfigDict(from_attributes=True)


class AuthResponse(BaseModel):
    access_token: str
    token_type: str = "bearer"
    user: UserResponse


class ChangePasswordRequest(BaseModel):
    current_password: str | None = None
    new_password: str

    @field_validator("new_password")
    @classmethod
    def validate_new_password(cls, value: str) -> str:
        return _validate_password_value(value)


class SessionItemResponse(BaseModel):
    id: int
    is_current: bool
    created_at: datetime
    expires_at: datetime
