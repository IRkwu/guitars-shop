from __future__ import annotations

from fastapi import APIRouter, Depends, Path, Query, Response, status
from sqlalchemy.orm import Session

from app.api.dependencies import get_current_user, require_csrf
from app.database.session import get_db
from app.models.user import User
from app.modules.catalog.schemas import CODE_PATTERN

from . import service
from .schemas import WishlistItemRead, WishlistPage

router = APIRouter(prefix="/wishlist", tags=["wishlist"])


@router.get("", response_model=WishlistPage)
def list_wishlist(
    page: int = Query(1, ge=1),
    page_size: int = Query(24, ge=1, le=100),
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> WishlistPage:
    return service.list_wishlist(
        db,
        owner_id=current_user.id,
        page=page,
        page_size=page_size,
    )


@router.post(
    "/{guitar_code}",
    response_model=WishlistItemRead,
    status_code=status.HTTP_201_CREATED,
)
def add_to_wishlist(
    guitar_code: str = Path(
        ...,
        min_length=1,
        max_length=100,
        regex=CODE_PATTERN.pattern,
    ),
    current_user: User = Depends(get_current_user),
    _csrf: None = Depends(require_csrf),
    db: Session = Depends(get_db),
) -> WishlistItemRead:
    return service.add_to_wishlist(
        db,
        owner_id=current_user.id,
        guitar_code=guitar_code,
    )


@router.delete(
    "/{guitar_code}",
    status_code=status.HTTP_204_NO_CONTENT,
    response_model=None,
)
def remove_from_wishlist(
    guitar_code: str = Path(
        ...,
        min_length=1,
        max_length=100,
        regex=CODE_PATTERN.pattern,
    ),
    current_user: User = Depends(get_current_user),
    _csrf: None = Depends(require_csrf),
    db: Session = Depends(get_db),
) -> Response:
    service.remove_from_wishlist(
        db,
        owner_id=current_user.id,
        guitar_code=guitar_code,
    )
    return Response(status_code=status.HTTP_204_NO_CONTENT)
