from datetime import datetime, timezone
from sqlalchemy import and_, func, or_, text
from sqlalchemy.orm import Session, aliased

from app.models.chat import ChatBox, ChatMessage
from app.models.job import JobHistory, JobRequest
from app.models.post import Post, SavedPost
from app.models.user import User, UserDetail
from app.models.wallet import Wallet, WalletTransaction
from app.services import wallet_services
from app.services.search_query import ParsedSearchQuery, normalize_vi, score_text_match


def _as_utc(dt: datetime) -> datetime:
    if dt.tzinfo is None:
        return dt.replace(tzinfo=timezone.utc)
    return dt.astimezone(timezone.utc)


_HAS_POST_FULLTEXT_INDEX: bool | None = None


def _has_post_fulltext_index(db: Session) -> bool:
    global _HAS_POST_FULLTEXT_INDEX
    if _HAS_POST_FULLTEXT_INDEX is None:
        try:
            version = str(db.execute(
                text("SELECT VERSION()")).scalar() or "").lower()
            if "tidb" in version:
                _HAS_POST_FULLTEXT_INDEX = False
            else:
                cnt = db.execute(
                    text(
                        "SELECT COUNT(*) FROM information_schema.STATISTICS "
                        "WHERE TABLE_SCHEMA = DATABASE() "
                        "AND TABLE_NAME = 'posts' "
                        "AND INDEX_NAME = 'ft_posts_search_text'"
                    )
                ).scalar()
                _HAS_POST_FULLTEXT_INDEX = bool(cnt and int(cnt) > 0)
        except Exception:
            _HAS_POST_FULLTEXT_INDEX = False
    return _HAS_POST_FULLTEXT_INDEX


def _build_post_match_filter(db: Session, parsed: ParsedSearchQuery):
    conditions = []
    if (
        parsed.ft_boolean_query
        and len(parsed.normalized) >= 2
        and _has_post_fulltext_index(db)
    ):
        conditions.append(
            text("MATCH(posts.search_text) AGAINST (:ft_q IN BOOLEAN MODE)").bindparams(
                ft_q=parsed.ft_boolean_query
            )
        )
    elif parsed.normalized:
        like_terms: list[str] = []
        seen_terms: set[str] = set()
        candidates = [
            parsed.normalized,
            *[t for t in parsed.tokens if len(t) >= 2],
            *parsed.expanded_terms,
        ]
        for term in candidates:
            clean = term.strip()
            if clean and clean not in seen_terms:
                seen_terms.add(clean)
                like_terms.append(clean)
                if len(like_terms) >= 12:
                    break

        if len(like_terms) > 1:
            conditions.append(
                or_(*[Post.search_text.like(f"%{term}%") for term in like_terms])
            )
        elif like_terms:
            conditions.append(Post.search_text.like(f"%{like_terms[0]}%"))

    if parsed.amount_targets:
        conditions.append(Post.wage_amount.in_(parsed.amount_targets))

    if not conditions:
        return None
    return or_(*conditions) if len(conditions) > 1 else conditions[0]


def _serialize_post_item(
    post: Post,
    author_name: str,
    score: float,
    link_url: str,
) -> dict:
    return {
        "id": post.id,
        "title": post.title,
        "post_type": post.post_type,
        "author_name": author_name,
        "work_address": post.work_address,
        "wage_amount": int(post.wage_amount) if post.wage_amount is not None else None,
        "wage_unit": post.wage_unit,
        "is_urgent": bool(post.is_urgent),
        "is_guaranteed": bool(post.is_guaranteed),
        "created_at": _as_utc(post.created_at),
        "score": score,
        "link_url": link_url,
    }


def search_posts(
    db: Session, *, parsed: ParsedSearchQuery, limit: int = 4
) -> dict:
    match_cond = _build_post_match_filter(db, parsed)
    if match_cond is None:
        return {"items": [], "total": 0, "has_more": False}

    candidate_limit = max(limit * 6, 30)
    rows = (
        db.query(Post, User.username)
        .join(User, Post.user_id == User.id)
        .filter(
            Post.is_deleted.is_(False),
            Post.status == "open",
            User.is_deleted.is_(False),
            match_cond,
        )
        .order_by(Post.created_at.desc(), Post.id.desc())
        .limit(candidate_limit)
        .all()
    )

    scored: list[tuple[float, datetime, dict]] = []
    for post, author_name in rows:
        hay = post.search_text or normalize_vi(
            f"{post.title} {post.content or ''} {post.work_address or ''} {author_name or ''}"
        )
        extra = 0.0
        if parsed.amount_targets and post.wage_amount in parsed.amount_targets:
            extra += 8.0
        if parsed.normalized in normalize_vi(post.title):
            extra += 4.0
        sc = score_text_match(hay, parsed, extra_boost=extra)
        if sc <= 0:
            continue
        item = _serialize_post_item(post, author_name, sc, "/")
        scored.append((sc, item["created_at"], item))

    scored.sort(key=lambda x: (x[0], x[1]), reverse=True)
    total = len(scored)
    items = [entry[2] for entry in scored[:limit]]
    return {"items": items, "total": total, "has_more": total > limit}


def search_saved_posts(
    db: Session, *, user_id: int, parsed: ParsedSearchQuery, limit: int = 4
) -> dict:
    match_cond = _build_post_match_filter(db, parsed)
    if match_cond is None:
        return {"items": [], "total": 0, "has_more": False}

    candidate_limit = max(limit * 6, 30)
    rows = (
        db.query(Post, User.username, SavedPost.created_at)
        .join(SavedPost, SavedPost.post_id == Post.id)
        .join(User, Post.user_id == User.id)
        .filter(
            SavedPost.user_id == user_id,
            Post.is_deleted.is_(False),
            User.is_deleted.is_(False),
            match_cond,
        )
        .order_by(SavedPost.created_at.desc(), Post.id.desc())
        .limit(candidate_limit)
        .all()
    )

    scored: list[tuple[float, datetime, dict]] = []
    for post, author_name, saved_at in rows:
        hay = post.search_text or normalize_vi(
            f"{post.title} {post.content or ''} {post.work_address or ''} {author_name or ''}"
        )
        extra = 8.0 if (
            parsed.amount_targets and post.wage_amount in parsed.amount_targets) else 0.0
        sc = score_text_match(hay, parsed, extra_boost=extra)
        if sc <= 0:
            continue
        item = _serialize_post_item(post, author_name, sc, "/saved")
        scored.append((sc, _as_utc(saved_at), item))

    scored.sort(key=lambda x: (x[0], x[1]), reverse=True)
    total = len(scored)
    items = [entry[2] for entry in scored[:limit]]
    return {"items": items, "total": total, "has_more": total > limit}


def _describe_active_job(
    req: JobRequest, history: JobHistory | None, is_hirer: bool
) -> tuple[str, str]:
    if req.slot_type == "backup" and req.status == "standby":
        return "Suất dự phòng (standby)", "standby"
    if history is not None and history.checkin_at is not None:
        return "Đang làm việc (đã check-in)", "working"
    if is_hirer:
        return "Tin tôi đang tuyển", "hiring"
    if req.status == "moving":
        return "Đang di chuyển", "upcoming"
    return "Sắp tới (đã nhận ca)", "upcoming"


def search_active_jobs(
    db: Session, *, user_id: int, parsed: ParsedSearchQuery, limit: int = 4
) -> dict:
    """Option 3B: Search active/unfinished jobs only (/applied scopes)."""
    if not parsed.normalized:
        return {"items": [], "total": 0, "has_more": False}

    hirer_u = aliased(User)
    worker_u = aliased(User)

    rows = (
        db.query(JobRequest, Post, hirer_u.username,
                 worker_u.username, JobHistory)
        .join(Post, JobRequest.post_id == Post.id)
        .join(hirer_u, JobRequest.hirer_id == hirer_u.id)
        .join(worker_u, JobRequest.worker_id == worker_u.id)
        .outerjoin(JobHistory, JobHistory.job_request_id == JobRequest.id)
        .filter(
            Post.is_deleted.is_(False),
            or_(JobRequest.worker_id == user_id,
                JobRequest.hirer_id == user_id),
            JobRequest.status.in_(("accepted", "moving", "standby")),
            or_(JobHistory.id.is_(None), JobHistory.status == "working"),
        )
        .order_by(JobRequest.updated_at.desc(), JobRequest.id.desc())
        .limit(100)
        .all()
    )

    scored: list[tuple[float, datetime, dict]] = []
    for req, post, hirer_name, worker_name, history in rows:
        is_hirer = req.hirer_id == user_id
        partner_name = worker_name if is_hirer else hirer_name
        status_label, target_tab = _describe_active_job(req, history, is_hirer)

        payout_val = (
            int(history.final_payout)
            if history is not None and history.final_payout is not None
            else (
                int(req.agreed_wage)
                if req.agreed_wage is not None
                else (int(post.wage_amount) if post.wage_amount is not None else None)
            )
        )

        hay = " ".join(
            part
            for part in (
                post.search_text or normalize_vi(post.title),
                normalize_vi(partner_name),
                normalize_vi(status_label),
                normalize_vi(req.slot_type),
                normalize_vi(req.status),
                str(payout_val or ""),
            )
            if part
        )

        extra = 0.0
        if "standby" in parsed.job_statuses and req.slot_type == "backup" and req.status == "standby":
            extra += 7.0
        if "working" in parsed.job_statuses and history is not None and history.checkin_at is not None:
            extra += 7.0
        if "moving" in parsed.job_statuses and req.status == "moving":
            extra += 6.0
        if "accepted" in parsed.job_statuses and req.status == "accepted":
            extra += 5.0
        if parsed.amount_targets and payout_val in parsed.amount_targets:
            extra += 8.0

        sc = score_text_match(hay, parsed, extra_boost=extra)
        if sc <= 0:
            continue

        item = {
            "id": req.id,
            "post_id": post.id,
            "post_title": post.title,
            "partner_name": partner_name,
            "role_in_job": "hirer" if is_hirer else "worker",
            "slot_type": req.slot_type,
            "status": req.status,
            "status_label": status_label,
            "target_tab": target_tab,
            "final_payout": payout_val,
            "score": sc,
            "link_url": f"/applied?tab={target_tab}",
        }
        scored.append((sc, _as_utc(req.updated_at), item))

    scored.sort(key=lambda x: (x[0], x[1]), reverse=True)
    total = len(scored)
    items = [entry[2] for entry in scored[:limit]]
    return {"items": items, "total": total, "has_more": total > limit}


def search_wallet_transactions(
    db: Session, *, user_id: int, parsed: ParsedSearchQuery, limit: int = 4
) -> dict:
    if not parsed.normalized:
        return {"items": [], "total": 0, "has_more": False}

    wallet = db.query(Wallet).filter(Wallet.user_id == user_id).first()
    if wallet is None:
        return {"items": [], "total": 0, "has_more": False}

    rows = (
        db.query(WalletTransaction, Post.title, Post.search_text)
        .outerjoin(JobRequest, WalletTransaction.job_request_id == JobRequest.id)
        .outerjoin(Post, JobRequest.post_id == Post.id)
        .filter(WalletTransaction.wallet_id == wallet.id)
        .order_by(WalletTransaction.created_at.desc(), WalletTransaction.id.desc())
        .limit(120)
        .all()
    )

    scored: list[tuple[float, datetime, dict]] = []
    for tx, post_title, post_search_text in rows:
        meta = wallet_services._format_tx_row(
            tx, post_title, wallet.bank_name, wallet.bank_account_number
        )
        hay = " ".join(
            part
            for part in (
                normalize_vi(meta["title"]),
                normalize_vi(meta["type_label"]),
                normalize_vi(tx.provider_ref),
                normalize_vi(wallet.bank_name),
                post_search_text or normalize_vi(post_title),
                str(int(tx.amount)),
            )
            if part
        )

        extra = 0.0
        if parsed.tx_types and tx.tx_type in parsed.tx_types:
            extra += 8.0
        if parsed.tx_statuses and tx.status in parsed.tx_statuses:
            extra += 5.0
        if parsed.amount_targets and int(tx.amount) in parsed.amount_targets:
            extra += 10.0

        sc = score_text_match(hay, parsed, extra_boost=extra)
        if sc <= 0:
            continue

        item = {
            "id": tx.id,
            "tx_type": tx.tx_type,
            "title": meta["title"],
            "type_label": meta["type_label"],
            "direction": meta["direction"],
            "amount": int(tx.amount),
            "status": tx.status,
            "provider_ref": tx.provider_ref,
            "created_at": _as_utc(tx.created_at),
            "score": sc,
            "link_url": (
                f"/wallet?q={tx.provider_ref}"
                if tx.provider_ref
                else f"/wallet?q={parsed.raw}"
            ),
        }
        scored.append((sc, item["created_at"], item))

    scored.sort(key=lambda x: (x[0], x[1]), reverse=True)
    total = len(scored)
    items = [entry[2] for entry in scored[:limit]]
    return {"items": items, "total": total, "has_more": total > limit}


def search_chat_boxes(
    db: Session, *, user_id: int, parsed: ParsedSearchQuery, limit: int = 4
) -> dict:
    """Option 3B: Search peer username, active post title, and last_message in ChatBox."""
    if not parsed.normalized:
        return {"items": [], "total": 0, "has_more": False}

    u1 = aliased(User)
    u2 = aliased(User)
    d1 = aliased(UserDetail)
    d2 = aliased(UserDetail)

    rows = (
        db.query(
            ChatBox,
            u1.id,
            u1.username,
            d1.avatar_url,
            u2.id,
            u2.username,
            d2.avatar_url,
            Post.title,
            Post.search_text,
        )
        .join(u1, ChatBox.user1_id == u1.id)
        .outerjoin(d1, d1.user_id == u1.id)
        .join(u2, ChatBox.user2_id == u2.id)
        .outerjoin(d2, d2.user_id == u2.id)
        .outerjoin(Post, ChatBox.active_post_id == Post.id)
        .filter(
            or_(ChatBox.user1_id == user_id, ChatBox.user2_id == user_id),
            u1.is_deleted.is_(False),
            u2.is_deleted.is_(False),
        )
        .order_by(ChatBox.updated_at.desc(), ChatBox.id.desc())
        .limit(100)
        .all()
    )

    candidate_boxes: list[tuple[float, datetime,
                                ChatBox, int, str, str | None, str | None]] = []
    for (
        box,
        u1_id,
        u1_name,
        u1_avatar,
        u2_id,
        u2_name,
        u2_avatar,
        post_title,
        post_search_text,
    ) in rows:
        is_u1 = u1_id == user_id
        peer_id = u2_id if is_u1 else u1_id
        peer_name = u2_name if is_u1 else u1_name
        peer_avatar = u2_avatar if is_u1 else u1_avatar

        hay = " ".join(
            part
            for part in (
                normalize_vi(peer_name),
                normalize_vi(box.last_message),
                post_search_text or normalize_vi(post_title),
            )
            if part
        )
        extra = 4.0 if parsed.normalized in normalize_vi(peer_name) else 0.0
        sc = score_text_match(hay, parsed, extra_boost=extra)
        if sc <= 0:
            continue
        candidate_boxes.append(
            (sc, _as_utc(box.updated_at), box, int(
                peer_id), peer_name, peer_avatar, post_title)
        )

    candidate_boxes.sort(key=lambda x: (x[0], x[1]), reverse=True)
    total = len(candidate_boxes)
    top_boxes = candidate_boxes[:limit]

    unread_map: dict[int, int] = {}
    if top_boxes:
        top_box_ids = [b[2].id for b in top_boxes]
        unread_rows = (
            db.query(ChatMessage.chat_box_id, func.count(ChatMessage.id))
            .filter(
                ChatMessage.chat_box_id.in_(top_box_ids),
                ChatMessage.is_deleted.is_(False),
                ChatMessage.is_read.is_(False),
                ChatMessage.sender_id != user_id,
            )
            .group_by(ChatMessage.chat_box_id)
            .all()
        )
        unread_map = {int(bid): int(cnt) for bid, cnt in unread_rows}

    items = [
        {
            "box_id": box.id,
            "peer_id": peer_id,
            "peer_name": peer_name,
            "peer_avatar_url": peer_avatar,
            "last_message": box.last_message,
            "active_post_title": post_title,
            "unread_count": unread_map.get(box.id, 0),
            "updated_at": updated_at,
            "score": sc,
            "link_url": f"/chat?boxId={box.id}",
        }
        for sc, updated_at, box, peer_id, peer_name, peer_avatar, post_title in top_boxes
    ]
    return {"items": items, "total": total, "has_more": total > limit}
