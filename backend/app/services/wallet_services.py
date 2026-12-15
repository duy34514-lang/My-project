from datetime import datetime, timezone
import uuid
from fastapi import BackgroundTasks, HTTPException, status
from sqlalchemy.orm import Session

from app.core.config import settings
from app.database.session import utc_now
from app.models.job import Dispute, JobHistory, JobRequest
from app.models.post import Post
from app.models.user import User
from app.models.wallet import Wallet, WalletTransaction
from app.repositories import job_request_repo, post_repo, wallet_repo
from app.schemas.wallet import (
    BankAccountUpdateRequest,
    DepositCreateRequest,
    DisputeResolveRequest,
    WithdrawCreateRequest,
)
from app.services import notification_services, payment_gateway

DAILY_WITHDRAW_LIMIT = 50_000_000


def _as_utc(dt: datetime) -> datetime:
    if dt.tzinfo is None:
        return dt.replace(tzinfo=timezone.utc)
    return dt.astimezone(timezone.utc)


def _gen_ref(prefix: str) -> str:
    ymd = utc_now().strftime("%Y%m%d")
    return f"{prefix}-{ymd}-{uuid.uuid4().hex[:6].upper()}"


def mask_account_number(account_no: str | None) -> str | None:
    if not account_no:
        return None
    cleaned = account_no.strip()
    if len(cleaned) <= 4:
        return cleaned
    tail = cleaned[-4:]
    return f"**** **** {tail}"


def _format_tx_row(tx: WalletTransaction, post_title: str | None, bank_name: str | None, bank_no: str | None) -> dict:
    job_tag = f"Job #{tx.job_request_id}" if tx.job_request_id else None
    post_suffix = f": {post_title}" if post_title else ""

    if tx.tx_type == "deposit":
        title = "Nạp tiền vào ví qua VietQR" if settings.PAYMENT_MODE == "mock" else "Nạp tiền vào ví"
        type_label = "Nạp tiền"
        direction = "in"
    elif tx.tx_type == "withdraw":
        bank_note = f" ({bank_name} - {mask_account_number(bank_no)})" if bank_name and bank_no else ""
        title = f"Rút tiền về tài khoản ngân hàng{bank_note}"
        type_label = "Rút tiền"
        direction = "out"
    elif tx.tx_type == "payout":
        title = f"Nhận tiền công{post_suffix}"
        type_label = f"Nhận tiền công ({job_tag})" if job_tag else "Nhận tiền công"
        direction = "in"
    elif tx.tx_type == "escrow_freeze":
        title = f"Tạm giữ bảo lãnh{post_suffix}"
        type_label = f"Đóng băng bảo lãnh ({job_tag})" if job_tag else "Đóng băng bảo lãnh"
        direction = "freeze" if tx.status == "pending" else "out"
    elif tx.tx_type == "escrow_release":
        title = f"Giải ngân bảo lãnh ca làm{post_suffix}"
        type_label = f"Giải ngân bảo lãnh ({job_tag})" if job_tag else "Giải ngân bảo lãnh"
        direction = "out"
    elif tx.tx_type == "escrow_refund":
        title = f"Hoàn tiền bảo lãnh{post_suffix}"
        type_label = f"Hoàn bảo lãnh ({job_tag})" if job_tag else "Hoàn bảo lãnh"
        direction = "in"
    else:
        title = tx.tx_type
        type_label = tx.tx_type
        direction = "in"

    return {
        "id": tx.id,
        "wallet_id": tx.wallet_id,
        "job_request_id": tx.job_request_id,
        "job_history_id": tx.job_history_id,
        "post_title": post_title,
        "amount": int(tx.amount),
        "tx_type": tx.tx_type,
        "direction": direction,
        "title": title,
        "type_label": type_label,
        "provider_ref": tx.provider_ref,
        "status": tx.status,
        "created_at": _as_utc(tx.created_at),
    }


def _serialize_wallet_overview(db: Session, wallet: Wallet) -> dict:
    daily_used = wallet_repo.sum_today_withdrawals(db, wallet.id)
    total_tx = wallet_repo.count_wallet_transactions(db, wallet.id)
    frozen_rows = wallet_repo.list_active_frozen_items(db, wallet.id)
    active_frozen_items = [
        {
            "id": tx.id,
            "tx_type": tx.tx_type,
            "amount": int(tx.amount),
            "job_request_id": tx.job_request_id,
            "post_title": post_title,
            "provider_ref": tx.provider_ref,
            "created_at": _as_utc(tx.created_at),
        }
        for tx, post_title in frozen_rows
    ]
    return {
        "id": wallet.id,
        "user_id": wallet.user_id,
        "balance": int(wallet.balance),
        "frozen_balance": int(wallet.frozen_balance),
        "bank_name": wallet.bank_name,
        "bank_account_number": wallet.bank_account_number,
        "bank_account_masked": mask_account_number(wallet.bank_account_number),
        "bank_account_holder": wallet.bank_account_holder,
        "daily_withdraw_limit": DAILY_WITHDRAW_LIMIT,
        "daily_withdraw_used": daily_used,
        "payment_mode": settings.PAYMENT_MODE,
        "total_transactions": total_tx,
        "active_frozen_items": active_frozen_items,
        "updated_at": _as_utc(wallet.updated_at),
    }


def get_wallet_overview(db: Session, current_user: User) -> dict:
    wallet = wallet_repo.get_or_create_wallet(db, current_user.id)
    db.commit()
    db.refresh(wallet)
    return _serialize_wallet_overview(db, wallet)


def update_bank_account(
    db: Session, current_user: User, payload: BankAccountUpdateRequest
) -> dict:
    wallet = wallet_repo.get_or_create_wallet(db, current_user.id, for_update=True)
    wallet.bank_name = payload.bank_name.upper()
    wallet.bank_account_number = payload.bank_account_number
    wallet.bank_account_holder = payload.bank_account_holder.upper()
    wallet.updated_at = utc_now()
    db.commit()
    db.refresh(wallet)
    return _serialize_wallet_overview(db, wallet)


def list_my_transactions(
    db: Session,
    current_user: User,
    *,
    category: str = "all",
    status_filter: str = "all",
    month: str = "",
    q: str = "",
) -> list[dict]:
    wallet = wallet_repo.get_or_create_wallet(db, current_user.id)
    db.commit()
    rows = wallet_repo.list_transactions_for_wallet(
        db,
        wallet.id,
        category=category,
        status_filter=status_filter,
        month=month,
        q=q,
    )
    return [
        _format_tx_row(tx, post_title, wallet.bank_name, wallet.bank_account_number)
        for tx, post_title in rows
    ]


def create_deposit(
    db: Session, current_user: User, payload: DepositCreateRequest
) -> dict:
    wallet = wallet_repo.get_or_create_wallet(db, current_user.id, for_update=True)
    provider_ref = _gen_ref("TX")
    tx = WalletTransaction(
        wallet_id=wallet.id,
        amount=payload.amount,
        tx_type="deposit",
        provider_ref=provider_ref,
        status="pending",
    )
    db.add(tx)
    db.flush()

    intent = payment_gateway.create_deposit_intent(
        tx_id=tx.id,
        amount=payload.amount,
        user=current_user,
        provider_ref=provider_ref,
    )
    db.commit()
    db.refresh(tx)

    return {
        "transaction": _format_tx_row(
            tx, None, wallet.bank_name, wallet.bank_account_number
        ),
        **intent,
    }


def mock_confirm_deposit(db: Session, current_user: User, tx_id: int) -> dict:
    if settings.PAYMENT_MODE != "mock":
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Chỉ hỗ trợ giả lập thanh toán khi PAYMENT_MODE=mock",
        )

    tx = wallet_repo.get_transaction_by_id(db, tx_id, for_update=True)
    if not tx:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Không tìm thấy giao dịch nạp tiền",
        )

    wallet = wallet_repo.get_or_create_wallet(db, current_user.id, for_update=True)
    if tx.wallet_id != wallet.id:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Bạn không có quyền xác nhận giao dịch này",
        )
    if tx.tx_type != "deposit":
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Giao dịch này không phải giao dịch nạp tiền",
        )
    if tx.status != "pending":
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Giao dịch nạp tiền này đã được xử lý trước đó",
        )

    wallet.balance = int(wallet.balance) + int(tx.amount)
    wallet.updated_at = utc_now()
    tx.status = "completed"
    db.commit()
    db.refresh(wallet)
    return _serialize_wallet_overview(db, wallet)


def request_withdrawal(
    db: Session,
    current_user: User,
    payload: WithdrawCreateRequest,
    background_tasks: BackgroundTasks | None = None,
) -> dict:
    wallet = wallet_repo.get_or_create_wallet(db, current_user.id, for_update=True)

    bank_name = (payload.bank_name or wallet.bank_name or "").strip().upper()
    bank_account_number = "".join(
        ch for ch in (payload.bank_account_number or wallet.bank_account_number or "").strip() if ch.isalnum()
    )
    bank_account_holder = (payload.bank_account_holder or wallet.bank_account_holder or "").strip().upper()

    if len(bank_name) < 2 or len(bank_account_number) < 6 or len(bank_account_holder) < 2:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Vui lòng liên kết tài khoản ngân hàng hợp lệ trước khi rút tiền",
        )

    # Save bank info on wallet if it was empty
    if not wallet.bank_account_number:
        wallet.bank_name = bank_name
        wallet.bank_account_number = bank_account_number
        wallet.bank_account_holder = bank_account_holder

    daily_used = wallet_repo.sum_today_withdrawals(db, wallet.id)
    if daily_used + payload.amount > DAILY_WITHDRAW_LIMIT:
        remaining = max(0, DAILY_WITHDRAW_LIMIT - daily_used)
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail=f"Vượt hạn mức rút 50.000.000đ/ngày (hôm nay còn lại {remaining:,}đ)".replace(",", "."),
        )

    if int(wallet.balance) < payload.amount:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail=f"Số dư khả dụng ({int(wallet.balance):,}đ) không đủ để rút {payload.amount:,}đ".replace(",", "."),
        )

    wallet.balance = int(wallet.balance) - payload.amount
    wallet.frozen_balance = int(wallet.frozen_balance) + payload.amount
    wallet.updated_at = utc_now()

    tx = WalletTransaction(
        wallet_id=wallet.id,
        amount=payload.amount,
        tx_type="withdraw",
        provider_ref=_gen_ref("WDR"),
        status="pending",
    )
    db.add(tx)
    db.commit()
    db.refresh(tx)
    db.refresh(wallet)

    # Option 1B: Notify active admins when a new withdrawal request is submitted
    notification_services.safe_notify_admins(
        db,
        background_tasks,
        event_type="withdraw_requested",
        title="Yêu cầu rút tiền mới",
        body=(
            f"{current_user.username} yêu cầu rút "
            f"{notification_services.format_vnd(tx.amount)} về {bank_name}."
        ),
        link_url="/admin?tab=withdrawals",
        related_id=tx.id,
        exclude_user_id=current_user.id,
    )
    return _serialize_wallet_overview(db, wallet)


# ==================== REUSABLE ESCROW TRANSACTION HELPERS ====================
# These helpers mutate the caller's DB transaction without calling db.commit(),
# so job_request_services / admin actions remain strictly atomic.

def freeze_escrow_tx(
    db: Session,
    *,
    hirer_id: int,
    job_request_id: int,
    job_history_id: int,
    amount: int,
) -> None:
    if amount <= 0:
        return
    existing = wallet_repo.get_active_escrow_freeze(db, job_request_id, for_update=True)
    if existing is not None:
        return

    hirer_wallet = wallet_repo.get_or_create_wallet(db, hirer_id, for_update=True)
    if int(hirer_wallet.balance) < amount:
        shortfall = amount - int(hirer_wallet.balance)
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail=(
                f"Số dư khả dụng không đủ để đóng băng bảo lãnh {amount:,}đ "
                f"(còn thiếu {shortfall:,}đ). Vui lòng nạp thêm tiền vào Ví."
            ).replace(",", "."),
        )

    hirer_wallet.balance = int(hirer_wallet.balance) - amount
    hirer_wallet.frozen_balance = int(hirer_wallet.frozen_balance) + amount
    hirer_wallet.updated_at = utc_now()

    db.add(
        WalletTransaction(
            wallet_id=hirer_wallet.id,
            job_request_id=job_request_id,
            job_history_id=job_history_id,
            amount=amount,
            tx_type="escrow_freeze",
            provider_ref=f"ESC-FRZ-{job_request_id}-{uuid.uuid4().hex[:6].upper()}",
            status="pending",
        )
    )


def release_escrow_tx(
    db: Session,
    *,
    hirer_id: int,
    worker_id: int,
    job_request_id: int,
    job_history_id: int,
    amount: int,
) -> None:
    freeze_tx = wallet_repo.get_active_escrow_freeze(db, job_request_id, for_update=True)
    wallets = wallet_repo.lock_wallets_ordered(db, [hirer_id, worker_id])
    hirer_wallet = wallets[hirer_id]
    worker_wallet = wallets[worker_id]

    if freeze_tx is not None:
        payout = int(freeze_tx.amount)
        if int(hirer_wallet.frozen_balance) < payout:
            raise HTTPException(
                status_code=status.HTTP_400_BAD_REQUEST,
                detail="Số tiền bảo lãnh đang đóng băng không khớp để giải ngân",
            )
        hirer_wallet.frozen_balance = int(hirer_wallet.frozen_balance) - payout
        freeze_tx.status = "completed"
    else:
        payout = int(amount)
        if payout <= 0:
            return
        if int(hirer_wallet.balance) < payout:
            raise HTTPException(
                status_code=status.HTTP_400_BAD_REQUEST,
                detail="Số dư khả dụng của người thuê không đủ để giải ngân ca làm cũ",
            )
        hirer_wallet.balance = int(hirer_wallet.balance) - payout

    if payout <= 0:
        return

    now = utc_now()
    hirer_wallet.updated_at = now
    worker_wallet.balance = int(worker_wallet.balance) + payout
    worker_wallet.updated_at = now

    db.add(
        WalletTransaction(
            wallet_id=hirer_wallet.id,
            job_request_id=job_request_id,
            job_history_id=job_history_id,
            amount=payout,
            tx_type="escrow_release",
            provider_ref=f"ESC-REL-{job_history_id}-{uuid.uuid4().hex[:6].upper()}",
            status="completed",
        )
    )
    db.add(
        WalletTransaction(
            wallet_id=worker_wallet.id,
            job_request_id=job_request_id,
            job_history_id=job_history_id,
            amount=payout,
            tx_type="payout",
            provider_ref=f"payout_hist_{job_history_id}",
            status="completed",
        )
    )


def refund_escrow_tx(
    db: Session,
    *,
    hirer_id: int,
    job_request_id: int,
    job_history_id: int | None,
) -> int:
    freeze_tx = wallet_repo.get_active_escrow_freeze(db, job_request_id, for_update=True)
    if freeze_tx is None:
        return 0

    hirer_wallet = wallet_repo.get_or_create_wallet(db, hirer_id, for_update=True)
    refund_amt = int(freeze_tx.amount)
    if int(hirer_wallet.frozen_balance) < refund_amt:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Số tiền đóng băng không đủ để hoàn trả",
        )

    hirer_wallet.frozen_balance = int(hirer_wallet.frozen_balance) - refund_amt
    hirer_wallet.balance = int(hirer_wallet.balance) + refund_amt
    hirer_wallet.updated_at = utc_now()
    freeze_tx.status = "reversed"

    db.add(
        WalletTransaction(
            wallet_id=hirer_wallet.id,
            job_request_id=job_request_id,
            job_history_id=job_history_id,
            amount=refund_amt,
            tx_type="escrow_refund",
            provider_ref=f"ESC-REF-{job_request_id}-{uuid.uuid4().hex[:6].upper()}",
            status="completed",
        )
    )
    return refund_amt


# ==================== ADMIN WALLET & DISPUTE CONSOLE ====================

def admin_list_withdrawals(db: Session) -> list[dict]:
    rows = wallet_repo.list_pending_withdrawals(db)
    return [
        {
            "id": tx.id,
            "wallet_id": wallet.id,
            "user_id": user.id,
            "username": user.username,
            "email": user.email,
            "amount": int(tx.amount),
            "provider_ref": tx.provider_ref,
            "bank_name": wallet.bank_name,
            "bank_account_number": wallet.bank_account_number,
            "bank_account_holder": wallet.bank_account_holder,
            "status": tx.status,
            "created_at": _as_utc(tx.created_at),
        }
        for tx, wallet, user in rows
    ]


def admin_approve_withdrawal(
    db: Session,
    tx_id: int,
    background_tasks: BackgroundTasks | None = None,
) -> dict:
    tx = wallet_repo.get_transaction_by_id(db, tx_id, for_update=True)
    if not tx:
        raise HTTPException(status_code=404, detail="Không tìm thấy lệnh rút tiền")
    if tx.tx_type != "withdraw":
        raise HTTPException(status_code=400, detail="Giao dịch không phải lệnh rút tiền")
    if tx.status != "pending":
        raise HTTPException(status_code=400, detail="Lệnh rút tiền đã được xử lý trước đó")

    wallet = (
        db.query(Wallet)
        .filter(Wallet.id == tx.wallet_id)
        .with_for_update()
        .first()
    )
    if not wallet or int(wallet.frozen_balance) < int(tx.amount):
        raise HTTPException(
            status_code=400,
            detail="Số tiền tạm giữ không đủ để duyệt lệnh rút",
        )

    wallet.frozen_balance = int(wallet.frozen_balance) - int(tx.amount)
    wallet.updated_at = utc_now()
    tx.status = "completed"
    db.commit()

    notification_services.safe_notify(
        db,
        background_tasks,
        user_id=wallet.user_id,
        event_type="withdraw_approved",
        title="Lệnh rút tiền đã được duyệt",
        body=(
            f"Admin đã duyệt lệnh rút {notification_services.format_vnd(tx.amount)} "
            f"(Mã {tx.provider_ref or f'#{tx.id}'})."
        ),
        link_url="/wallet",
        related_id=tx.id,
    )
    return {"id": tx.id, "status": tx.status, "amount": int(tx.amount)}


def admin_reject_withdrawal(
    db: Session,
    tx_id: int,
    reason: str | None = None,
    background_tasks: BackgroundTasks | None = None,
) -> dict:
    tx = wallet_repo.get_transaction_by_id(db, tx_id, for_update=True)
    if not tx:
        raise HTTPException(status_code=404, detail="Không tìm thấy lệnh rút tiền")
    if tx.tx_type != "withdraw":
        raise HTTPException(status_code=400, detail="Giao dịch không phải lệnh rút tiền")
    if tx.status != "pending":
        raise HTTPException(status_code=400, detail="Lệnh rút tiền đã được xử lý trước đó")

    wallet = (
        db.query(Wallet)
        .filter(Wallet.id == tx.wallet_id)
        .with_for_update()
        .first()
    )
    if not wallet or int(wallet.frozen_balance) < int(tx.amount):
        raise HTTPException(
            status_code=400,
            detail="Số tiền tạm giữ không đủ để hoàn về số dư khả dụng",
        )

    wallet.frozen_balance = int(wallet.frozen_balance) - int(tx.amount)
    wallet.balance = int(wallet.balance) + int(tx.amount)
    wallet.updated_at = utc_now()
    tx.status = "failed"
    db.commit()

    reason_text = f" Lý do: {reason}." if reason else ""
    notification_services.safe_notify(
        db,
        background_tasks,
        user_id=wallet.user_id,
        event_type="withdraw_rejected",
        title="Lệnh rút tiền bị từ chối",
        body=(
            f"Lệnh rút {notification_services.format_vnd(tx.amount)} bị từ chối "
            f"và đã hoàn về số dư khả dụng.{reason_text}"
        ),
        link_url="/wallet",
        related_id=tx.id,
    )
    return {"id": tx.id, "status": tx.status, "amount": int(tx.amount), "reason": reason}


def admin_list_disputes(db: Session) -> list[dict]:
    rows = wallet_repo.list_open_disputes(db)
    items: list[dict] = []
    for dispute, history, req, post, hirer_u, worker_u in rows:
        freeze_tx = wallet_repo.get_active_escrow_freeze(db, req.id)
        escrow_amt = int(freeze_tx.amount) if freeze_tx else int(history.final_payout or 0)
        items.append(
            {
                "id": dispute.id,
                "job_history_id": history.id,
                "job_request_id": req.id,
                "post_id": post.id,
                "post_title": post.title,
                "hirer_id": hirer_u.id,
                "hirer_name": hirer_u.username,
                "worker_id": worker_u.id,
                "worker_name": worker_u.username,
                "disputed_by_id": dispute.disputed_by_id,
                "description_proof": dispute.description_proof,
                "status": dispute.status,
                "escrow_amount": escrow_amt,
                "created_at": _as_utc(dispute.created_at),
            }
        )
    return items


def admin_resolve_dispute(
    db: Session,
    *,
    dispute_id: int,
    payload: DisputeResolveRequest,
    background_tasks: BackgroundTasks | None = None,
) -> dict:
    peek = db.query(Dispute).filter(Dispute.id == dispute_id).first()
    if not peek:
        raise HTTPException(status_code=404, detail="Không tìm thấy khiếu nại")
    hist_peek = db.query(JobHistory).filter(JobHistory.id == peek.job_history_id).first()
    if not hist_peek:
        raise HTTPException(status_code=404, detail="Không tìm thấy ca làm việc")
    req_peek = job_request_repo.get_by_id(db, hist_peek.job_request_id)
    if not req_peek:
        raise HTTPException(status_code=404, detail="Không tìm thấy yêu cầu công việc")

    # Lock in global hierarchy order: Post -> JobRequest -> JobHistory -> Dispute -> Escrow -> Wallets
    post = db.query(Post).filter(Post.id == req_peek.post_id).with_for_update().first()
    req = job_request_repo.get_by_id(db, req_peek.id, for_update=True)
    history = job_request_repo.get_history_by_request_id(db, req.id, for_update=True)
    dispute = (
        db.query(Dispute).filter(Dispute.id == dispute_id).with_for_update().first()
    )
    if not dispute or not history or not req:
        raise HTTPException(status_code=404, detail="Không tìm thấy dữ liệu tranh chấp")

    if dispute.status not in ("open", "review"):
        raise HTTPException(status_code=400, detail="Khiếu nại này đã được xử lý trước đó")
    if history.released_at is not None:
        raise HTTPException(status_code=400, detail="Ca làm việc này đã được giải ngân trước đó")

    freeze_tx = wallet_repo.get_active_escrow_freeze(db, req.id, for_update=True)
    if freeze_tx is None:
        raise HTTPException(
            status_code=400,
            detail="Ca làm việc chưa có khoản bảo lãnh đang tạm giữ để phân xử",
        )

    total_escrow = int(freeze_tx.amount)
    if payload.resolution == "resolved_worker":
        worker_share = total_escrow
        hirer_refund = 0
    elif payload.resolution == "resolved_hirer":
        worker_share = 0
        hirer_refund = total_escrow
    else:
        if payload.worker_payout_amount is None or not (
            1 <= payload.worker_payout_amount < total_escrow
        ):
            raise HTTPException(
                status_code=400,
                detail=f"Khi chia tiền, phần trả người làm phải từ 1đ đến {total_escrow - 1:,}đ".replace(
                    ",", "."
                ),
            )
        worker_share = int(payload.worker_payout_amount)
        hirer_refund = total_escrow - worker_share

    wallets = wallet_repo.lock_wallets_ordered(db, [req.hirer_id, req.worker_id])
    hirer_wallet = wallets[req.hirer_id]
    worker_wallet = wallets[req.worker_id]

    if int(hirer_wallet.frozen_balance) < total_escrow:
        raise HTTPException(
            status_code=400,
            detail="Số tiền đóng băng của người thuê không đủ để thực hiện phân chia",
        )

    now = utc_now()
    hirer_wallet.frozen_balance = int(hirer_wallet.frozen_balance) - total_escrow
    hirer_wallet.updated_at = now
    freeze_tx.status = "completed" if worker_share > 0 else "reversed"

    if worker_share > 0:
        worker_wallet.balance = int(worker_wallet.balance) + worker_share
        worker_wallet.updated_at = now
        db.add(
            WalletTransaction(
                wallet_id=hirer_wallet.id,
                job_request_id=req.id,
                job_history_id=history.id,
                amount=worker_share,
                tx_type="escrow_release",
                provider_ref=f"ESC-REL-{history.id}-{uuid.uuid4().hex[:6].upper()}",
                status="completed",
            )
        )
        db.add(
            WalletTransaction(
                wallet_id=worker_wallet.id,
                job_request_id=req.id,
                job_history_id=history.id,
                amount=worker_share,
                tx_type="payout",
                provider_ref=f"payout_hist_{history.id}",
                status="completed",
            )
        )

    if hirer_refund > 0:
        hirer_wallet.balance = int(hirer_wallet.balance) + hirer_refund
        db.add(
            WalletTransaction(
                wallet_id=hirer_wallet.id,
                job_request_id=req.id,
                job_history_id=history.id,
                amount=hirer_refund,
                tx_type="escrow_refund",
                provider_ref=f"ESC-REF-{history.id}-{uuid.uuid4().hex[:6].upper()}",
                status="completed",
            )
        )

    dispute.status = payload.resolution
    dispute.worker_payout_amount = worker_share
    dispute.decision_note = payload.decision_note
    dispute.resolved_at = now

    history.status = "completed"
    history.final_payout = worker_share
    history.released_at = now
    db.commit()

    post_title = post.title if post else f"Ca #{req.id}"
    worker_str = notification_services.format_vnd(worker_share)
    hirer_str = notification_services.format_vnd(hirer_refund)
    note_suffix = f" Ghi chú: {dispute.decision_note}" if dispute.decision_note else ""

    notification_services.safe_notify(
        db,
        background_tasks,
        user_id=req.worker_id,
        event_type="dispute_resolved",
        title="Admin đã phân xử khiếu nại",
        body=f"Khiếu nại #{dispute.id} ({post_title}): Bạn nhận {worker_str}.{note_suffix}",
        link_url="/wallet",
        related_id=dispute.id,
    )
    notification_services.safe_notify(
        db,
        background_tasks,
        user_id=req.hirer_id,
        event_type="dispute_resolved",
        title="Admin đã phân xử khiếu nại",
        body=(
            f"Khiếu nại #{dispute.id} ({post_title}): Người làm nhận {worker_str}, "
            f"hoàn lại bạn {hirer_str}.{note_suffix}"
        ),
        link_url="/wallet",
        related_id=dispute.id,
    )

    return {
        "dispute_id": dispute.id,
        "status": dispute.status,
        "worker_payout_amount": worker_share,
        "hirer_refund_amount": hirer_refund,
        "decision_note": dispute.decision_note,
    }


def admin_list_pending_releases(db: Session) -> list[dict]:
    rows = wallet_repo.list_pending_releases(db)
    return [
        {
            "job_request_id": req.id,
            "job_history_id": history.id,
            "post_id": post.id,
            "post_title": post.title,
            "hirer_id": hirer_u.id,
            "hirer_name": hirer_u.username,
            "worker_id": worker_u.id,
            "worker_name": worker_u.username,
            "final_payout": int(history.final_payout or 0),
            "checkin_at": _as_utc(history.checkin_at) if history.checkin_at else None,
            "checkout_at": _as_utc(history.checkout_at) if history.checkout_at else None,
            "auto_release_at": (
                _as_utc(history.auto_release_at) if history.auto_release_at else None
            ),
        }
        for history, req, post, hirer_u, worker_u in rows
    ]
