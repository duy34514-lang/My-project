from fastapi import APIRouter, Depends, Query
from sqlalchemy.orm import Session

from app.core.deps import get_current_user
from app.database.session import get_db
from app.models.user import User
from app.schemas.search import QuickSearchResponse
from app.services import search_services

router = APIRouter(prefix="/api/search", tags=["Search"])


@router.get("/quick", response_model=QuickSearchResponse)
def quick_search(
    q: str = Query(..., min_length=1, max_length=100),
    limit: int = Query(default=4, ge=1, le=10),
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    return search_services.quick_search(
        db,
        current_user=current_user,
        q=q,
        limit=limit,
    )
