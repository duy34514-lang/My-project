from fastapi import APIRouter, Cookie, Depends, Response, status
from sqlalchemy.orm import Session

from app.core.config import settings
from app.core.deps import get_current_user
from app.database.session import get_db
from app.models.user import User
from app.schemas.user import (
    AuthResponse,
    ChangePasswordRequest,
    GoogleLoginRequest,
    SessionItemResponse,
    UserCreate,
    UserLogin,
    UserResponse,
)
from app.services import auth_services

router = APIRouter(prefix="/api/auth", tags=["Authentication"])

REFRESH_COOKIE_NAME = "refresh_token"
REFRESH_COOKIE_PATH = "/api/auth"


def _set_refresh_cookie(response: Response, raw_refresh_token: str) -> None:
    response.set_cookie(
        key=REFRESH_COOKIE_NAME,
        value=raw_refresh_token,
        httponly=True,
        secure=settings.COOKIE_SECURE,
        samesite=settings.COOKIE_SAMESITE,
        domain=settings.COOKIE_DOMAIN,
        path=REFRESH_COOKIE_PATH,
        max_age=settings.REFRESH_TOKEN_EXPIRE_DAYS * 86400,
    )


def _clear_refresh_cookie(response: Response) -> None:
    response.delete_cookie(
        key=REFRESH_COOKIE_NAME,
        httponly=True,
        secure=settings.COOKIE_SECURE,
        samesite=settings.COOKIE_SAMESITE,
        domain=settings.COOKIE_DOMAIN,
        path=REFRESH_COOKIE_PATH,
    )


@router.post("/register", response_model=UserResponse, status_code=status.HTTP_201_CREATED)
def register(user_in: UserCreate, db: Session = Depends(get_db)):
    user = auth_services.register_user(db, user_in)
    return auth_services.serialize_user(db, user)


@router.post("/login", response_model=AuthResponse)
def login(credentials: UserLogin, response: Response, db: Session = Depends(get_db)):
    user = auth_services.authenticate_user(db, credentials.email, credentials.password)
    access_token, raw_refresh, user = auth_services.issue_session(db, user)
    _set_refresh_cookie(response, raw_refresh)
    return {
        "access_token": access_token,
        "token_type": "bearer",
        "user": auth_services.serialize_user(db, user),
    }


@router.post("/google", response_model=AuthResponse)
def google_login(body: GoogleLoginRequest, response: Response, db: Session = Depends(get_db)):
    access_token, raw_refresh, user = auth_services.login_with_google(
        db, credential=body.credential
    )
    _set_refresh_cookie(response, raw_refresh)
    return {
        "access_token": access_token,
        "token_type": "bearer",
        "user": auth_services.serialize_user(db, user),
    }


@router.post("/refresh", response_model=AuthResponse)
def refresh_token(
    response: Response,
    refresh_token_cookie: str | None = Cookie(default=None, alias=REFRESH_COOKIE_NAME),
    db: Session = Depends(get_db),
):
    try:
        access_token, new_refresh, user = auth_services.refresh_session(
            db, refresh_token_cookie
        )
    except Exception:
        _clear_refresh_cookie(response)
        raise
    _set_refresh_cookie(response, new_refresh)
    return {
        "access_token": access_token,
        "token_type": "bearer",
        "user": auth_services.serialize_user(db, user),
    }


@router.post("/logout", status_code=status.HTTP_204_NO_CONTENT)
def logout(
    response: Response,
    refresh_token_cookie: str | None = Cookie(default=None, alias=REFRESH_COOKIE_NAME),
    db: Session = Depends(get_db),
):
    auth_services.logout_session(db, refresh_token_cookie)
    _clear_refresh_cookie(response)
    return Response(status_code=status.HTTP_204_NO_CONTENT)


@router.get("/me", response_model=UserResponse)
def get_me(
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    return auth_services.serialize_user(db, current_user)


@router.get("/sessions", response_model=list[SessionItemResponse])
def list_sessions(
    refresh_token_cookie: str | None = Cookie(default=None, alias=REFRESH_COOKIE_NAME),
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    return auth_services.list_user_sessions(db, current_user.id, refresh_token_cookie)


@router.post("/change-password")
def change_password(
    body: ChangePasswordRequest,
    refresh_token_cookie: str | None = Cookie(default=None, alias=REFRESH_COOKIE_NAME),
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    had_password = bool(current_user.hashed_password)
    revoked_count = auth_services.change_user_password(
        db,
        current_user,
        current_password=body.current_password,
        new_password=body.new_password,
        raw_refresh_token=refresh_token_cookie,
    )
    msg = (
        "Đổi mật khẩu thành công"
        if had_password
        else "Tạo mật khẩu đăng nhập thành công"
    )
    return {"message": msg, "revoked_other_sessions": revoked_count}


@router.post("/logout-all", status_code=status.HTTP_204_NO_CONTENT)
def logout_all(
    response: Response,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    auth_services.logout_all_sessions(db, current_user.id)
    _clear_refresh_cookie(response)
    return Response(status_code=status.HTTP_204_NO_CONTENT)
