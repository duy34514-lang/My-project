from datetime import datetime
from typing import Literal
from pydantic import BaseModel


class SearchPostItem(BaseModel):
    id: int
    title: str
    post_type: str
    author_name: str
    work_address: str | None = None
    wage_amount: int | None = None
    wage_unit: str | None = None
    is_urgent: bool
    is_guaranteed: bool
    created_at: datetime
    score: float
    link_url: str


class SearchJobItem(BaseModel):
    id: int
    post_id: int
    post_title: str
    partner_name: str
    role_in_job: Literal["worker", "hirer"]
    slot_type: str
    status: str
    status_label: str
    target_tab: str
    final_payout: int | None = None
    score: float
    link_url: str


class SearchWalletItem(BaseModel):
    id: int
    tx_type: str
    title: str
    type_label: str
    direction: Literal["in", "out", "freeze"]
    amount: int
    status: str
    provider_ref: str | None = None
    created_at: datetime
    score: float
    link_url: str


class SearchChatItem(BaseModel):
    box_id: int
    peer_id: int
    peer_name: str
    peer_avatar_url: str | None = None
    last_message: str | None = None
    active_post_title: str | None = None
    unread_count: int = 0
    updated_at: datetime
    score: float
    link_url: str


class SearchPostGroup(BaseModel):
    items: list[SearchPostItem]
    total: int
    has_more: bool


class SearchJobGroup(BaseModel):
    items: list[SearchJobItem]
    total: int
    has_more: bool


class SearchWalletGroup(BaseModel):
    items: list[SearchWalletItem]
    total: int
    has_more: bool


class SearchChatGroup(BaseModel):
    items: list[SearchChatItem]
    total: int
    has_more: bool


class QuickSearchResponse(BaseModel):
    query: str
    normalized_query: str
    expanded_labels: list[str]
    elapsed_ms: float
    total_count: int
    posts: SearchPostGroup
    saved: SearchPostGroup
    jobs: SearchJobGroup
    wallet: SearchWalletGroup
    chats: SearchChatGroup
