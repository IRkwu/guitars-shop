from __future__ import annotations

from fastapi import APIRouter, Depends, Path, Query, Response, status
from sqlalchemy.orm import Session

from app.api.dependencies import get_current_user, require_csrf
from app.database.session import get_db
from app.models.user import User

from . import service
from .schemas import AddressCreate, AddressPage, AddressPatch, AddressRead

router = APIRouter(prefix="/addresses", tags=["addresses"])


@router.get("", response_model=AddressPage)
def list_addresses(
    page: int = Query(1, ge=1),
    page_size: int = Query(24, ge=1, le=100),
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> AddressPage:
    return service.list_addresses(
        db,
        owner_id=current_user.id,
        page=page,
        page_size=page_size,
    )


@router.post("", response_model=AddressRead, status_code=status.HTTP_201_CREATED)
def create_address(
    request: AddressCreate,
    current_user: User = Depends(get_current_user),
    _csrf: None = Depends(require_csrf),
    db: Session = Depends(get_db),
) -> AddressRead:
    return service.create_address(db, owner_id=current_user.id, request=request)


@router.get("/{address_id}", response_model=AddressRead)
def get_address(
    address_id: int = Path(..., gt=0),
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> AddressRead:
    return service.get_address(
        db,
        owner_id=current_user.id,
        address_id=address_id,
    )


@router.patch("/{address_id}", response_model=AddressRead)
def update_address(
    request: AddressPatch,
    address_id: int = Path(..., gt=0),
    current_user: User = Depends(get_current_user),
    _csrf: None = Depends(require_csrf),
    db: Session = Depends(get_db),
) -> AddressRead:
    return service.update_address(
        db,
        owner_id=current_user.id,
        address_id=address_id,
        request=request,
    )


@router.patch("/{address_id}/default", response_model=AddressRead)
def set_default_address(
    address_id: int = Path(..., gt=0),
    current_user: User = Depends(get_current_user),
    _csrf: None = Depends(require_csrf),
    db: Session = Depends(get_db),
) -> AddressRead:
    return service.set_default_address(
        db,
        owner_id=current_user.id,
        address_id=address_id,
    )


@router.delete(
    "/{address_id}",
    status_code=status.HTTP_204_NO_CONTENT,
    response_model=None,
)
def archive_address(
    address_id: int = Path(..., gt=0),
    current_user: User = Depends(get_current_user),
    _csrf: None = Depends(require_csrf),
    db: Session = Depends(get_db),
) -> Response:
    service.archive_address(
        db,
        owner_id=current_user.id,
        address_id=address_id,
    )
    return Response(status_code=status.HTTP_204_NO_CONTENT)
