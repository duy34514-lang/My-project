from datetime import datetime
from typing import Literal
from pydantic import BaseModel, Field


class AdminOverviewOut(BaseModel):
    total_users: int
    active_users: int
    locked_users: int
    total_escrow_frozen: int
    total_wallet_balance: int
    pending_withdrawals_count: int
    pending_withdrawals_amount: int
    open_disputes_count: int
    pending_releases_count: int
    open_posts_count: int
    total_posts_count: int
    action_badge_total: int


class AdminUserItemOut(BaseModel):
    id: int
    username: str
    email: str
    phone_number: str | None = None
    role: str
    auth_provider: str
    trust_score: int
    is_active: bool
    wallet_balance: int
    wallet_frozen_balance: int
    created_at: datetime


class AdminUserStatusUpdate(BaseModel):
    is_active: bool


class AdminPostItemOut(BaseModel):
    id: int
    user_id: int
    owner_name: str
    owner_email: str
    post_type: str
    status: str
    title: str
    wage_amount: int | None = None
    wage_unit: str | None = None
    is_urgent: bool
    is_guaranteed: bool
    work_address: str | None = None
    start_time: datetime | None = None
    end_time: datetime | None = None
    created_at: datetime


class AdminPostStatusUpdate(BaseModel):
    status: Literal["open", "closed"]
    reason: str | None = Field(default=None, max_length=255)
