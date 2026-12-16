from pathlib import Path
from typing import Any, Literal
from pydantic import field_validator
from pydantic_settings import BaseSettings, SettingsConfigDict

ENV_FILE = Path(__file__).resolve().parents[2] / ".env"


class Settings(BaseSettings):
    DATABASE_URL: str
    SECRET_KEY: str
    ALGORITHM: str = "HS256"
    ACCESS_TOKEN_EXPIRE_MINUTES: int = 15
    REFRESH_TOKEN_EXPIRE_DAYS: int = 7
    LOGIN_GOOGLE: str
    ALLOW_ORIGINS: str = "http://localhost:5173,http://127.0.0.1:5173"
    COOKIE_SECURE: bool = False
    COOKIE_SAMESITE: Literal["lax", "strict", "none"] = "lax"
    COOKIE_DOMAIN: str | None = None
    PAYMENT_MODE: Literal["mock", "payos"] = "mock"
    STORAGE_MODE: Literal["local", "cloudinary"] = "local"
    CLOUDINARY_CLOUD_NAME: str | None = None
    CLOUDINARY_API_KEY: str | None = None
    CLOUDINARY_API_SECRET: str | None = None
    CLOUDINARY_FOLDER: str = "casual-job"

    @field_validator("LOGIN_GOOGLE", mode="before")
    @classmethod
    def sanitize_google_client_id(cls, value: Any) -> Any:
        if isinstance(value, str):
            return value.strip().strip('"').strip("'").strip()
        return value

    @field_validator("COOKIE_DOMAIN", mode="before")
    @classmethod
    def sanitize_cookie_domain(cls, value: Any) -> Any:
        if isinstance(value, str):
            cleaned = value.strip().strip('"').strip("'").strip()
            return cleaned or None
        return value

    @field_validator(
        "CLOUDINARY_CLOUD_NAME",
        "CLOUDINARY_API_KEY",
        "CLOUDINARY_API_SECRET",
        "CLOUDINARY_FOLDER",
        mode="before",
    )
    @classmethod
    def sanitize_cloudinary_fields(cls, value: Any, info) -> Any:
        if isinstance(value, str):
            cleaned = value.strip().strip('"').strip("'").strip()
            if info.field_name == "CLOUDINARY_FOLDER":
                return cleaned.strip("/") or "casual-job"
            return cleaned or None
        return value

    @property
    def cors_origins(self) -> list[str]:
        return [origin.strip() for origin in self.ALLOW_ORIGINS.split(",") if origin.strip()]

    model_config = SettingsConfigDict(
        env_file=ENV_FILE,
        env_file_encoding="utf-8",
        extra="ignore",
    )


settings = Settings()
