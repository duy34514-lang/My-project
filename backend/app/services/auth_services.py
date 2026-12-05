from fastapi import HTTPException, status
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session
from google.oauth2 import id_token
from google.auth.transport import requests as google_requests

from app.core.config import setting
from app.core.security import hash_password, verify_password, creat_access_token
from app.repostories import user_repo
from app.schemas.user import UserCreat


def register_user(db: Session, user_in: UserCreat):
    if len(user_in.password.encode("utf-8")) > 72:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Mật khẩu không được vượt quá 72 byte",
        )

    if user_repo.get_by_email(db, user_in.email):
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Email đã tồn tại",
        )

    hash_pwd = hash_password(user_in.password)
    try:
        return user_repo.create_user(db, user_in.username, user_in.email, hash_pwd)
    except IntegrityError:
        db.rollback()
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Email đã tồn tại",
        )


def authenticate_user(db: Session, email: str, password: str) -> str:
    user = user_repo.get_by_email(db, email)
    if (
        not user
        or not user.hashed_password
        or not verify_password(password=password, hashed_password=user.hashed_password)
    ):
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="sai tên đăng nhập hoặc mật khẩu",
        )
    if not user.is_active:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="tài khoản đã bị khóa",
        )

    return creat_access_token(data={"sub": user.email, "role": user.role})


def login_with_google(db: Session, credential: str) -> dict:
    try:
        idinfo = id_token.verify_oauth2_token(
            credential,
            google_requests.Request(),
            setting.LOGIN_GOOGLE,
        )
    except ValueError:
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Token không hợp lệ hoặc đã hết hạn",
        )

    email = idinfo.get("email")
    if not email or not idinfo.get("email_verified"):
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Email Google chưa được xác minh",
        )

    user = user_repo.get_by_email(db, email=email)
    if not user:
        display_name = idinfo.get("name") or email.split("@")[0]
        try:
            user = user_repo.create_google_user(
                db, email=email, username=display_name)
        except IntegrityError:
            db.rollback()
            user = user_repo.get_by_email(db, email=email)

    if not user.is_active:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="tài khoản đã bị khóa",
        )

    access_token = creat_access_token(
        data={"sub": user.email, "role": user.role})
    return {
        "access_token": access_token,
        "token_type": "bearer",
        "user": {
            "id": user.id,
            "email": user.email,
            "username": user.username,
        },
    }
