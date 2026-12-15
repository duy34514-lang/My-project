from datetime import datetime, timezone
from typing import Any, Literal
from pydantic import BaseModel, Field, field_serializer, field_validator


def _reject_bool(value: Any) -> Any:
    if isinstance(value, bool):
        raise ValueError("Giá trị không được là kiểu boolean")
    return value


def _serialize_dt(value: datetime | None) -> str | None:
    if value is None:
        return None
    aware = (
        value.replace(tzinfo=timezone.utc)
        if value.tzinfo is None
        else value.astimezone(timezone.utc)
    )
    return aware.isoformat().replace("+00:00", "Z")


class DepositCreateRequest(BaseModel):
    amount: int = Field(..., ge=10_000, le=50_000_000)

    @field_validator("amount", mode="before")
    @classmethod
    def check_amount_not_bool(cls, value: Any) -> Any:
        return _reject_bool(value)


class BankAccountUpdateRequest(BaseModel):
    bank_name: str = Field(..., min_length=2, max_length=80)
    bank_account_number: str = Field(..., min_length=6, max_length=30)
    bank_account_holder: str = Field(..., min_length=2, max_length=120)

    @field_validator("bank_name", "bank_account_holder")
    @classmethod
    def clean_text(cls, value: str) -> str:
        cleaned = " ".join(value.strip().split())
        if len(cleaned) < 2:
            raise ValueError("Thông tin không hợp lệ")
        return cleaned

    @field_validator("bank_account_number")
    @classmethod
    def clean_account_number(cls, value: str) -> str:
        cleaned = "".join(ch for ch in value.strip() if ch.isalnum())
        if len(cleaned) < 6 or len(cleaned) > 30:
            raise ValueError("Số tài khoản phải từ 6 đến 30 ký tự chữ/số")
        return cleaned


class WithdrawCreateRequest(BaseModel):
    amount: int = Field(..., ge=10_000, le=50_000_000)
    bank_name: str | None = Field(default=None, max_length=80)
    bank_account_number: str | None = Field(default=None, max_length=30)
    bank_account_holder: str | None = Field(default=None, max_length=120)

    @field_validator("amount", mode="before")
    @classmethod
    def check_amount_not_bool(cls, value: Any) -> Any:
        return _reject_bool(value)


class WithdrawRejectRequest(BaseModel):
    reason: str | None = Field(default=None, max_length=300)

    @field_validator("reason")
    @classmethod
    def clean_reason(cls, value: str | None) -> str | None:
        if value is None:
            return None
        cleaned = value.strip()
        return cleaned or None


class DisputeResolveRequest(BaseModel):
    resolution: Literal["resolved_worker", "resolved_hirer", "resolved_split"]
    worker_payout_amount: int | None = Field(default=None, ge=0)
    decision_note: str = Field(..., min_length=5, max_length=1000)

    @field_validator("worker_payout_amount", mode="before")
    @classmethod
    def check_payout_not_bool(cls, value: Any) -> Any:
        return _reject_bool(value)

    @field_validator("decision_note")
    @classmethod
    def clean_note(cls, value: str) -> str:
        cleaned = value.strip()
        if len(cleaned) < 5:
            raise ValueError("Ghi chú xử lý tối thiểu 5 ký tự")
        return cleaned


class FrozenItemOut(BaseModel):
    id: int
    tx_type: str
    amount: int
    job_request_id: int | None = None
    post_title: str | None = None
    provider_ref: str | None = None
    created_at: datetime

    @field_serializer("created_at")
    def ser_created(self, value: datetime) -> str:
        return _serialize_dt(value) or ""


class WalletSummaryOut(BaseModel):
    id: int
    user_id: int
    balance: int
    frozen_balance: int
    bank_name: str | None = None
    bank_account_number: str | None = None
    bank_account_masked: str | None = None
    bank_account_holder: str | None = None
    daily_withdraw_limit: int
    daily_withdraw_used: int
    payment_mode: Literal["mock", "payos"]
    total_transactions: int
    active_frozen_items: list[FrozenItemOut] = []
    updated_at: datetime

    @field_serializer("updated_at")
    def ser_updated(self, value: datetime) -> str:
        return _serialize_dt(value) or ""


class WalletTransactionOut(BaseModel):
    id: int
    wallet_id: int
    job_request_id: int | None = None
    job_history_id: int | None = None
    post_title: str | None = None
    amount: int
    tx_type: str
    direction: Literal["in", "out", "freeze"]
    title: str
    type_label: str
    provider_ref: str | None = None
    status: str
    created_at: datetime

    @field_serializer("created_at")
    def ser_created(self, value: datetime) -> str:
        return _serialize_dt(value) or ""


class DepositIntentOut(BaseModel):
    transaction: WalletTransactionOut
    payment_mode: Literal["mock", "payos"]
    provider_ref: str
    amount: int
    bank_name: str
    account_number: str
    account_holder: str
    transfer_content: str
    qr_url: str | None = None
    checkout_url: str | None = None
    can_mock_confirm: bool = False


class AdminWithdrawalItemOut(BaseModel):
    id: int
    wallet_id: int
    user_id: int
    username: str
    email: str
    amount: int
    provider_ref: str | None = None
    bank_name: str | None = None
    bank_account_number: str | None = None
    bank_account_holder: str | None = None
    status: str
    created_at: datetime

    @field_serializer("created_at")
    def ser_created(self, value: datetime) -> str:
        return _serialize_dt(value) or ""


class AdminDisputeItemOut(BaseModel):
    id: int
    job_history_id: int
    job_request_id: int
    post_id: int
    post_title: str
    hirer_id: int
    hirer_name: str
    worker_id: int
    worker_name: str
    disputed_by_id: int
    description_proof: str
    status: str
    escrow_amount: int
    created_at: datetime

    @field_serializer("created_at")
    def ser_created(self, value: datetime) -> str:
        return _serialize_dt(value) or ""


class AdminPendingReleaseItemOut(BaseModel):
    job_request_id: int
    job_history_id: int
    post_id: int
    post_title: str
    hirer_id: int
    hirer_name: str
    worker_id: int
    worker_name: int | str
    final_payout: int
    checkin_at: datetime | None = None
    checkout_at: datetime | None = None
    auto_release_at: datetime | None = None

    @field_serializer("checkin_at", "checkout_at", "auto_release_at")
    def ser_times(self, value: datetime | None) -> str | None:
        return _serialize_dt(value)
