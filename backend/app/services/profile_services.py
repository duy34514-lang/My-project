from datetime import datetime, timezone
from fastapi import HTTPException, status
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session

from app.models.user import User, UserDetail
from app.repositories import user_repo
from app.schemas.profile import ProfileUpdate


def _as_utc(value: datetime) -> datetime:
    if value.tzinfo is None:
        return value.replace(tzinfo=timezone.utc)
    return value.astimezone(timezone.utc)


def _generalize_address(address: str | None) -> str | None:
    if not address:
        return None
    parts = [part.strip() for part in address.split(",") if part.strip()]
    if not parts:
        return None
    if len(parts) >= 2:
        return ", ".join(parts[-2:])
    return parts[0]


def _serialize_profile(user: User, detail: UserDetail | None) -> dict:
    return {
        "id": user.id,
        "email": user.email,
        "username": user.username,
        "phone_number": user.phone_number,
        "role": user.role,
        "trust_score": user.trust_score,
        "auth_provider": user.auth_provider,
        "has_password": bool(user.hashed_password),
        "created_at": _as_utc(user.created_at),
        "address": detail.address if detail else None,
        "height": float(detail.height) if detail and detail.height is not None else None,
        "weight": float(detail.weight) if detail and detail.weight is not None else None,
        "avatar_url": detail.avatar_url if detail else None,
        "gender": detail.gender if detail else None,
        "birth_year": detail.birth_year if detail else None,
        "description": detail.description if detail else None,
        "is_ready": bool(detail.is_ready) if detail else True,
        "last_lat": (
            float(detail.last_lat)
            if detail and detail.last_lat is not None
            else None
        ),
        "last_lng": (
            float(detail.last_lng)
            if detail and detail.last_lng is not None
            else None
        ),
    }


def get_my_profile(db: Session, user: User) -> dict:
    detail = user_repo.get_detail_by_user_id(db, user.id)
    return _serialize_profile(user, detail)


def update_my_profile(db: Session, user: User, payload: ProfileUpdate) -> dict:
    user_fields = {
        "username": payload.username,
        "phone_number": payload.phone_number,
    }
    detail_fields = {
        "gender": payload.gender,
        "birth_year": payload.birth_year,
        "height": payload.height,
        "weight": payload.weight,
        "address": payload.address,
        "description": payload.description,
        "avatar_url": payload.avatar_url,
        "is_ready": payload.is_ready,
        "last_lat": payload.last_lat,
        "last_lng": payload.last_lng,
    }

    try:
        updated = user_repo.update_profile(
            db,
            user.id,
            user_fields=user_fields,
            detail_fields=detail_fields,
        )
    except IntegrityError:
        db.rollback()
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Số điện thoại đã được sử dụng bởi tài khoản khác",
        )

    if not updated:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Không tìm thấy tài khoản",
        )

    updated_user, updated_detail = updated
    return _serialize_profile(updated_user, updated_detail)


def _get_active_member(db: Session, user_id: int) -> User:
    user = user_repo.get_by_id(db, user_id)
    if not user or not user.is_active:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Không tìm thấy thành viên",
        )
    return user


def get_public_profile(db: Session, user_id: int) -> dict:
    user = _get_active_member(db, user_id)
    detail = user_repo.get_detail_by_user_id(db, user.id)
    stats = user_repo.get_public_stats(db, user.id)

    return {
        "id": user.id,
        "username": user.username,
        "role": user.role,
        "trust_score": user.trust_score,
        "created_at": _as_utc(user.created_at),
        "avatar_url": detail.avatar_url if detail else None,
        "gender": detail.gender if detail else None,
        "birth_year": detail.birth_year if detail else None,
        "height": float(detail.height) if detail and detail.height is not None else None,
        "weight": float(detail.weight) if detail and detail.weight is not None else None,
        "general_area": _generalize_address(detail.address if detail else None),
        "description": detail.description if detail else None,
        "is_ready": bool(detail.is_ready) if detail else True,
        **stats,
    }


def list_public_reviews(
    db: Session, user_id: int, *, limit: int = 5, offset: int = 0
) -> list[dict]:
    _get_active_member(db, user_id)
    rows = user_repo.list_user_reviews(db, user_id, limit=limit, offset=offset)
    return [
        {
            "id": review.id,
            "rating": review.rating,
            "comment": review.comment,
            "created_at": _as_utc(review.created_at),
            "reviewer_id": reviewer.id,
            "reviewer_username": reviewer.username,
            "reviewer_avatar_url": reviewer_avatar_url,
            "reviewer_role": reviewer.role,
        }
        for review, reviewer, reviewer_avatar_url in rows
    ]
