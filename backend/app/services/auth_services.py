from datetime import datetime, timedelta, timezone
import logging
from fastapi import HTTPException, status
from google.auth.transport import requests as google_requests
from google.oauth2 import id_token
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session

from app.core.config import settings
from app.core.security import (
    create_access_token,
    generate_refresh_token,
    hash_password,
    hash_refresh_token,
    verify_password,
)
from app.database.session import utc_now
from app.models.user import User
from app.repositories import token_repo, user_repo
from app.schemas.user import UserCreate

logger = logging.getLogger(__name__)
_google_request = google_requests.Request()


def _build_access_token(user: User) -> str:
    return create_access_token(
        data={"sub": str(user.id), "email": user.email, "role": user.role}
    )


def register_user(db: Session, user_in: UserCreate) -> User:
    if user_repo.get_by_email(db, user_in.email):
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Email đã tồn tại",
        )

    hashed_pwd = hash_password(user_in.password)
    try:
        return user_repo.create_user_with_defaults(
            db,
            username=user_in.username,
            email=user_in.email,
            hashed_password=hashed_pwd,
            auth_provider="local",
        )
    except IntegrityError:
        db.rollback()
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Email đã tồn tại",
        )


def authenticate_user(db: Session, email: str, password: str) -> User:
    user = user_repo.get_by_email(db, email)
    if (
        not user
        or not user.hashed_password
        or not verify_password(password=password, hashed_password=user.hashed_password)
    ):
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Sai email hoặc mật khẩu",
        )
    if not user.is_active:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Tài khoản đã bị khóa",
        )
    return user


def issue_session(db: Session, user: User) -> tuple[str, str, User]:
    raw_refresh = generate_refresh_token()
    expires_at = utc_now() + timedelta(days=settings.REFRESH_TOKEN_EXPIRE_DAYS)
    token_repo.create_refresh_token(
        db,
        user_id=user.id,
        token_hash=hash_refresh_token(raw_refresh),
        expires_at=expires_at,
    )
    access_token = _build_access_token(user)
    return access_token, raw_refresh, user


def login_with_google(db: Session, credential: str) -> tuple[str, str, User]:
    try:
        idinfo = id_token.verify_oauth2_token(
            credential,
            _google_request,
            settings.LOGIN_GOOGLE,
            clock_skew_in_seconds=10,
        )
    except ValueError as exc:
        logger.warning("Google token verification failed: %s", exc)
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Token Google không hợp lệ hoặc đã hết hạn",
        )

    raw_email = idinfo.get("email")
    if not raw_email or not idinfo.get("email_verified"):
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Email Google chưa được xác minh",
        )

    email = raw_email.strip().lower()
    user = user_repo.get_by_email(db, email=email)
    if not user:
        raw_name = (idinfo.get("name") or email.split("@")[0]).strip()
        display_name = (raw_name or "user")[:50]
        try:
            user = user_repo.create_user_with_defaults(
                db,
                username=display_name,
                email=email,
                hashed_password=None,
                auth_provider="google",
            )
        except IntegrityError:
            db.rollback()
            user = user_repo.get_by_email(db, email=email)

    if not user:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Tài khoản không khả dụng",
        )
    if not user.is_active:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Tài khoản đã bị khóa",
        )

    return issue_session(db, user)


def refresh_session(db: Session, raw_refresh_token: str | None) -> tuple[str, str, User]:
    if not raw_refresh_token:
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Thiếu refresh token",
        )

    token_hash = hash_refresh_token(raw_refresh_token)
    existing = token_repo.get_by_hash(db, token_hash, for_update=True)
    if not existing:
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Phiên đăng nhập không hợp lệ",
        )

    # Reuse of a revoked token may indicate theft; revoke all active sessions for safety.
    if existing.revoked_at is not None:
        token_repo.revoke_all_for_user(db, existing.user_id)
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Phiên đăng nhập đã bị thu hồi",
        )

    if existing.expires_at <= utc_now():
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Phiên đăng nhập đã hết hạn",
        )

    user = user_repo.get_by_id(db, existing.user_id)
    if not user:
        token_repo.revoke_token(db, existing)
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Phiên đăng nhập không hợp lệ",
        )
    if not user.is_active:
        token_repo.revoke_all_for_user(db, user.id)
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Tài khoản đã bị khóa",
        )

    new_raw_refresh = generate_refresh_token()
    expires_at = utc_now() + timedelta(days=settings.REFRESH_TOKEN_EXPIRE_DAYS)
    token_repo.revoke_token(db, existing, commit=False)
    token_repo.create_refresh_token(
        db,
        user_id=user.id,
        token_hash=hash_refresh_token(new_raw_refresh),
        expires_at=expires_at,
        commit=False,
    )
    db.commit()

    access_token = _build_access_token(user)
    return access_token, new_raw_refresh, user


def logout_session(db: Session, raw_refresh_token: str | None) -> None:
    if not raw_refresh_token:
        return
    token_hash = hash_refresh_token(raw_refresh_token)
    existing = token_repo.get_active_by_hash(db, token_hash)
    if existing:
        token_repo.revoke_token(db, existing)


def _as_utc(dt: datetime) -> datetime:
    if dt.tzinfo is None:
        return dt.replace(tzinfo=timezone.utc)
    return dt.astimezone(timezone.utc)


def serialize_user(db: Session, user: User) -> dict:
    """Serialize User with avatar_url from UserDetail for auth responses."""
    detail = user_repo.get_detail_by_user_id(db, user.id)
    return {
        "id": user.id,
        "email": user.email,
        "username": user.username,
        "role": user.role,
        "trust_score": user.trust_score,
        "auth_provider": user.auth_provider,
        "avatar_url": detail.avatar_url if detail else None,
    }


def list_user_sessions(
    db: Session, user_id: int, raw_refresh_token: str | None
) -> list[dict]:
    current_hash = (
        hash_refresh_token(raw_refresh_token) if raw_refresh_token else None
    )
    rows = token_repo.list_active_for_user(db, user_id, limit=10)
    sessions = [
        {
            "id": row.id,
            "is_current": bool(current_hash and row.token_hash == current_hash),
            "created_at": _as_utc(row.created_at),
            "expires_at": _as_utc(row.expires_at),
        }
        for row in rows
    ]
    sessions.sort(key=lambda item: (not item["is_current"], -item["id"]))
    return sessions


def change_user_password(
    db: Session,
    user: User,
    *,
    current_password: str | None,
    new_password: str,
    raw_refresh_token: str | None,
) -> int:
    """Update or set password and revoke other active refresh sessions."""
    locked_user = user_repo.get_by_id(db, user.id, for_update=True)
    if not locked_user:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Không tìm thấy tài khoản",
        )

    if locked_user.hashed_password:
        if not current_password or not verify_password(
            password=current_password, hashed_password=locked_user.hashed_password
        ):
            raise HTTPException(
                status_code=status.HTTP_400_BAD_REQUEST,
                detail="Mật khẩu hiện tại không đúng",
            )
        if verify_password(
            password=new_password, hashed_password=locked_user.hashed_password
        ):
            raise HTTPException(
                status_code=status.HTTP_400_BAD_REQUEST,
                detail="Mật khẩu mới không được trùng mật khẩu hiện tại",
            )

    locked_user.hashed_password = hash_password(new_password)
    keep_hash = hash_refresh_token(
        raw_refresh_token) if raw_refresh_token else None
    revoked = token_repo.revoke_other_for_user(
        db, locked_user.id, keep_token_hash=keep_hash, commit=False
    )
    db.commit()
    return revoked


def logout_all_sessions(db: Session, user_id: int) -> None:
    token_repo.revoke_all_for_user(db, user_id)
