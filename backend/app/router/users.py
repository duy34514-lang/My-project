from fastapi import APIRouter, Depends, Path, Query
from sqlalchemy.orm import Session

from app.core.deps import get_current_user
from app.database.session import get_db
from app.models.user import User
from app.schemas.profile import (
    ProfileResponse,
    ProfileUpdate,
    PublicProfileResponse,
    PublicReviewItemResponse,
)
from app.services import profile_services

router = APIRouter(prefix="/api/users", tags=["Users"])


@router.get("/me", response_model=ProfileResponse)
def get_my_profile(
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    return profile_services.get_my_profile(db, current_user)


@router.put("/me", response_model=ProfileResponse)
def update_my_profile(
    payload: ProfileUpdate,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    return profile_services.update_my_profile(db, current_user, payload)


@router.get("/{user_id}", response_model=PublicProfileResponse)
def get_public_profile(
    user_id: int = Path(..., ge=1),
    _: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    return profile_services.get_public_profile(db, user_id)


@router.get("/{user_id}/reviews", response_model=list[PublicReviewItemResponse])
def list_public_reviews(
    user_id: int = Path(..., ge=1),
    limit: int = Query(default=5, ge=1, le=50),
    offset: int = Query(default=0, ge=0),
    _: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    return profile_services.list_public_reviews(
        db, user_id, limit=limit, offset=offset
    )
