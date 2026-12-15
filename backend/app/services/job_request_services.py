from datetime import datetime, timedelta, timezone
import math
from fastapi import BackgroundTasks, HTTPException, status
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session

from app.database.session import utc_now
from app.models.job import Dispute, JobHistory, JobRequest, Review
from app.models.post import Post
from app.models.user import User, UserDetail
from app.repositories import job_request_repo, post_repo, user_repo
from app.schemas.job_request import (
    DisputeCreateRequest,
    JobRequestCreate,
    JobRequestRespond,
    PromoteBackupRequest,
    ReviewCreateRequest,
    ShiftProofRequest,
)
from app.services import notification_services, wallet_services

VALID_CHECKIN_RADIUS_M = 200
AUTO_RELEASE_HOURS = 24


def _as_utc(dt: datetime) -> datetime:
    if dt.tzinfo is None:
        return dt.replace(tzinfo=timezone.utc)
    return dt.astimezone(timezone.utc)


def _ensure_post_not_expired(post: Post) -> None:
    if post.end_time is not None and _as_utc(post.end_time) <= _as_utc(utc_now()):
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Bài đăng đã quá thời gian kết thúc",
        )


def haversine_meters(lat1: float, lng1: float, lat2: float, lng2: float) -> int:
    radius_m = 6_371_000.0
    phi1 = math.radians(lat1)
    phi2 = math.radians(lat2)
    d_phi = math.radians(lat2 - lat1)
    d_lambda = math.radians(lng2 - lng1)
    a = (
        math.sin(d_phi / 2.0) ** 2
        + math.cos(phi1) * math.cos(phi2) * (math.sin(d_lambda / 2.0) ** 2)
    )
    c = 2.0 * math.atan2(math.sqrt(a), math.sqrt(max(0.0, 1.0 - a)))
    return int(round(radius_m * c))


def _evaluate_gps_distance(
    post: Post, lat: float | None, lng: float | None
) -> tuple[int | None, str | None]:
    if lat is None or lng is None:
        return None, None
    if post.lat is None or post.lng is None:
        return None, "no_post_coords"
    dist_m = haversine_meters(float(post.lat), float(post.lng), float(lat), float(lng))
    gps_status = "valid" if dist_m <= VALID_CHECKIN_RADIUS_M else "out_of_range"
    return dist_m, gps_status


def _compute_shift_hours(post: Post) -> float | None:
    if post.start_time is None or post.end_time is None:
        return None
    diff_sec = (_as_utc(post.end_time) - _as_utc(post.start_time)).total_seconds()
    if diff_sec <= 0:
        return None
    return diff_sec / 3600.0


def _compute_final_payout(
    post: Post,
    agreed_wage: int | None,
    *,
    backup_bonus: int = 0,
) -> int | None:
    base = agreed_wage if agreed_wage is not None else post.wage_amount
    bonus = (
        int(post.urgent_bonus)
        if (post.post_type == "hiring" and post.is_urgent and post.urgent_bonus)
        else 0
    )
    extra_backup = max(0, int(backup_bonus or 0))

    if base is None and bonus == 0 and extra_backup == 0:
        return None

    base_total = 0
    if base is not None:
        if post.wage_unit == "hour":
            hours = _compute_shift_hours(post)
            base_total = int(round(int(base) * hours)) if hours is not None else int(base)
        else:
            base_total = int(base)

    return base_total + bonus + extra_backup


def _serialize_partner(
    partner: User,
    avatar_url: str | None,
    *,
    reveal_phone: bool,
    rating_stats: dict[int, tuple[float | None, int]],
) -> dict:
    avg_rating, review_count = rating_stats.get(partner.id, (None, 0))
    return {
        "id": partner.id,
        "username": partner.username,
        "role": partner.role,
        "trust_score": partner.trust_score,
        "avatar_url": avatar_url,
        "phone_number": partner.phone_number if reveal_phone else None,
        "avg_rating": avg_rating,
        "review_count": review_count,
    }


def _serialize_detail_tuple(
    row: tuple,
    *,
    rating_stats: dict[int, tuple[float | None, int]],
    viewer_detail: UserDetail | None,
    my_reviews: dict[int, Review] | None = None,
    slot_counts: dict[int, tuple[int, int]] | None = None,
) -> dict:
    req, post, hirer_u, hirer_av, worker_u, worker_av, history, dispute = row
    reveal_phone = req.status in ("accepted", "moving")
    main_taken, backup_taken = (slot_counts or {}).get(post.id, (0, 0))
    raw_hours = _compute_shift_hours(post)
    shift_hours = round(raw_hours, 2) if raw_hours is not None else None

    distance_km: float | None = None
    if (
        viewer_detail is not None
        and viewer_detail.last_lat is not None
        and viewer_detail.last_lng is not None
        and post.lat is not None
        and post.lng is not None
    ):
        dist_m = haversine_meters(
            float(viewer_detail.last_lat),
            float(viewer_detail.last_lng),
            float(post.lat),
            float(post.lng),
        )
        distance_km = round(dist_m / 1000.0, 1)

    history_dict: dict | None = None
    if history is not None:
        in_lat = float(history.checkin_lat) if history.checkin_lat is not None else None
        in_lng = float(history.checkin_lng) if history.checkin_lng is not None else None
        out_lat = float(history.checkout_lat) if history.checkout_lat is not None else None
        out_lng = float(history.checkout_lng) if history.checkout_lng is not None else None
        in_dist, in_gps_status = _evaluate_gps_distance(post, in_lat, in_lng)
        out_dist, out_gps_status = _evaluate_gps_distance(post, out_lat, out_lng)
        history_dict = {
            "id": history.id,
            "status": history.status,
            "checkin_at": history.checkin_at,
            "checkout_at": history.checkout_at,
            "checkin_confirmed_at": history.checkin_confirmed_at,
            "checkout_confirmed_at": history.checkout_confirmed_at,
            "checkin_img_url": history.checkin_img_url,
            "checkout_img_url": history.checkout_img_url,
            "checkin_lat": in_lat,
            "checkin_lng": in_lng,
            "checkout_lat": out_lat,
            "checkout_lng": out_lng,
            "checkin_distance_m": in_dist,
            "checkin_gps_status": in_gps_status,
            "checkout_distance_m": out_dist,
            "checkout_gps_status": out_gps_status,
            "final_payout": history.final_payout,
            "auto_release_at": history.auto_release_at,
            "released_at": history.released_at,
            "dispute": (
                {
                    "id": dispute.id,
                    "disputed_by_id": dispute.disputed_by_id,
                    "description_proof": dispute.description_proof,
                    "status": dispute.status,
                    "created_at": dispute.created_at,
                }
                if dispute is not None
                else None
            ),
            "my_review": (
                {
                    "id": rev.id,
                    "rating": rev.rating,
                    "comment": rev.comment,
                    "created_at": rev.created_at,
                }
                if (rev := (my_reviews or {}).get(history.id)) is not None
                else None
            ),
        }

    return {
        "id": req.id,
        "post_id": req.post_id,
        "hirer_id": req.hirer_id,
        "worker_id": req.worker_id,
        "request_type": req.request_type,
        "slot_type": req.slot_type,
        "agreed_wage": req.agreed_wage,
        "message": req.message,
        "status": req.status,
        "created_at": req.created_at,
        "updated_at": req.updated_at,
        "distance_km": distance_km,
        "post": {
            "id": post.id,
            "user_id": post.user_id,
            "post_type": post.post_type,
            "status": post.status,
            "title": post.title,
            "work_address": post.work_address,
            "lat": float(post.lat) if post.lat is not None else None,
            "lng": float(post.lng) if post.lng is not None else None,
            "start_time": post.start_time,
            "end_time": post.end_time,
            "wage_amount": post.wage_amount,
            "wage_unit": post.wage_unit,
            "max_workers": post.max_workers,
            "accepted_workers_count": main_taken,
            "backup_slots": post.backup_slots,
            "standby_workers_count": backup_taken,
            "shift_hours": shift_hours,
            "is_urgent": post.is_urgent,
            "urgent_bonus": post.urgent_bonus,
            "is_guaranteed": post.is_guaranteed,
        },
        "hirer": _serialize_partner(
            hirer_u, hirer_av, reveal_phone=reveal_phone, rating_stats=rating_stats
        ),
        "worker": _serialize_partner(
            worker_u, worker_av, reveal_phone=reveal_phone, rating_stats=rating_stats
        ),
        "history": history_dict,
    }


def _load_single_detail(db: Session, request_id: int, viewer_id: int) -> dict:
    req = job_request_repo.get_by_id(db, request_id)
    if not req:
        raise HTTPException(status_code=404, detail="Không tìm thấy yêu cầu")
    post = db.query(Post).filter(Post.id == req.post_id).first()
    hirer_u = user_repo.get_by_id(db, req.hirer_id)
    worker_u = user_repo.get_by_id(db, req.worker_id)
    if not post or not hirer_u or not worker_u:
        raise HTTPException(status_code=404, detail="Không tìm thấy dữ liệu liên quan")
    hirer_d = user_repo.get_detail_by_user_id(db, hirer_u.id)
    worker_d = user_repo.get_detail_by_user_id(db, worker_u.id)
    history = job_request_repo.get_history_by_request_id(db, req.id)
    dispute = (
        job_request_repo.get_dispute_by_history_id(db, history.id)
        if history is not None
        else None
    )
    rating_stats = job_request_repo.get_user_rating_stats(
        db, list({hirer_u.id, worker_u.id})
    )
    viewer_detail = user_repo.get_detail_by_user_id(db, viewer_id)
    my_reviews = (
        job_request_repo.get_my_reviews_for_histories(
            db, reviewer_id=viewer_id, history_ids=[history.id]
        )
        if history is not None
        else {}
    )
    slot_counts = {post.id: job_request_repo.count_taken_slots(db, post.id)}
    row = (
        req,
        post,
        hirer_u,
        hirer_d.avatar_url if hirer_d else None,
        worker_u,
        worker_d.avatar_url if worker_d else None,
        history,
        dispute,
    )
    return _serialize_detail_tuple(
        row,
        rating_stats=rating_stats,
        viewer_detail=viewer_detail,
        my_reviews=my_reviews,
        slot_counts=slot_counts,
    )


def get_summary(db: Session, user_id: int) -> dict:
    return job_request_repo.get_summary_counts(db, user_id)


def get_work_history_summary(db: Session, user_id: int) -> dict:
    return job_request_repo.get_work_history_summary(db, user_id)


def list_my_open_hiring_posts(db: Session, user_id: int) -> list[dict]:
    posts = job_request_repo.list_my_open_hiring_posts(db, user_id)
    results = []
    for post in posts:
        main_taken, backup_taken = job_request_repo.count_taken_slots(db, post.id)
        results.append(
            {
                "id": post.id,
                "title": post.title,
                "wage_amount": post.wage_amount,
                "wage_unit": post.wage_unit,
                "max_workers": post.max_workers,
                "accepted_workers_count": main_taken,
                "backup_slots": post.backup_slots,
                "standby_workers_count": backup_taken,
                "work_address": post.work_address,
                "start_time": post.start_time,
                "end_time": post.end_time,
                "is_urgent": post.is_urgent,
                "is_guaranteed": post.is_guaranteed,
            }
        )
    return results


def list_requests(
    db: Session, *, user_id: int, scope: str, limit: int = 50, offset: int = 0
) -> list[dict]:
    rows = job_request_repo.list_requests_for_user(
        db, user_id=user_id, scope=scope, limit=limit, offset=offset
    )
    if not rows:
        return []
    user_ids = list({r[2].id for r in rows} | {r[4].id for r in rows})
    rating_stats = job_request_repo.get_user_rating_stats(db, user_ids)
    viewer_detail = user_repo.get_detail_by_user_id(db, user_id)
    history_ids = [r[6].id for r in rows if r[6] is not None]
    my_reviews = job_request_repo.get_my_reviews_for_histories(
        db, reviewer_id=user_id, history_ids=history_ids
    )
    post_ids = list({r[1].id for r in rows})
    slot_counts = job_request_repo.get_slot_counts_for_posts(db, post_ids)
    return [
        _serialize_detail_tuple(
            row,
            rating_stats=rating_stats,
            viewer_detail=viewer_detail,
            my_reviews=my_reviews,
            slot_counts=slot_counts,
        )
        for row in rows
    ]


def _validate_slot_capacity(
    db: Session, post: Post, slot_type: str
) -> None:
    main_taken, backup_taken = job_request_repo.count_taken_slots(db, post.id)
    if slot_type == "main":
        if main_taken >= post.max_workers:
            raise HTTPException(
                status_code=status.HTTP_400_BAD_REQUEST,
                detail="Bài đăng đã đủ số lượng người làm chính thức",
            )
    else:
        if post.post_type != "hiring" or post.backup_slots <= 0:
            raise HTTPException(
                status_code=status.HTTP_400_BAD_REQUEST,
                detail="Bài đăng này không hỗ trợ suất dự phòng",
            )
        if backup_taken >= post.backup_slots:
            raise HTTPException(
                status_code=status.HTTP_400_BAD_REQUEST,
                detail="Bài đăng đã đủ số suất dự phòng",
            )


def create_request(
    db: Session,
    *,
    current_user: User,
    payload: JobRequestCreate,
    background_tasks: BackgroundTasks | None = None,
) -> dict:
    # Always lock Post first to maintain strict lock ordering across endpoints
    post = post_repo.get_active_post(db, payload.post_id, for_update=True)
    if not post or post.status != "open":
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Bài đăng không tồn tại hoặc đã đóng",
        )
    _ensure_post_not_expired(post)

    if payload.request_type == "apply":
        if post.post_type != "hiring":
            raise HTTPException(
                status_code=status.HTTP_400_BAD_REQUEST,
                detail="Chỉ có thể ứng tuyển vào bài đăng tuyển dụng",
            )
        if post.user_id == current_user.id:
            raise HTTPException(
                status_code=status.HTTP_400_BAD_REQUEST,
                detail="Bạn không thể tự ứng tuyển bài đăng của chính mình",
            )
        hirer_id = post.user_id
        worker_id = current_user.id
    else:
        # request_type == "invite"
        hirer_id = current_user.id
        if post.post_type == "hiring":
            if post.user_id != current_user.id:
                raise HTTPException(
                    status_code=status.HTTP_403_FORBIDDEN,
                    detail="Bạn chỉ có thể mời bằng bài tuyển dụng của chính mình",
                )
            if not payload.worker_id:
                raise HTTPException(
                    status_code=status.HTTP_400_BAD_REQUEST,
                    detail="Thiếu thông tin người được mời",
                )
            worker_id = payload.worker_id
        elif post.post_type == "seeking":
            worker_id = payload.worker_id or post.user_id
            if worker_id != post.user_id:
                raise HTTPException(
                    status_code=status.HTTP_400_BAD_REQUEST,
                    detail="Người được mời không khớp với chủ hồ sơ tìm việc",
                )
        else:
            raise HTTPException(
                status_code=status.HTTP_400_BAD_REQUEST,
                detail="Loại bài đăng không hỗ trợ gửi lời mời",
            )

        if hirer_id == worker_id:
            raise HTTPException(
                status_code=status.HTTP_400_BAD_REQUEST,
                detail="Không thể tự gửi lời mời cho chính mình",
            )
        target_worker = user_repo.get_by_id(db, worker_id)
        if not target_worker or not target_worker.is_active:
            raise HTTPException(
                status_code=status.HTTP_404_NOT_FOUND,
                detail="Ứng viên không tồn tại hoặc đang bị khóa",
            )

    _validate_slot_capacity(db, post, payload.slot_type)

    existing = job_request_repo.get_by_pair(
        db,
        post_id=post.id,
        hirer_id=hirer_id,
        worker_id=worker_id,
        for_update=True,
    )
    wage_val = payload.agreed_wage if payload.agreed_wage is not None else post.wage_amount

    if existing:
        if existing.status != "cancelled":
            raise HTTPException(
                status_code=status.HTTP_400_BAD_REQUEST,
                detail="Đã tồn tại yêu cầu hoặc đơn ứng tuyển đang hiệu lực cho bài đăng này",
            )
        existing.request_type = payload.request_type
        existing.slot_type = payload.slot_type
        existing.agreed_wage = wage_val
        existing.message = payload.message
        existing.status = "pending"
        db.commit()
        db.refresh(existing)
        req_id = existing.id
    else:
        row = JobRequest(
            post_id=post.id,
            hirer_id=hirer_id,
            worker_id=worker_id,
            request_type=payload.request_type,
            slot_type=payload.slot_type,
            agreed_wage=wage_val,
            message=payload.message,
            status="pending",
        )
        db.add(row)
        try:
            db.commit()
        except IntegrityError:
            db.rollback()
            raise HTTPException(
                status_code=status.HTTP_400_BAD_REQUEST,
                detail="Yêu cầu đã tồn tại cho bài đăng này",
            )
        db.refresh(row)
        req_id = row.id

    slot_label = "suất dự phòng" if payload.slot_type == "backup" else "suất chính thức"
    if payload.request_type == "apply":
        notification_services.safe_notify(
            db,
            background_tasks,
            user_id=hirer_id,
            event_type="job_apply",
            title="Có ứng viên mới ứng tuyển",
            body=f"{current_user.username} vừa ứng tuyển ({slot_label}) vào tin: {post.title}",
            link_url="/invites",
            related_id=req_id,
        )
    else:
        notification_services.safe_notify(
            db,
            background_tasks,
            user_id=worker_id,
            event_type="job_invite",
            title="Bạn nhận được lời mời làm việc",
            body=f"{current_user.username} mời bạn làm ({slot_label}) cho: {post.title}",
            link_url="/invites",
            related_id=req_id,
        )

    return _load_single_detail(db, req_id, current_user.id)


def _lock_post_and_request(
    db: Session, request_id: int
) -> tuple[Post, JobRequest]:
    peek = job_request_repo.get_by_id(db, request_id, for_update=False)
    if not peek:
        raise HTTPException(status_code=404, detail="Không tìm thấy yêu cầu")

    # Lock Post before JobRequest consistently to prevent lock-order deadlocks
    post = post_repo.get_active_post(db, peek.post_id, for_update=True)
    if not post:
        raise HTTPException(status_code=404, detail="Bài đăng không tồn tại")

    req = job_request_repo.get_by_id(db, request_id, for_update=True)
    if not req:
        raise HTTPException(status_code=404, detail="Không tìm thấy yêu cầu")
    return post, req


def respond_request(
    db: Session,
    *,
    request_id: int,
    current_user: User,
    payload: JobRequestRespond,
    background_tasks: BackgroundTasks | None = None,
) -> dict:
    post, req = _lock_post_and_request(db, request_id)

    if current_user.id not in (req.hirer_id, req.worker_id):
        raise HTTPException(status_code=403, detail="Bạn không có quyền thao tác")

    if req.status != "pending":
        raise HTTPException(
            status_code=400, detail="Yêu cầu này đã được xử lý trước đó"
        )

    counterparty_id = req.worker_id if current_user.id == req.hirer_id else req.hirer_id

    if payload.action == "cancel":
        req.status = "cancelled"
        db.commit()
        is_recipient_decline = (
            (req.request_type == "invite" and current_user.id == req.worker_id)
            or (req.request_type == "apply" and current_user.id == req.hirer_id)
        )
        notification_services.safe_notify(
            db,
            background_tasks,
            user_id=counterparty_id,
            event_type="job_rejected" if is_recipient_decline else "job_cancelled",
            title=(
                "Yêu cầu công việc bị từ chối"
                if is_recipient_decline
                else "Yêu cầu công việc đã bị hủy"
            ),
            body=(
                f"{current_user.username} đã từ chối yêu cầu cho tin: {post.title}"
                if is_recipient_decline
                else f"{current_user.username} đã hủy yêu cầu cho tin: {post.title}"
            ),
            link_url="/invites",
            related_id=req.id,
        )
        return _load_single_detail(db, req.id, current_user.id)

    # action == "accept"
    expected_acceptor = req.worker_id if req.request_type == "invite" else req.hirer_id
    if current_user.id != expected_acceptor:
        raise HTTPException(
            status_code=403,
            detail="Chỉ người nhận lời mời/đơn ứng tuyển mới có thể đồng ý",
        )

    if post.status != "open":
        raise HTTPException(status_code=400, detail="Bài đăng đã đóng")
    _ensure_post_not_expired(post)

    target_slot = payload.slot_type or req.slot_type
    _validate_slot_capacity(db, post, target_slot)

    req.slot_type = target_slot
    if target_slot == "main":
        req.status = "accepted"
        existing_hist = job_request_repo.get_history_by_request_id(
            db, req.id, for_update=True
        )
        if existing_hist is None:
            payout = _compute_final_payout(post, req.agreed_wage)
            hist = JobHistory(
                job_request_id=req.id,
                status="working",
                final_payout=payout,
            )
            db.add(hist)
            db.flush()
        else:
            hist = existing_hist
            payout = hist.final_payout

        if payout and int(payout) > 0:
            wallet_services.freeze_escrow_tx(
                db,
                hirer_id=req.hirer_id,
                job_request_id=req.id,
                job_history_id=hist.id,
                amount=int(payout),
            )
    else:
        req.status = "standby"

    db.commit()

    slot_note = (
        "Suất dự phòng" if target_slot == "backup" else "Suất chính thức"
    )
    notification_services.safe_notify(
        db,
        background_tasks,
        user_id=counterparty_id,
        event_type="job_accepted",
        title="Yêu cầu công việc đã được chấp nhận",
        body=f"{current_user.username} đã chấp nhận ({slot_note}) cho công việc: {post.title}",
        link_url="/applied",
        related_id=req.id,
    )
    return _load_single_detail(db, req.id, current_user.id)


def promote_backup_to_main(
    db: Session,
    *,
    request_id: int,
    current_user: User,
    payload: PromoteBackupRequest,
    background_tasks: BackgroundTasks | None = None,
) -> dict:
    """Promote a standby backup worker to main slot, recompute payout, and freeze Escrow."""
    post, req = _lock_post_and_request(db, request_id)
    if req.hirer_id != current_user.id:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Chỉ người tuyển dụng mới có thể chuyển ứng viên sang làm chính thức",
        )
    if req.slot_type != "backup" or req.status != "standby":
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Chỉ có thể chuyển các đơn đang ở Suất dự phòng (standby)",
        )
    if post.status != "open":
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST, detail="Bài đăng đã đóng"
        )
    _ensure_post_not_expired(post)
    _validate_slot_capacity(db, post, "main")

    if payload.agreed_wage is not None:
        req.agreed_wage = payload.agreed_wage

    payout = _compute_final_payout(
        post, req.agreed_wage, backup_bonus=payload.backup_bonus
    )

    req.slot_type = "main"
    req.status = "accepted"

    existing_hist = job_request_repo.get_history_by_request_id(
        db, req.id, for_update=True
    )
    if existing_hist is None:
        hist = JobHistory(
            job_request_id=req.id,
            status="working",
            final_payout=payout,
        )
        db.add(hist)
        db.flush()
    else:
        hist = existing_hist
        hist.status = "working"
        hist.final_payout = payout

    if payout and int(payout) > 0:
        wallet_services.freeze_escrow_tx(
            db,
            hirer_id=req.hirer_id,
            job_request_id=req.id,
            job_history_id=hist.id,
            amount=int(payout),
        )

    db.commit()

    payout_str = notification_services.format_vnd(payout) if payout else "theo thỏa thuận"
    notification_services.safe_notify(
        db,
        background_tasks,
        user_id=req.worker_id,
        event_type="standby_promoted",
        title="Bạn được chuyển lên suất chính thức",
        body=(
            f"{current_user.username} vừa chuyển bạn từ Suất dự phòng lên Làm chính thức "
            f"cho tin: {post.title}. Tổng thực nhận dự kiến: {payout_str}."
        ),
        link_url="/applied",
        related_id=req.id,
    )
    return _load_single_detail(db, req.id, current_user.id)


def mark_moving(
    db: Session,
    *,
    request_id: int,
    current_user: User,
    background_tasks: BackgroundTasks | None = None,
) -> dict:
    post, req = _lock_post_and_request(db, request_id)
    if req.worker_id != current_user.id:
        raise HTTPException(status_code=403, detail="Chỉ người làm mới có thể cập nhật")
    if req.status != "accepted" or req.slot_type != "main":
        raise HTTPException(
            status_code=400, detail="Chỉ ca chính thức ở trạng thái Đã nhận việc mới bắt đầu di chuyển được"
        )
    history = job_request_repo.get_history_by_request_id(db, req.id, for_update=True)
    if history and history.status != "working":
        raise HTTPException(status_code=400, detail="Ca làm việc không còn hoạt động")

    req.status = "moving"
    db.commit()

    notification_services.safe_notify(
        db,
        background_tasks,
        user_id=req.hirer_id,
        event_type="shift_moving",
        title="Người làm đang di chuyển tới chỗ làm",
        body=f"{current_user.username} đã bắt đầu di chuyển cho ca: {post.title}",
        link_url="/applied",
        related_id=req.id,
    )
    return _load_single_detail(db, req.id, current_user.id)


def submit_checkin(
    db: Session,
    *,
    request_id: int,
    current_user: User,
    payload: ShiftProofRequest,
    background_tasks: BackgroundTasks | None = None,
) -> dict:
    post, req = _lock_post_and_request(db, request_id)
    if req.worker_id != current_user.id:
        raise HTTPException(status_code=403, detail="Chỉ người làm mới có thể check-in")
    if req.slot_type != "main" or req.status not in ("accepted", "moving"):
        raise HTTPException(status_code=400, detail="Ca làm việc chưa sẵn sàng để check-in")

    history = job_request_repo.get_history_by_request_id(db, req.id, for_update=True)
    if history is None or history.status != "working":
        raise HTTPException(status_code=400, detail="Không tìm thấy ca làm việc đang hoạt động")
    if history.checkin_img_url is not None or history.checkin_at is not None:
        raise HTTPException(
            status_code=400,
            detail="Ảnh check-in đã được ghi nhận và khóa chỉnh sửa",
        )

    now = utc_now()
    history.checkin_at = now
    history.checkin_img_url = payload.img_url
    history.checkin_lat = payload.lat
    history.checkin_lng = payload.lng
    req.status = "moving"
    db.commit()

    notification_services.safe_notify(
        db,
        background_tasks,
        user_id=req.hirer_id,
        event_type="shift_checkin",
        title="Người làm đã Check-in vào ca",
        body=f"{current_user.username} vừa gửi ảnh Check-in cho ca: {post.title}",
        link_url="/applied",
        related_id=req.id,
    )
    return _load_single_detail(db, req.id, current_user.id)


def submit_checkout(
    db: Session,
    *,
    request_id: int,
    current_user: User,
    payload: ShiftProofRequest,
    background_tasks: BackgroundTasks | None = None,
) -> dict:
    post, req = _lock_post_and_request(db, request_id)
    if req.worker_id != current_user.id:
        raise HTTPException(status_code=403, detail="Chỉ người làm mới có thể check-out")

    history = job_request_repo.get_history_by_request_id(db, req.id, for_update=True)
    if history is None or history.status != "working":
        raise HTTPException(status_code=400, detail="Ca làm việc không ở trạng thái đang làm")
    if history.checkin_at is None or history.checkin_img_url is None:
        raise HTTPException(status_code=400, detail="Bạn cần chụp ảnh Check-in trước khi Check-out")
    if history.checkout_img_url is not None or history.checkout_at is not None:
        raise HTTPException(
            status_code=400,
            detail="Ảnh check-out đã được ghi nhận và khóa chỉnh sửa",
        )

    now = utc_now()
    history.checkout_at = now
    history.checkout_img_url = payload.img_url
    history.checkout_lat = payload.lat
    history.checkout_lng = payload.lng
    history.status = "completed"
    history.auto_release_at = now + timedelta(hours=AUTO_RELEASE_HOURS)
    db.commit()

    # Option 1B: Notify hirer only on regular checkout (no admin notification)
    notification_services.safe_notify(
        db,
        background_tasks,
        user_id=req.hirer_id,
        event_type="shift_checkout",
        title="Người làm đã Check-out hoàn thành ca",
        body=f"{current_user.username} đã Check-out ca: {post.title}. Vui lòng xác nhận và giải ngân.",
        link_url="/applied",
        related_id=req.id,
    )
    return _load_single_detail(db, req.id, current_user.id)


def abandon_shift(
    db: Session,
    *,
    request_id: int,
    current_user: User,
    background_tasks: BackgroundTasks | None = None,
) -> dict:
    post, req = _lock_post_and_request(db, request_id)
    if req.worker_id != current_user.id:
        raise HTTPException(status_code=403, detail="Chỉ người làm mới có thể bỏ ca")

    history = job_request_repo.get_history_by_request_id(db, req.id, for_update=True)
    if history is None or history.status != "working":
        raise HTTPException(
            status_code=400, detail="Chỉ có thể bỏ ca khi ca làm việc đang hoạt động"
        )

    history.status = "abandoned"
    refunded_amt = wallet_services.refund_escrow_tx(
        db,
        hirer_id=req.hirer_id,
        job_request_id=req.id,
        job_history_id=history.id,
    )
    db.commit()

    refund_note = (
        f" Đã hoàn {notification_services.format_vnd(refunded_amt)} tiền bảo lãnh về ví của bạn."
        if refunded_amt
        else ""
    )
    notification_services.safe_notify(
        db,
        background_tasks,
        user_id=req.hirer_id,
        event_type="shift_abandoned",
        title="Người làm đã bỏ ca khẩn cấp",
        body=f"{current_user.username} đã bỏ ca: {post.title}.{refund_note}",
        link_url="/history",
        related_id=req.id,
    )
    return _load_single_detail(db, req.id, current_user.id)


def create_dispute(
    db: Session,
    *,
    request_id: int,
    current_user: User,
    payload: DisputeCreateRequest,
    background_tasks: BackgroundTasks | None = None,
) -> dict:
    post, req = _lock_post_and_request(db, request_id)
    if current_user.id not in (req.hirer_id, req.worker_id):
        raise HTTPException(status_code=403, detail="Bạn không có quyền gửi khiếu nại")

    history = job_request_repo.get_history_by_request_id(db, req.id, for_update=True)
    if history is None:
        raise HTTPException(
            status_code=400, detail="Ca làm việc chưa bắt đầu, chưa thể tạo khiếu nại"
        )

    existing_disp = job_request_repo.get_dispute_by_history_id(
        db, history.id, for_update=True
    )
    if existing_disp is not None:
        raise HTTPException(
            status_code=400, detail="Ca làm việc này đã có khiếu nại trước đó"
        )

    dispute = Dispute(
        job_history_id=history.id,
        disputed_by_id=current_user.id,
        description_proof=payload.description_proof,
        status="open",
    )
    db.add(dispute)
    history.status = "disputed"
    db.commit()
    db.refresh(dispute)

    counterparty_id = req.worker_id if current_user.id == req.hirer_id else req.hirer_id
    notification_services.safe_notify(
        db,
        background_tasks,
        user_id=counterparty_id,
        event_type="dispute_opened",
        title="Ca làm việc có khiếu nại sự cố",
        body=f"{current_user.username} đã mở khiếu nại #{dispute.id} cho ca: {post.title}. Tiền bảo lãnh tạm giữ chờ Admin phân xử.",
        link_url="/history",
        related_id=dispute.id,
    )
    # Option 1B: Notify all active admins about new dispute
    notification_services.safe_notify_admins(
        db,
        background_tasks,
        event_type="dispute_opened",
        title="Khiếu nại sự cố mới",
        body=f"{current_user.username} mở khiếu nại #{dispute.id} cho ca: {post.title}",
        link_url="/admin?tab=disputes",
        related_id=dispute.id,
        exclude_user_id=current_user.id,
    )
    return _load_single_detail(db, req.id, current_user.id)


def _confirm_shift_proof(
    db: Session,
    *,
    request_id: int,
    current_user: User,
    kind: str,
    background_tasks: BackgroundTasks | None = None,
) -> dict:
    """Persist hirer confirmation timestamp for check-in or check-out proof."""
    post, req = _lock_post_and_request(db, request_id)
    if req.hirer_id != current_user.id:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Chỉ người tuyển dụng mới có thể xác nhận",
        )

    history = job_request_repo.get_history_by_request_id(db, req.id, for_update=True)
    if history is None:
        raise HTTPException(status_code=400, detail="Không tìm thấy ca làm việc")

    if kind == "checkin":
        if history.checkin_at is None or history.checkin_img_url is None:
            raise HTTPException(
                status_code=400, detail="Người làm chưa gửi ảnh Check-in"
            )
        if history.status == "abandoned":
            raise HTTPException(
                status_code=400, detail="Ca làm việc đã bị bỏ, không thể xác nhận check-in"
            )
        if history.checkin_confirmed_at is not None:
            raise HTTPException(
                status_code=400, detail="Check-in đã được xác nhận trước đó"
            )
        history.checkin_confirmed_at = utc_now()
    else:
        if history.checkout_at is None or history.checkout_img_url is None:
            raise HTTPException(
                status_code=400, detail="Người làm chưa gửi ảnh Check-out"
            )
        if history.checkout_confirmed_at is not None:
            raise HTTPException(
                status_code=400, detail="Check-out đã được xác nhận trước đó"
            )
        history.checkout_confirmed_at = utc_now()

    db.commit()

    if kind == "checkin":
        notification_services.safe_notify(
            db,
            background_tasks,
            user_id=req.worker_id,
            event_type="shift_checkin_confirmed",
            title="Người tuyển đã xác nhận Check-in",
            body=f"{current_user.username} đã xác nhận ảnh Check-in của bạn cho ca: {post.title}",
            link_url="/applied",
            related_id=req.id,
        )
    else:
        notification_services.safe_notify(
            db,
            background_tasks,
            user_id=req.worker_id,
            event_type="shift_checkout_confirmed",
            title="Người tuyển đã xác nhận Check-out",
            body=f"{current_user.username} đã xác nhận ảnh Check-out của bạn cho ca: {post.title}",
            link_url="/history",
            related_id=req.id,
        )
    return _load_single_detail(db, req.id, current_user.id)


def confirm_checkin(
    db: Session,
    *,
    request_id: int,
    current_user: User,
    background_tasks: BackgroundTasks | None = None,
) -> dict:
    return _confirm_shift_proof(
        db,
        request_id=request_id,
        current_user=current_user,
        kind="checkin",
        background_tasks=background_tasks,
    )


def confirm_checkout(
    db: Session,
    *,
    request_id: int,
    current_user: User,
    background_tasks: BackgroundTasks | None = None,
) -> dict:
    return _confirm_shift_proof(
        db,
        request_id=request_id,
        current_user=current_user,
        kind="checkout",
        background_tasks=background_tasks,
    )


def release_payout(
    db: Session,
    *,
    request_id: int,
    current_user: User,
    background_tasks: BackgroundTasks | None = None,
) -> dict:
    """Release completed shift payout into worker wallet and mark released_at."""
    post, req = _lock_post_and_request(db, request_id)
    if req.hirer_id != current_user.id and current_user.role != "admin":
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Chỉ người tuyển dụng hoặc Quản trị viên mới có thể xác nhận giải ngân",
        )

    history = job_request_repo.get_history_by_request_id(db, req.id, for_update=True)
    if history is None or history.status != "completed":
        raise HTTPException(
            status_code=400,
            detail="Chỉ có thể giải ngân sau khi người làm đã Check-out hoàn thành ca",
        )
    if history.released_at is not None:
        raise HTTPException(
            status_code=400, detail="Ca làm việc này đã được giải ngân trước đó"
        )

    now = utc_now()
    history.released_at = now
    if history.checkout_confirmed_at is None:
        history.checkout_confirmed_at = now

    payout = int(history.final_payout or 0)
    if payout > 0:
        wallet_services.release_escrow_tx(
            db,
            hirer_id=req.hirer_id,
            worker_id=req.worker_id,
            job_request_id=req.id,
            job_history_id=history.id,
            amount=payout,
        )

    db.commit()

    payout_str = notification_services.format_vnd(payout)
    notification_services.safe_notify(
        db,
        background_tasks,
        user_id=req.worker_id,
        event_type="payout_released",
        title="Đã giải ngân tiền công",
        body=f"Bạn vừa nhận +{payout_str} vào ví khả dụng cho ca: {post.title}",
        link_url="/wallet",
        related_id=req.id,
    )
    if current_user.role == "admin" and current_user.id != req.hirer_id:
        notification_services.safe_notify(
            db,
            background_tasks,
            user_id=req.hirer_id,
            event_type="payout_released",
            title="Admin đã giải ngân ca hoàn thành",
            body=f"Quản trị viên đã giải ngân {payout_str} từ tiền bảo lãnh cho ca: {post.title}",
            link_url="/wallet",
            related_id=req.id,
        )
    return _load_single_detail(db, req.id, current_user.id)


def create_review(
    db: Session,
    *,
    request_id: int,
    current_user: User,
    payload: ReviewCreateRequest,
) -> dict:
    """Create a 1-5 star review from hirer or worker for a completed shift."""
    _, req = _lock_post_and_request(db, request_id)
    if current_user.id not in (req.hirer_id, req.worker_id):
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Bạn không có quyền đánh giá ca làm việc này",
        )

    history = job_request_repo.get_history_by_request_id(db, req.id, for_update=True)
    if history is None or history.status != "completed":
        raise HTTPException(
            status_code=400,
            detail="Chỉ có thể đánh giá ca làm việc đã hoàn thành",
        )

    existing = job_request_repo.get_my_reviews_for_histories(
        db, reviewer_id=current_user.id, history_ids=[history.id]
    )
    if history.id in existing:
        raise HTTPException(
            status_code=400, detail="Bạn đã đánh giá ca làm việc này trước đó"
        )

    reviewee_id = req.worker_id if current_user.id == req.hirer_id else req.hirer_id
    db.add(
        Review(
            job_history_id=history.id,
            reviewer_id=current_user.id,
            reviewee_id=reviewee_id,
            rating=payload.rating,
            comment=payload.comment,
        )
    )
    try:
        db.commit()
    except IntegrityError:
        db.rollback()
        raise HTTPException(
            status_code=400, detail="Bạn đã đánh giá ca làm việc này trước đó"
        )
    return _load_single_detail(db, req.id, current_user.id)
