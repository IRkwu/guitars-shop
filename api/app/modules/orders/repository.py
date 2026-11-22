from __future__ import annotations

from collections.abc import Mapping
from dataclasses import dataclass
from datetime import date
from decimal import Decimal

from sqlalchemy import func
from sqlalchemy.dialects.postgresql import insert as pg_insert
from sqlalchemy.orm import Session, joinedload

from app.domain.money import as_clp
from app.models.address import Address
from app.models.component import Component
from app.models.guitar import Guitar
from app.models.order import Order
from app.models.order_detail import OrderDetail
from app.models.order_request import OrderRequest
from app.models.shipment import Shipment
from app.models.shipment_detail import ShipmentDetail


@dataclass(frozen=True, slots=True)
class OrderListResult:
    items: list[Order]
    total: int


@dataclass(frozen=True, slots=True)
class OrderRequestReservation:
    record: OrderRequest
    created: bool


def _order_query(session: Session):
    return session.query(Order).options(joinedload(Order.order_details))


def get_address_for_owner(
    session: Session,
    *,
    owner_id: int,
    address_id: int,
    for_update: bool = False,
) -> Address | None:
    query = session.query(Address).filter(
        Address.id == address_id,
        Address.user_id == owner_id,
        Address.archived_at.is_(None),
    )
    if for_update:
        query = query.with_for_update()
    return query.first()


def lock_component_by_code(
    session: Session,
    *,
    code: str,
    for_update: bool = True,
) -> Component | None:
    query = session.query(Component).filter(Component.code == code)
    if for_update:
        query = query.with_for_update().populate_existing()
    return query.first()


def lock_guitar_by_code(
    session: Session,
    *,
    code: str,
    for_update: bool = True,
) -> Guitar | None:
    query = session.query(Guitar).filter(Guitar.code == code)
    if for_update:
        query = query.with_for_update()
    return query.first()


def get_order_request(
    session: Session,
    *,
    owner_id: int,
    idempotency_key: str,
) -> OrderRequest | None:

    with session.no_autoflush:
        return (
            session.query(OrderRequest)
            .filter(
                OrderRequest.user_id == owner_id,
                OrderRequest.idempotency_key == idempotency_key,
            )
            .first()
        )


def reserve_order_request(
    session: Session,
    *,
    owner_id: int,
    idempotency_key: str,
    request_hash: str,
) -> OrderRequestReservation:

    statement = pg_insert(OrderRequest).values(
        user_id=owner_id,
        idempotency_key=idempotency_key,
        request_hash=request_hash,
    )
    statement = statement.on_conflict_do_nothing(
        index_elements=[OrderRequest.user_id, OrderRequest.idempotency_key]
    )
    result = session.execute(statement.returning(OrderRequest.id))
    session.flush()
    inserted_id = result.scalar_one_or_none()
    record = (
        session.query(OrderRequest)
        .filter(
            OrderRequest.user_id == owner_id,
            OrderRequest.idempotency_key == idempotency_key,
        )
        .with_for_update()
        .first()
    )
    if record is None:
        raise RuntimeError("Order request reservation was not persisted.")
    return OrderRequestReservation(
        record=record,
        created=inserted_id is not None,
    )


def attach_order_request(
    session: Session,
    *,
    reservation: OrderRequest,
    order_id: int,
) -> None:
    reservation.order_id = order_id
    session.flush()


def create_order(
    session: Session,
    *,
    owner_id: int,
    subtotal: Decimal,
    discount: Decimal,
    shipping: Decimal,
    tax: Decimal,
    total: Decimal,
    currency: str,
    status: str,
    address_snapshot: Mapping[str, object],
) -> Order:
    order = Order(
        user_id=owner_id,
        order_date=date.today(),
        subtotal=as_clp(subtotal),
        discount=as_clp(discount),
        shipping=as_clp(shipping),
        tax=as_clp(tax),
        total_price=as_clp(total),
        currency=currency,
        address_snapshot=dict(address_snapshot),
        status=status,
    )
    session.add(order)
    session.flush()
    return order


def add_order_detail(
    session: Session,
    *,
    order: Order,
    item_type: str,
    item_code: str,
    item_name: str,
    quantity: int,
    unit_price: Decimal,
    line_total: Decimal,
    guitar_id: int | None,
    custom_guitar_id: int | None,
    configuration_snapshot: Mapping[str, object] | None,
) -> OrderDetail:
    detail = OrderDetail(
        order=order,
        guitar_id=guitar_id,
        custom_guitar_id=custom_guitar_id,
        item_type=item_type,
        item_code=item_code,
        item_name=item_name,
        quantity=quantity,
        unit_price=as_clp(unit_price),
        line_total=as_clp(line_total),
        total_price=as_clp(line_total),
        configuration_snapshot=(
            None if configuration_snapshot is None else dict(configuration_snapshot)
        ),
    )
    session.add(detail)
    session.flush()
    return detail


def create_initial_shipment(
    session: Session,
    *,
    owner_id: int,
    order_id: int,
    status: str,
    price: Decimal,
) -> Shipment:
    shipment = Shipment(
        shipment_date=None,
        tracking_status=status,
        delivery_date=None,
        price=as_clp(price),
        shipping_provider=None,
        is_immediate_delivery=None,
        user_id=owner_id,
    )
    session.add(shipment)
    session.flush()
    session.add(ShipmentDetail(shipment_id=shipment.id, order_id=order_id))
    session.flush()
    return shipment


def get_order_for_owner(
    session: Session,
    *,
    owner_id: int,
    order_id: int,
) -> Order | None:
    return _order_query(session).filter(Order.id == order_id, Order.user_id == owner_id).first()


def get_order_for_admin(session: Session, *, order_id: int) -> Order | None:
    return _order_query(session).filter(Order.id == order_id).first()


def list_orders_for_owner(
    session: Session,
    *,
    owner_id: int,
    page: int,
    page_size: int,
) -> OrderListResult:
    query = _order_query(session).filter(Order.user_id == owner_id)
    total = session.query(func.count(Order.id)).filter(Order.user_id == owner_id).scalar() or 0
    items = (
        query.order_by(Order.created_at.desc(), Order.id.desc())
        .offset((page - 1) * page_size)
        .limit(page_size)
        .all()
    )
    return OrderListResult(items=items, total=int(total))


def list_orders_for_admin(
    session: Session,
    *,
    page: int,
    page_size: int,
) -> OrderListResult:
    query = _order_query(session)
    total = session.query(func.count(Order.id)).scalar() or 0
    items = (
        query.order_by(Order.created_at.desc(), Order.id.desc())
        .offset((page - 1) * page_size)
        .limit(page_size)
        .all()
    )
    return OrderListResult(items=items, total=int(total))
