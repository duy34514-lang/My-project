from typing import Literal
from fastapi import APIRouter, Depends, Query, Response, status
from sqlalchemy.orm import Session
from app.core.deps import get_current_user
from app.database.session import get_db
from app.models.user import User
from app.schemas.post import (
    CommentCreate,
    CommentDeleteResponse,
    CommentResponse,
    PostCreate,
    PostReactionRequest,
    PostReactionResponse,
    PostResponse,
    PostSaveResponse,
    PostUpdate,
)
from app.services import post_services

router = APIRouter(prefix="/api/posts", tags=["Posts"])


@router.get("", response_model=list[PostResponse])
def list_posts(
    post_type: Literal["hiring", "seeking"] | None = Query(default=None),
    is_urgent: bool | None = Query(default=None),
    limit: int = Query(default=20, ge=1, le=50),
    offset: int = Query(default=0, ge=0),
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    return post_services.list_posts(
        db,
        current_user_id=current_user.id,
        post_type=post_type,
        is_urgent=is_urgent,
        limit=limit,
        offset=offset,
    )


@router.get("/saved", response_model=list[PostResponse])
def list_saved_posts(
    limit: int = Query(default=20, ge=1, le=50),
    offset: int = Query(default=0, ge=0),
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    return post_services.list_saved_posts(
        db,
        current_user_id=current_user.id,
        limit=limit,
        offset=offset,
    )


@router.post("", response_model=PostResponse, status_code=status.HTTP_201_CREATED)
def create_post(
    post_in: PostCreate,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    return post_services.create_post(db, current_user, post_in)


@router.put("/{post_id}", response_model=PostResponse)
def update_post(
    post_id: int,
    post_in: PostUpdate,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    return post_services.update_post(
        db, post_id=post_id, current_user=current_user, post_in=post_in
    )


@router.delete("/{post_id}", status_code=status.HTTP_204_NO_CONTENT)
def delete_post(
    post_id: int,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    post_services.delete_post(db, post_id=post_id, current_user=current_user)
    return Response(status_code=status.HTTP_204_NO_CONTENT)


@router.post("/{post_id}/reaction", response_model=PostReactionResponse)
def toggle_post_reaction(
    post_id: int,
    body: PostReactionRequest | None = None,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    emoji_type = body.emoji_type if body else "love"
    return post_services.toggle_reaction(
        db, post_id=post_id, current_user=current_user, emoji_type=emoji_type
    )


@router.post("/{post_id}/save", response_model=PostSaveResponse)
def toggle_post_save(
    post_id: int,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    return post_services.toggle_save(
        db, post_id=post_id, current_user=current_user
    )


@router.get("/{post_id}/comments", response_model=list[CommentResponse])
def list_post_comments(
    post_id: int,
    limit: int = Query(default=50, ge=1, le=100),
    offset: int = Query(default=0, ge=0),
    _: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    return post_services.list_comments(
        db, post_id=post_id, limit=limit, offset=offset
    )


@router.post(
    "/{post_id}/comments",
    response_model=CommentResponse,
    status_code=status.HTTP_201_CREATED,
)
def create_post_comment(
    post_id: int,
    comment_in: CommentCreate,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    return post_services.create_comment(
        db, post_id=post_id, current_user=current_user, comment_in=comment_in
    )


@router.delete(
    "/{post_id}/comments/{comment_id}",
    response_model=CommentDeleteResponse,
)
def delete_post_comment(
    post_id: int,
    comment_id: int,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    return post_services.delete_comment(
        db, post_id=post_id, comment_id=comment_id, current_user=current_user
    )
