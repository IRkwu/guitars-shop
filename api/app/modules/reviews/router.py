from __future__ import annotations

from fastapi import APIRouter, Depends, Path, Query, Response, status
from sqlalchemy.orm import Session

from app.api.dependencies import get_current_user, require_csrf
from app.database.session import get_db
from app.models.user import User
from app.modules.catalog.schemas import CODE_PATTERN

from . import service
from .schemas import (
    OwnerReviewPage,
    PublicReviewPage,
    ReviewCreate,
    ReviewEligibilityRead,
    ReviewPatch,
    ReviewRead,
)

owner_router = APIRouter(prefix="/reviews", tags=["reviews"])
catalog_router = APIRouter(
    prefix="/catalog/guitars/{guitar_code}/reviews",
    tags=["catalog-reviews"],
)


@catalog_router.get("", response_model=PublicReviewPage)
def list_public_reviews(
    page: int = Query(1, ge=1),
    page_size: int = Query(24, ge=1, le=100),
    guitar_code: str = Path(
        ...,
        min_length=1,
        max_length=100,
        regex=CODE_PATTERN.pattern,
    ),
    db: Session = Depends(get_db),
) -> PublicReviewPage:
    return service.list_public_reviews(
        db,
        guitar_code=guitar_code,
        page=page,
        page_size=page_size,
    )


@owner_router.get("", response_model=OwnerReviewPage)
def list_owner_reviews(
    page: int = Query(1, ge=1),
    page_size: int = Query(24, ge=1, le=100),
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> OwnerReviewPage:
    return service.list_owner_reviews(
        db,
        owner_id=current_user.id,
        page=page,
        page_size=page_size,
    )


@owner_router.get(
    "/eligibility/{guitar_code}",
    response_model=ReviewEligibilityRead,
)
def get_review_eligibility(
    response: Response,
    guitar_code: str = Path(
        ...,
        min_length=1,
        max_length=100,
        regex=CODE_PATTERN.pattern,
    ),
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> ReviewEligibilityRead:
    response.headers["Cache-Control"] = "no-store"
    return service.get_review_eligibility(
        db,
        owner_id=current_user.id,
        guitar_code=guitar_code,
    )


@owner_router.post("", response_model=ReviewRead, status_code=status.HTTP_201_CREATED)
def create_review(
    request: ReviewCreate,
    current_user: User = Depends(get_current_user),
    _csrf: None = Depends(require_csrf),
    db: Session = Depends(get_db),
) -> ReviewRead:
    return service.create_review(db, owner_id=current_user.id, request=request)


@owner_router.patch("/{review_id}", response_model=ReviewRead)
def update_review(
    request: ReviewPatch,
    review_id: int = Path(..., gt=0),
    current_user: User = Depends(get_current_user),
    _csrf: None = Depends(require_csrf),
    db: Session = Depends(get_db),
) -> ReviewRead:
    return service.update_review(
        db,
        owner_id=current_user.id,
        review_id=review_id,
        request=request,
    )


@owner_router.delete(
    "/{review_id}",
    status_code=status.HTTP_204_NO_CONTENT,
    response_model=None,
)
def delete_review(
    review_id: int = Path(..., gt=0),
    current_user: User = Depends(get_current_user),
    _csrf: None = Depends(require_csrf),
    db: Session = Depends(get_db),
) -> Response:
    service.delete_review(
        db,
        owner_id=current_user.id,
        review_id=review_id,
    )
    return Response(status_code=status.HTTP_204_NO_CONTENT)


router = APIRouter()
router.include_router(owner_router)
router.include_router(catalog_router)
