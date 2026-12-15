from datetime import datetime, timedelta, timezone
from sqlalchemy import func
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session, aliased

from app.models.job import Dispute, JobHistory, JobRequest
from app.models.post import Post
from app.models.user import User
from app.models.wallet import Wallet, WalletTransaction


def get_wallet_by_user_id(
    db: Session, user_id: int, *, for_update: bool = False
) -> Wallet | None:
    query = db.query(Wallet).filter(Wallet.user_id == user_id)
    if for_update:
        query = query.with_for_update()
    return query.first()


def get_or_create_wallet(
    db: Session, user_id: int, *, for_update: bool = False
) -> Wallet:
    wallet = get_wallet_by_user_id(db, user_id, for_update=for_update)
    if wallet is not None:
        return wallet

    wallet = Wallet(user_id=user_id, balance=0, frozen_balance=0)
    db.add(wallet)
    try:
        db.flush()
    except IntegrityError:
        db.rollback()
        wallet = get_wallet_by_user_id(db, user_id, for_update=for_update)
        if wallet is None:
            raise
        return wallet

    if for_update:
        wallet = get_wallet_by_user_id(db, user_id, for_update=True)
    return wallet


def lock_wallets_ordered(db: Session, user_ids: list[int]) -> dict[int, Wallet]:
    """Acquire FOR UPDATE locks on multiple wallets in ascending user_id order."""
    locked: dict[int, Wallet] = {}
    for uid in sorted(set(user_ids)):
        locked[uid] = get_or_create_wallet(db, uid, for_update=True)
    return locked


def get_transaction_by_id(
    db: Session, tx_id: int, *, for_update: bool = False
) -> WalletTransaction | None:
    query = db.query(WalletTransaction).filter(WalletTransaction.id == tx_id)
    if for_update:
        query = query.with_for_update()
    return query.first()


def get_active_escrow_freeze(
    db: Session, job_request_id: int, *, for_update: bool = False
) -> WalletTransaction | None:
    query = db.query(WalletTransaction).filter(
        WalletTransaction.job_request_id == job_request_id,
        WalletTransaction.tx_type == "escrow_freeze",
        WalletTransaction.status == "pending",
    )
    if for_update:
        query = query.with_for_update()
    return query.order_by(WalletTransaction.id.desc()).first()


def count_wallet_transactions(db: Session, wallet_id: int) -> int:
    return int(
        db.query(func.count(WalletTransaction.id))
        .filter(WalletTransaction.wallet_id == wallet_id)
        .scalar()
        or 0
    )


def sum_today_withdrawals(db: Session, wallet_id: int) -> int:
    vn_tz = timezone(timedelta(hours=7))
    now_vn = datetime.now(vn_tz)
    start_of_day_utc = (
        datetime(now_vn.year, now_vn.month, now_vn.day, tzinfo=vn_tz)
        .astimezone(timezone.utc)
        .replace(tzinfo=None)
    )
    total = (
        db.query(func.coalesce(func.sum(WalletTransaction.amount), 0))
        .filter(
            WalletTransaction.wallet_id == wallet_id,
            WalletTransaction.tx_type == "withdraw",
            WalletTransaction.status.in_(("pending", "completed")),
            WalletTransaction.created_at >= start_of_day_utc,
        )
        .scalar()
    )
    return int(total or 0)


def list_active_frozen_items(db: Session, wallet_id: int) -> list[tuple]:
    return (
        db.query(WalletTransaction, Post.title)
        .outerjoin(JobRequest, JobRequest.id == WalletTransaction.job_request_id)
        .outerjoin(Post, Post.id == JobRequest.post_id)
        .filter(
            WalletTransaction.wallet_id == wallet_id,
            WalletTransaction.tx_type.in_(("escrow_freeze", "withdraw")),
            WalletTransaction.status == "pending",
        )
        .order_by(WalletTransaction.created_at.desc(), WalletTransaction.id.desc())
        .all()
    )


def list_transactions_for_wallet(
    db: Session,
    wallet_id: int,
    *,
    category: str = "all",
    status_filter: str = "all",
    month: str = "",
    q: str = "",
    limit: int = 100,
) -> list[tuple]:
    query = (
        db.query(WalletTransaction, Post.title)
        .outerjoin(JobRequest, JobRequest.id == WalletTransaction.job_request_id)
        .outerjoin(Post, Post.id == JobRequest.post_id)
        .filter(WalletTransaction.wallet_id == wallet_id)
    )

    if category == "deposit":
        query = query.filter(WalletTransaction.tx_type == "deposit")
    elif category == "withdraw":
        query = query.filter(WalletTransaction.tx_type == "withdraw")
    elif category == "payout":
        query = query.filter(WalletTransaction.tx_type == "payout")
    elif category == "escrow":
        query = query.filter(
            WalletTransaction.tx_type.in_(
                ("escrow_freeze", "escrow_release", "escrow_refund")
            )
        )

    if status_filter != "all":
        query = query.filter(WalletTransaction.status == status_filter)

    if month and len(month) == 7 and month[4] == "-":
        try:
            yr, mo = int(month[:4]), int(month[5:7])
            if 1 <= mo <= 12:
                vn_tz = timezone(timedelta(hours=7))
                start_utc = (
                    datetime(yr, mo, 1, tzinfo=vn_tz)
                    .astimezone(timezone.utc)
                    .replace(tzinfo=None)
                )
                next_yr = yr + 1 if mo == 12 else yr
                next_mo = 1 if mo == 12 else mo + 1
                end_utc = (
                    datetime(next_yr, next_mo, 1, tzinfo=vn_tz)
                    .astimezone(timezone.utc)
                    .replace(tzinfo=None)
                )
                query = query.filter(
                    WalletTransaction.created_at >= start_utc,
                    WalletTransaction.created_at < end_utc,
                )
        except ValueError:
            pass

    rows = (
        query.order_by(WalletTransaction.created_at.desc(), WalletTransaction.id.desc())
        .limit(limit)
        .all()
    )

    needle = q.strip().lower()
    if needle:
        rows = [
            row
            for row in rows
            if needle in (row[0].provider_ref or "").lower()
            or needle in (row[1] or "").lower()
            or needle in str(row[0].id)
            or needle in (row[0].tx_type or "").lower()
        ]
    return rows


def list_pending_withdrawals(db: Session) -> list[tuple]:
    return (
        db.query(WalletTransaction, Wallet, User)
        .join(Wallet, Wallet.id == WalletTransaction.wallet_id)
        .join(User, User.id == Wallet.user_id)
        .filter(
            WalletTransaction.tx_type == "withdraw",
            WalletTransaction.status == "pending",
        )
        .order_by(WalletTransaction.created_at.asc(), WalletTransaction.id.asc())
        .all()
    )


def list_open_disputes(db: Session) -> list[tuple]:
    hirer_u = aliased(User)
    worker_u = aliased(User)
    return (
        db.query(Dispute, JobHistory, JobRequest, Post, hirer_u, worker_u)
        .join(JobHistory, JobHistory.id == Dispute.job_history_id)
        .join(JobRequest, JobRequest.id == JobHistory.job_request_id)
        .join(Post, Post.id == JobRequest.post_id)
        .join(hirer_u, hirer_u.id == JobRequest.hirer_id)
        .join(worker_u, worker_u.id == JobRequest.worker_id)
        .filter(Dispute.status.in_(("open", "review")))
        .order_by(Dispute.created_at.asc(), Dispute.id.asc())
        .all()
    )


def list_pending_releases(db: Session) -> list[tuple]:
    hirer_u = aliased(User)
    worker_u = aliased(User)
    return (
        db.query(JobHistory, JobRequest, Post, hirer_u, worker_u)
        .join(JobRequest, JobRequest.id == JobHistory.job_request_id)
        .join(Post, Post.id == JobRequest.post_id)
        .join(hirer_u, hirer_u.id == JobRequest.hirer_id)
        .join(worker_u, worker_u.id == JobRequest.worker_id)
        .filter(
            JobHistory.status == "completed",
            JobHistory.released_at.is_(None),
        )
        .order_by(JobHistory.checkout_at.asc(), JobHistory.id.asc())
        .all()
    )
