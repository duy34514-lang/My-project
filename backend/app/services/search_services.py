from collections import OrderedDict
import threading
import time
from sqlalchemy.orm import Session

from app.models.user import User
from app.repositories import search_repo
from app.services.search_query import analyze_query

_CACHE_TTL_SEC = 15.0
_CACHE_MAX_SIZE = 256
_cache_lock = threading.Lock()
_search_cache: OrderedDict[tuple[int, str, int], tuple[float, dict]] = OrderedDict()


def invalidate_search_cache() -> None:
    with _cache_lock:
        _search_cache.clear()


def _empty_group() -> dict:
    return {"items": [], "total": 0, "has_more": False}


def quick_search(
    db: Session, *, current_user: User, q: str, limit: int = 4
) -> dict:
    t0 = time.perf_counter()
    parsed = analyze_query(q)
    if not parsed.normalized:
        elapsed_ms = round((time.perf_counter() - t0) * 1000.0, 2)
        return {
            "query": q.strip(),
            "normalized_query": "",
            "expanded_labels": [],
            "elapsed_ms": elapsed_ms,
            "total_count": 0,
            "posts": _empty_group(),
            "saved": _empty_group(),
            "jobs": _empty_group(),
            "wallet": _empty_group(),
            "chats": _empty_group(),
        }

    cache_key = (int(current_user.id), parsed.normalized, int(limit))
    now_mono = time.monotonic()

    with _cache_lock:
        cached = _search_cache.get(cache_key)
        if cached is not None:
            expires_at, payload = cached
            if expires_at > now_mono:
                _search_cache.move_to_end(cache_key)
                elapsed_ms = round((time.perf_counter() - t0) * 1000.0, 2)
                return {**payload, "query": parsed.raw, "elapsed_ms": elapsed_ms}
            _search_cache.pop(cache_key, None)

    posts = search_repo.search_posts(db, parsed=parsed, limit=limit)
    saved = search_repo.search_saved_posts(
        db, user_id=current_user.id, parsed=parsed, limit=limit
    )
    jobs = search_repo.search_active_jobs(
        db, user_id=current_user.id, parsed=parsed, limit=limit
    )
    wallet = search_repo.search_wallet_transactions(
        db, user_id=current_user.id, parsed=parsed, limit=limit
    )
    chats = search_repo.search_chat_boxes(
        db, user_id=current_user.id, parsed=parsed, limit=limit
    )

    total_count = (
        posts["total"]
        + saved["total"]
        + jobs["total"]
        + wallet["total"]
        + chats["total"]
    )
    elapsed_ms = round((time.perf_counter() - t0) * 1000.0, 2)

    result = {
        "query": parsed.raw,
        "normalized_query": parsed.normalized,
        "expanded_labels": parsed.expanded_labels,
        "elapsed_ms": elapsed_ms,
        "total_count": total_count,
        "posts": posts,
        "saved": saved,
        "jobs": jobs,
        "wallet": wallet,
        "chats": chats,
    }

    with _cache_lock:
        _search_cache[cache_key] = (now_mono + _CACHE_TTL_SEC, result)
        _search_cache.move_to_end(cache_key)
        while len(_search_cache) > _CACHE_MAX_SIZE:
            _search_cache.popitem(last=False)

    return result
