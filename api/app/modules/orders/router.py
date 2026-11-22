from __future__ import annotations

import re

from fastapi import APIRouter, Depends, Header, Path, Query, status
from sqlalchemy.orm import Session

from app.api.dependencies import get_current_user, require_admin, require_csrf
from app.database.session import get_db
from app.models.user import User

from . import service
from .schemas import (
    AdminOrderList,
    CheckoutRequest,
    OrderList,
    OrderRead,
)

IDEMPOTENCY_KEY_PATTERN = re.compile(r"^[A-Za-z0-9._:-]{16,128}$")

router = APIRouter(prefix="/orders", tags=["orders"])
admin_router = APIRouter(prefix="/admin/orders", tags=["admin-orders"])


@router.post(
    "",
    response_model=OrderRead,
    status_code=status.HTTP_201_CREATED,
)
def create_order(
    request: CheckoutRequest,
    idempotency_key: str = Header(
        ...,
        alias="Idempotency-Key",
        min_length=16,
        max_length=128,
        regex=IDEMPOTENCY_KEY_PATTERN.pattern,
    ),
    current_user: User = Depends(get_current_user),
    _csrf: None = Depends(require_csrf),
    db: Session = Depends(get_db),
) -> OrderRead:
    return service.place_order(
        db,
        owner_id=current_user.id,
        request=request,
        idempotency_key=idempotency_key,
    )


@router.get("", response_model=OrderList)
def list_owner_orders(
    page: int = Query(1, ge=1),
    page_size: int = Query(24, ge=1, le=100),
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> OrderList:
    return service.list_orders(
        db,
        owner_id=current_user.id,
        page=page,
        page_size=page_size,
    )


@router.get("/{order_id}", response_model=OrderRead)
def read_owner_order(
    order_id: int = Path(..., gt=0),
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> OrderRead:
    return service.get_order(db, owner_id=current_user.id, order_id=order_id)


@admin_router.get("", response_model=AdminOrderList)
def list_admin_orders(
    page: int = Query(1, ge=1),
    page_size: int = Query(24, ge=1, le=100),
    _admin: User = Depends(require_admin),
    db: Session = Depends(get_db),
) -> AdminOrderList:
    return service.list_admin_orders(db, page=page, page_size=page_size)
