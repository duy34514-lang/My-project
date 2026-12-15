from datetime import datetime, timezone
from fastapi import BackgroundTasks, HTTPException, status
from sqlalchemy import func, or_
from sqlalchemy.orm import Session

from app.database.session import utc_now
from app.models.job import Dispute, JobHistory
from app.models.post import Post
from app.models.user import User
from app.models.wallet import Wallet, WalletTransaction
from app.repositories import post_repo, token_repo, user_repo
from app.schemas.admin import AdminPostStatusUpdate, AdminUserStatusUpdate
from app.services import notification_services
from app.services.chat_ws import chat_ws_manager


def _as_utc(dt: datetime | None) -> datetime | None:
    if dt is None:
        return None
    if dt.tzinfo is None:
        return dt.replace(tzinfo=timezone.utc)
    return dt.astimezone(timezone.utc)


def get_overview(db: Session) -> dict:
    total_users = int(
        db.query(func.count(User.id)).filter(User.is_deleted.is_(False)).scalar() or 0
    )
    active_users = int(
        db.query(func.count(User.id))
        .filter(User.is_deleted.is_(False), User.is_active.is_(True))
        .scalar()
        or 0
    )
    locked_users = max(0, total_users - active_users)

    wallet_totals = (
        db.query(
            func.coalesce(func.sum(Wallet.balance), 0),
            func.coalesce(func.sum(Wallet.frozen_balance), 0),
        )
        .join(User, Wallet.user_id == User.id)
        .filter(User.is_deleted.is_(False))
        .first()
    )
    total_wallet_balance = int(wallet_totals[0] or 0) if wallet_totals else 0
    total_escrow_frozen = int(wallet_totals[1] or 0) if wallet_totals else 0

    withdraw_totals = (
        db.query(
            func.count(WalletTransaction.id),
            func.coalesce(func.sum(WalletTransaction.amount), 0),
        )
        .filter(
            WalletTransaction.tx_type == "withdraw",
            WalletTransaction.status == "pending",
        )
        .first()
    )
    pending_withdrawals_count = int(withdraw_totals[0] or 0) if withdraw_totals else 0
    pending_withdrawals_amount = int(withdraw_totals[1] or 0) if withdraw_totals else 0

    open_disputes_count = int(
        db.query(func.count(Dispute.id))
        .filter(Dispute.status.in_(("open", "review")))
        .scalar()
        or 0
    )

    pending_releases_count = int(
        db.query(func.count(JobHistory.id))
        .outerjoin(Dispute, Dispute.job_history_id == JobHistory.id)
        .filter(
            JobHistory.status == "completed",
            JobHistory.released_at.is_(None),
            Dispute.id.is_(None),
        )
        .scalar()
        or 0
    )

    total_posts_count = int(
        db.query(func.count(Post.id)).filter(Post.is_deleted.is_(False)).scalar() or 0
    )
    open_posts_count = int(
        db.query(func.count(Post.id))
        .filter(Post.is_deleted.is_(False), Post.status == "open")
        .scalar()
        or 0
    )

    action_badge_total = pending_withdrawals_count + open_disputes_count

    return {
        "total_users": total_users,
        "active_users": active_users,
        "locked_users": locked_users,
        "total_escrow_frozen": total_escrow_frozen,
        "total_wallet_balance": total_wallet_balance,
        "pending_withdrawals_count": pending_withdrawals_count,
        "pending_withdrawals_amount": pending_withdrawals_amount,
        "open_disputes_count": open_disputes_count,
        "pending_releases_count": pending_releases_count,
        "open_posts_count": open_posts_count,
        "total_posts_count": total_posts_count,
        "action_badge_total": action_badge_total,
    }


def _serialize_admin_user(u: User, w: Wallet | None) -> dict:
    return {
        "id": u.id,
        "username": u.username,
        "email": u.email,
        "phone_number": u.phone_number,
        "role": u.role,
        "auth_provider": u.auth_provider,
        "trust_score": int(u.trust_score),
        "is_active": bool(u.is_active),
        "wallet_balance": int(w.balance) if w else 0,
        "wallet_frozen_balance": int(w.frozen_balance) if w else 0,
        "created_at": _as_utc(u.created_at),
    }


def list_users(
    db: Session,
    *,
    q: str = "",
    role: str = "all",
    status_filter: str = "all",
    limit: int = 50,
    offset: int = 0,
) -> list[dict]:
    query = (
        db.query(User, Wallet)
        .outerjoin(Wallet, Wallet.user_id == User.id)
        .filter(User.is_deleted.is_(False))
    )
    keyword = q.strip()
    if keyword:
        pattern = f"%{keyword}%"
        query = query.filter(
            or_(
                User.username.ilike(pattern),
                User.email.ilike(pattern),
                User.phone_number.ilike(pattern),
            )
        )
    if role != "all":
        query = query.filter(User.role == role)
    if status_filter == "active":
        query = query.filter(User.is_active.is_(True))
    elif status_filter == "locked":
        query = query.filter(User.is_active.is_(False))

    rows = (
        query.order_by(User.created_at.desc(), User.id.desc())
        .offset(offset)
        .limit(limit)
        .all()
    )
    return [_serialize_admin_user(u, w) for u, w in rows]


def update_user_status(
    db: Session,
    *,
    admin_user: User,
    target_user_id: int,
    payload: AdminUserStatusUpdate,
    background_tasks: BackgroundTasks | None = None,
) -> dict:
    target = user_repo.get_by_id(db, target_user_id, for_update=True)
    if not target:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Không tìm thấy người dùng",
        )
    if target.id == admin_user.id:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Không thể tự khóa hoặc thay đổi trạng thái chính mình",
        )
    if target.role == "admin":
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Không thể khóa tài khoản quản trị viên khác",
        )

    target.is_active = payload.is_active
    if not payload.is_active:
        token_repo.revoke_all_for_user(db, target.id, commit=False)

    db.commit()
    db.refresh(target)

    if not payload.is_active and background_tasks is not None:
        background_tasks.add_task(chat_ws_manager.close_user_connections, target.id)

    wallet = db.query(Wallet).filter(Wallet.user_id == target.id).first()
    return _serialize_admin_user(target, wallet)


def _serialize_admin_post(post: Post, owner: User) -> dict:
    return {
        "id": post.id,
        "user_id": post.user_id,
        "owner_name": owner.username,
        "owner_email": owner.email,
        "post_type": post.post_type,
        "status": post.status,
        "title": post.title,
        "wage_amount": int(post.wage_amount) if post.wage_amount is not None else None,
        "wage_unit": post.wage_unit,
        "is_urgent": bool(post.is_urgent),
        "is_guaranteed": bool(post.is_guaranteed),
        "work_address": post.work_address,
        "start_time": _as_utc(post.start_time),
        "end_time": _as_utc(post.end_time),
        "created_at": _as_utc(post.created_at),
    }


def list_posts(
    db: Session,
    *,
    q: str = "",
    status_filter: str = "all",
    post_type: str = "all",
    limit: int = 50,
    offset: int = 0,
) -> list[dict]:
    query = (
        db.query(Post, User)
        .join(User, Post.user_id == User.id)
        .filter(Post.is_deleted.is_(False))
    )
    keyword = q.strip()
    if keyword:
        pattern = f"%{keyword}%"
        query = query.filter(
            or_(
                Post.title.ilike(pattern),
                Post.work_address.ilike(pattern),
                User.username.ilike(pattern),
                User.email.ilike(pattern),
            )
        )
    if status_filter != "all":
        query = query.filter(Post.status == status_filter)
    if post_type != "all":
        query = query.filter(Post.post_type == post_type)

    rows = (
        query.order_by(Post.created_at.desc(), Post.id.desc())
        .offset(offset)
        .limit(limit)
        .all()
    )
    return [_serialize_admin_post(post, owner) for post, owner in rows]


def update_post_status(
    db: Session,
    *,
    admin_user: User,
    post_id: int,
    payload: AdminPostStatusUpdate,
    background_tasks: BackgroundTasks | None = None,
) -> dict:
    post = post_repo.get_active_post(db, post_id, for_update=True)
    if not post:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Không tìm thấy bài đăng",
        )
    owner = user_repo.get_by_id(db, post.user_id)
    if not owner:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Không tìm thấy chủ bài đăng",
        )

    post.status = payload.status
    post.updated_at = utc_now()
    db.commit()
    db.refresh(post)

    if post.user_id != admin_user.id:
        reason_clean = (payload.reason or "").strip()
        if payload.status == "closed":
            reason_note = f" Lý do: {reason_clean}." if reason_clean else ""
            title = "Bài đăng của bạn đã bị Admin đóng/ẩn"
            body = f"Quản trị viên đã đóng bài đăng \"{post.title}\".{reason_note}"
        else:
            title = "Bài đăng của bạn đã được Admin mở lại"
            body = f"Quản trị viên đã mở lại bài đăng \"{post.title}\" trên bảng tin."

        notification_services.safe_notify(
            db,
            background_tasks,
            user_id=post.user_id,
            event_type="post_moderated",
            title=title,
            body=body,
            link_url="/",
            related_id=post.id,
        )

    return _serialize_admin_post(post, owner)
