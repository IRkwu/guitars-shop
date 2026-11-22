from __future__ import annotations

from sqlalchemy.orm import Session

from app.core.errors import ResourceNotFoundError
from app.modules.orders import repository
from app.modules.orders.projections import to_order_read as _to_order_read
from app.modules.orders.schemas import (
    AdminOrderList,
    AdminOrderRead,
    OrderList,
    OrderRead,
)


def _validate_pagination(page: int, page_size: int) -> None:
    if page < 1:
        raise ValueError("page must be greater than or equal to 1")
    if not 1 <= page_size <= 100:
        raise ValueError("page_size must be between 1 and 100")


def list_orders(
    session: Session,
    *,
    owner_id: int,
    page: int,
    page_size: int,
) -> OrderList:
    _validate_pagination(page, page_size)
    result = repository.list_orders_for_owner(
        session,
        owner_id=owner_id,
        page=page,
        page_size=page_size,
    )
    return OrderList(
        items=[_to_order_read(order, admin=False) for order in result.items],
        page=page,
        page_size=page_size,
        total=result.total,
    )


def get_order(
    session: Session,
    *,
    owner_id: int,
    order_id: int,
) -> OrderRead:
    order = repository.get_order_for_owner(
        session,
        owner_id=owner_id,
        order_id=order_id,
    )
    if order is None:
        raise ResourceNotFoundError("order")
    return _to_order_read(order, admin=False)


def list_admin_orders(
    session: Session,
    *,
    page: int,
    page_size: int,
) -> AdminOrderList:
    _validate_pagination(page, page_size)
    result = repository.list_orders_for_admin(
        session,
        page=page,
        page_size=page_size,
    )
    return AdminOrderList(
        items=[_to_order_read(order, admin=True) for order in result.items],
        page=page,
        page_size=page_size,
        total=result.total,
    )


def get_admin_order(
    session: Session,
    *,
    order_id: int,
) -> AdminOrderRead:
    order = repository.get_order_for_admin(session, order_id=order_id)
    if order is None:
        raise ResourceNotFoundError("order")
    result = _to_order_read(order, admin=True)
    assert isinstance(result, AdminOrderRead)
    return result
