from typing import Literal
from fastapi import APIRouter, BackgroundTasks, Depends, Path, Query
from sqlalchemy.orm import Session

from app.core.deps import get_current_user, require_role
from app.database.session import get_db
from app.models.user import User
from app.schemas.wallet import (
    AdminDisputeItemOut,
    AdminPendingReleaseItemOut,
    AdminWithdrawalItemOut,
    BankAccountUpdateRequest,
    DepositCreateRequest,
    DepositIntentOut,
    DisputeResolveRequest,
    WalletSummaryOut,
    WalletTransactionOut,
    WithdrawCreateRequest,
    WithdrawRejectRequest,
)
from app.services import job_request_services, wallet_services

router = APIRouter(tags=["Wallet & Admin"])


@router.get("/api/wallet/me", response_model=WalletSummaryOut)
def get_my_wallet(
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    return wallet_services.get_wallet_overview(db, current_user)


@router.put("/api/wallet/bank-account", response_model=WalletSummaryOut)
def update_bank_account(
    payload: BankAccountUpdateRequest,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    return wallet_services.update_bank_account(db, current_user, payload)


@router.get("/api/wallet/transactions", response_model=list[WalletTransactionOut])
def list_wallet_transactions(
    category: Literal["all", "deposit", "withdraw", "payout", "escrow"] = Query(
        default="all"
    ),
    status: Literal["all", "pending", "completed", "failed", "reversed"] = Query(
        default="all"
    ),
    month: str = Query(default="", max_length=7),
    q: str = Query(default="", max_length=100),
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    return wallet_services.list_my_transactions(
        db,
        current_user,
        category=category,
        status_filter=status,
        month=month,
        q=q,
    )


@router.post("/api/wallet/deposits", response_model=DepositIntentOut)
def create_deposit(
    payload: DepositCreateRequest,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    return wallet_services.create_deposit(db, current_user, payload)


@router.post("/api/wallet/deposits/{tx_id}/mock-confirm", response_model=WalletSummaryOut)
def confirm_mock_deposit(
    tx_id: int = Path(..., gt=0),
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    return wallet_services.mock_confirm_deposit(db, current_user, tx_id)


@router.post("/api/wallet/withdraw", response_model=WalletSummaryOut)
def request_withdrawal(
    payload: WithdrawCreateRequest,
    background_tasks: BackgroundTasks,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    return wallet_services.request_withdrawal(
        db, current_user, payload, background_tasks=background_tasks
    )


# ==================== ADMIN CONSOLE ENDPOINTS ====================


@router.get("/api/admin/wallet/withdrawals", response_model=list[AdminWithdrawalItemOut])
def admin_list_withdrawals(
    db: Session = Depends(get_db),
    _: User = Depends(require_role(["admin"])),
):
    return wallet_services.admin_list_withdrawals(db)


@router.post("/api/admin/wallet/withdrawals/{tx_id}/approve")
def admin_approve_withdrawal(
    background_tasks: BackgroundTasks,
    tx_id: int = Path(..., gt=0),
    db: Session = Depends(get_db),
    _: User = Depends(require_role(["admin"])),
):
    return wallet_services.admin_approve_withdrawal(
        db, tx_id, background_tasks=background_tasks
    )


@router.post("/api/admin/wallet/withdrawals/{tx_id}/reject")
def admin_reject_withdrawal(
    background_tasks: BackgroundTasks,
    payload: WithdrawRejectRequest | None = None,
    tx_id: int = Path(..., gt=0),
    db: Session = Depends(get_db),
    _: User = Depends(require_role(["admin"])),
):
    return wallet_services.admin_reject_withdrawal(
        db,
        tx_id,
        payload.reason if payload else None,
        background_tasks=background_tasks,
    )


@router.get("/api/admin/wallet/disputes", response_model=list[AdminDisputeItemOut])
def admin_list_disputes(
    db: Session = Depends(get_db),
    _: User = Depends(require_role(["admin"])),
):
    return wallet_services.admin_list_disputes(db)


@router.post("/api/admin/wallet/disputes/{dispute_id}/resolve")
def admin_resolve_dispute(
    payload: DisputeResolveRequest,
    background_tasks: BackgroundTasks,
    dispute_id: int = Path(..., gt=0),
    db: Session = Depends(get_db),
    _: User = Depends(require_role(["admin"])),
):
    return wallet_services.admin_resolve_dispute(
        db,
        dispute_id=dispute_id,
        payload=payload,
        background_tasks=background_tasks,
    )


@router.get(
    "/api/admin/wallet/pending-releases",
    response_model=list[AdminPendingReleaseItemOut],
)
def admin_list_pending_releases(
    db: Session = Depends(get_db),
    _: User = Depends(require_role(["admin"])),
):
    return wallet_services.admin_list_pending_releases(db)


@router.post("/api/admin/wallet/shifts/{request_id}/release")
def admin_release_shift_payout(
    background_tasks: BackgroundTasks,
    request_id: int = Path(..., gt=0),
    db: Session = Depends(get_db),
    admin_user: User = Depends(require_role(["admin"])),
):
    return job_request_services.release_payout(
        db,
        request_id=request_id,
        current_user=admin_user,
        background_tasks=background_tasks,
    )
