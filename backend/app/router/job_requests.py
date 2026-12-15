from typing import Literal
from fastapi import APIRouter, BackgroundTasks, Depends, Path, Query, status
from sqlalchemy.orm import Session

from app.core.deps import get_current_user
from app.database.session import get_db
from app.models.user import User
from app.schemas.job_request import (
    DisputeCreateRequest,
    JobRequestCreate,
    JobRequestDetailResponse,
    JobRequestRespond,
    JobRequestSummaryResponse,
    OpenHiringPostOption,
    PromoteBackupRequest,
    ReviewCreateRequest,
    ShiftProofRequest,
    WorkHistorySummaryResponse,
)
from app.services import job_request_services

router = APIRouter(prefix="/api/job-requests", tags=["Job Requests"])


@router.get("/summary", response_model=JobRequestSummaryResponse)
def get_summary(
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    return job_request_services.get_summary(db, current_user.id)


@router.get("/history-summary", response_model=WorkHistorySummaryResponse)
def get_work_history_summary(
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    return job_request_services.get_work_history_summary(db, current_user.id)


@router.get("/my-open-hiring-posts", response_model=list[OpenHiringPostOption])
def list_my_open_hiring_posts(
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    return job_request_services.list_my_open_hiring_posts(db, current_user.id)


@router.get("", response_model=list[JobRequestDetailResponse])
def list_job_requests(
    scope: Literal[
        "received_invites",
        "received_applies",
        "sent_applies",
        "invites_history",
        "applied_working",
        "applied_upcoming",
        "applied_standby",
        "applied_hiring",
        "applied_all",
        "work_history",
    ] = Query(default="received_invites"),
    limit: int = Query(default=50, ge=1, le=100),
    offset: int = Query(default=0, ge=0),
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    return job_request_services.list_requests(
        db, user_id=current_user.id, scope=scope, limit=limit, offset=offset
    )


@router.post(
    "",
    response_model=JobRequestDetailResponse,
    status_code=status.HTTP_201_CREATED,
)
def create_job_request(
    payload: JobRequestCreate,
    background_tasks: BackgroundTasks,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    return job_request_services.create_request(
        db,
        current_user=current_user,
        payload=payload,
        background_tasks=background_tasks,
    )


@router.post("/{request_id}/respond", response_model=JobRequestDetailResponse)
def respond_job_request(
    payload: JobRequestRespond,
    background_tasks: BackgroundTasks,
    request_id: int = Path(..., ge=1),
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    return job_request_services.respond_request(
        db,
        request_id=request_id,
        current_user=current_user,
        payload=payload,
        background_tasks=background_tasks,
    )


@router.post("/{request_id}/promote-main", response_model=JobRequestDetailResponse)
def promote_backup_to_main(
    background_tasks: BackgroundTasks,
    payload: PromoteBackupRequest | None = None,
    request_id: int = Path(..., ge=1),
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    return job_request_services.promote_backup_to_main(
        db,
        request_id=request_id,
        current_user=current_user,
        payload=payload or PromoteBackupRequest(),
        background_tasks=background_tasks,
    )


@router.post("/{request_id}/moving", response_model=JobRequestDetailResponse)
def mark_moving(
    background_tasks: BackgroundTasks,
    request_id: int = Path(..., ge=1),
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    return job_request_services.mark_moving(
        db,
        request_id=request_id,
        current_user=current_user,
        background_tasks=background_tasks,
    )


@router.post("/{request_id}/checkin", response_model=JobRequestDetailResponse)
def checkin_shift(
    payload: ShiftProofRequest,
    background_tasks: BackgroundTasks,
    request_id: int = Path(..., ge=1),
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    return job_request_services.submit_checkin(
        db,
        request_id=request_id,
        current_user=current_user,
        payload=payload,
        background_tasks=background_tasks,
    )


@router.post("/{request_id}/checkout", response_model=JobRequestDetailResponse)
def checkout_shift(
    payload: ShiftProofRequest,
    background_tasks: BackgroundTasks,
    request_id: int = Path(..., ge=1),
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    return job_request_services.submit_checkout(
        db,
        request_id=request_id,
        current_user=current_user,
        payload=payload,
        background_tasks=background_tasks,
    )


@router.post("/{request_id}/abandon", response_model=JobRequestDetailResponse)
def abandon_shift(
    background_tasks: BackgroundTasks,
    request_id: int = Path(..., ge=1),
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    return job_request_services.abandon_shift(
        db,
        request_id=request_id,
        current_user=current_user,
        background_tasks=background_tasks,
    )


@router.post("/{request_id}/dispute", response_model=JobRequestDetailResponse)
def dispute_shift(
    payload: DisputeCreateRequest,
    background_tasks: BackgroundTasks,
    request_id: int = Path(..., ge=1),
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    return job_request_services.create_dispute(
        db,
        request_id=request_id,
        current_user=current_user,
        payload=payload,
        background_tasks=background_tasks,
    )


@router.post("/{request_id}/confirm-checkin", response_model=JobRequestDetailResponse)
def confirm_checkin(
    background_tasks: BackgroundTasks,
    request_id: int = Path(..., ge=1),
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    return job_request_services.confirm_checkin(
        db,
        request_id=request_id,
        current_user=current_user,
        background_tasks=background_tasks,
    )


@router.post("/{request_id}/confirm-checkout", response_model=JobRequestDetailResponse)
def confirm_checkout(
    background_tasks: BackgroundTasks,
    request_id: int = Path(..., ge=1),
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    return job_request_services.confirm_checkout(
        db,
        request_id=request_id,
        current_user=current_user,
        background_tasks=background_tasks,
    )


@router.post("/{request_id}/release-payout", response_model=JobRequestDetailResponse)
def release_payout(
    background_tasks: BackgroundTasks,
    request_id: int = Path(..., ge=1),
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    return job_request_services.release_payout(
        db,
        request_id=request_id,
        current_user=current_user,
        background_tasks=background_tasks,
    )


@router.post("/{request_id}/review", response_model=JobRequestDetailResponse)
def create_review(
    payload: ReviewCreateRequest,
    request_id: int = Path(..., ge=1),
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    return job_request_services.create_review(
        db, request_id=request_id, current_user=current_user, payload=payload
    )
