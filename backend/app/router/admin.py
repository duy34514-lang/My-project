from typing import Literal
from fastapi import APIRouter, BackgroundTasks, Depends, Path, Query
from sqlalchemy.orm import Session

from app.core.deps import require_role
from app.database.session import get_db
from app.models.user import User
from app.schemas.admin import (
    AdminOverviewOut,
    AdminPostItemOut,
    AdminPostStatusUpdate,
    AdminUserItemOut,
    AdminUserStatusUpdate,
)
from app.services import admin_services

router = APIRouter(prefix="/api/admin", tags=["Admin Console"])


@router.get("/overview", response_model=AdminOverviewOut)
def get_admin_overview(
    db: Session = Depends(get_db),
    _: User = Depends(require_role(["admin"])),
):
    return admin_services.get_overview(db)


@router.get("/users", response_model=list[AdminUserItemOut])
def list_admin_users(
    q: str = Query(default="", max_length=100),
    role: Literal["all", "user", "admin"] = Query(default="all"),
    status_filter: Literal["all", "active", "locked"] = Query(
        default="all", alias="status"
    ),
    limit: int = Query(default=50, ge=1, le=100),
    offset: int = Query(default=0, ge=0),
    db: Session = Depends(get_db),
    _: User = Depends(require_role(["admin"])),
):
    return admin_services.list_users(
        db,
        q=q,
        role=role,
        status_filter=status_filter,
        limit=limit,
        offset=offset,
    )


@router.patch("/users/{user_id}/status", response_model=AdminUserItemOut)
def update_admin_user_status(
    payload: AdminUserStatusUpdate,
    background_tasks: BackgroundTasks,
    user_id: int = Path(..., ge=1),
    db: Session = Depends(get_db),
    admin_user: User = Depends(require_role(["admin"])),
):
    return admin_services.update_user_status(
        db,
        admin_user=admin_user,
        target_user_id=user_id,
        payload=payload,
        background_tasks=background_tasks,
    )


@router.get("/posts", response_model=list[AdminPostItemOut])
def list_admin_posts(
    q: str = Query(default="", max_length=100),
    status_filter: Literal["all", "open", "closed"] = Query(
        default="all", alias="status"
    ),
    post_type: Literal["all", "hiring", "seeking", "social"] = Query(default="all"),
    limit: int = Query(default=50, ge=1, le=100),
    offset: int = Query(default=0, ge=0),
    db: Session = Depends(get_db),
    _: User = Depends(require_role(["admin"])),
):
    return admin_services.list_posts(
        db,
        q=q,
        status_filter=status_filter,
        post_type=post_type,
        limit=limit,
        offset=offset,
    )


@router.patch("/posts/{post_id}/status", response_model=AdminPostItemOut)
def update_admin_post_status(
    payload: AdminPostStatusUpdate,
    background_tasks: BackgroundTasks,
    post_id: int = Path(..., ge=1),
    db: Session = Depends(get_db),
    admin_user: User = Depends(require_role(["admin"])),
):
    return admin_services.update_post_status(
        db,
        admin_user=admin_user,
        post_id=post_id,
        payload=payload,
        background_tasks=background_tasks,
    )
