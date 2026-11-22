from __future__ import annotations

from collections.abc import Callable
from datetime import date
from typing import TypeVar

from sqlalchemy.orm import Session

from app.core.errors import (
    ConflictError,
    ResourceNotFoundError,
    ShipmentInvalidTransitionError,
    ShipmentLinkAmbiguousError,
    ShipmentNotFoundError,
    ShipmentOrderStateConflictError,
)
from app.database.session import rollback_safely
from app.domain.commerce import (
    InvalidStateTransition,
    OrderStatus,
    ShipmentStatus,
    validate_transition,
)
from app.domain.money import CLP_MAX, as_clp, to_clp_int
from app.models.order import Order
from app.models.shipment import Shipment

from . import repository
from .schemas import ShipmentRead

WriteResult = TypeVar("WriteResult")


def _single_link(
    links: list[repository.ShipmentProjection],
) -> repository.ShipmentProjection:
    if not links:
        raise ShipmentNotFoundError()
    if len(links) > 1:
        raise ShipmentLinkAmbiguousError()
    return links[0]


def _owned_single_link(
    links: list[repository.ShipmentProjection],
    *,
    owner_id: int,
) -> repository.ShipmentProjection:
    if not links or not any(link.owner_id == owner_id for link in links):
        raise ShipmentNotFoundError()
    if len(links) != 1:
        raise ShipmentLinkAmbiguousError()
    return links[0]


def _shipment_status(value: object) -> ShipmentStatus:
    if isinstance(value, ShipmentStatus):
        return value
    try:
        return ShipmentStatus(str(value))
    except (TypeError, ValueError):
        raise ConflictError({"resource": "shipment", "reason": "invalid_status"}) from None


def _order_status(value: object) -> OrderStatus:
    if isinstance(value, OrderStatus):
        return value
    try:
        return OrderStatus(str(value))
    except (TypeError, ValueError):
        raise ShipmentOrderStateConflictError(
            order_status=str(value),
            shipment_status="unknown",
            target_status="unknown",
        ) from None


def _integer_clp(value: object) -> int | None:
    if value is None:
        return None
    try:
        amount = as_clp(value)
        if amount > CLP_MAX:
            raise ValueError("CLP amount exceeds the supported range")
        return to_clp_int(amount)
    except (TypeError, ValueError, OverflowError):
        raise ConflictError({"resource": "shipment", "reason": "invalid_price"}) from None


def _to_read(shipment: Shipment, *, order_id: int) -> ShipmentRead:
    return ShipmentRead(
        shipment_id=int(shipment.id),
        order_id=int(order_id),
        status=_shipment_status(getattr(shipment, "tracking_status", None)),
        shipment_date=getattr(shipment, "shipment_date", None),
        delivery_date=getattr(shipment, "delivery_date", None),
        created_at=getattr(shipment, "created_at", None),
        updated_at=getattr(shipment, "updated_at", None),
        price=_integer_clp(getattr(shipment, "price", None)),
    )


def get_shipment_for_order(
    session: Session,
    *,
    owner_id: int,
    order_id: int,
) -> ShipmentRead:
    if (
        repository.find_order_for_owner(
            session,
            owner_id=owner_id,
            order_id=order_id,
        )
        is None
    ):
        raise ResourceNotFoundError("order")
    order_link = _single_link(repository.find_shipments_for_order(session, order_id=order_id))
    shipment_link = _single_link(
        repository.find_shipments_for_shipment(
            session,
            shipment_id=int(order_link.shipment.id),
        )
    )
    if shipment_link.order_id != order_id or shipment_link.owner_id != owner_id:
        raise ShipmentLinkAmbiguousError()
    return _to_read(shipment_link.shipment, order_id=shipment_link.order_id)


def get_shipment_for_owner(
    session: Session,
    *,
    owner_id: int,
    shipment_id: int,
) -> ShipmentRead:
    link = _owned_single_link(
        repository.find_shipments_for_shipment(session, shipment_id=shipment_id),
        owner_id=owner_id,
    )
    return _to_read(link.shipment, order_id=link.order_id)


def _raise_order_state_conflict(
    *,
    order_status: OrderStatus,
    shipment_status: ShipmentStatus,
    target_status: ShipmentStatus,
) -> None:
    raise ShipmentOrderStateConflictError(
        order_status=order_status.value,
        shipment_status=shipment_status.value,
        target_status=target_status.value,
    )


def _apply_coupled_transition(
    order: Order,
    shipment: Shipment,
    *,
    target_status: ShipmentStatus,
) -> None:
    current_shipment_status = _shipment_status(getattr(shipment, "tracking_status", None))
    try:
        validate_transition(current_shipment_status, target_status)
    except InvalidStateTransition:
        raise ShipmentInvalidTransitionError(
            current_shipment_status.value,
            target_status.value,
        ) from None

    current_order_status = _order_status(getattr(order, "status", None))
    next_order_status: OrderStatus | None = None

    if target_status is ShipmentStatus.PREPARING:
        if current_order_status is OrderStatus.PAID:
            next_order_status = OrderStatus.PROCESSING
            try:
                validate_transition(current_order_status, next_order_status)
            except InvalidStateTransition:
                _raise_order_state_conflict(
                    order_status=current_order_status,
                    shipment_status=current_shipment_status,
                    target_status=target_status,
                )
        elif current_order_status is not OrderStatus.PROCESSING:
            _raise_order_state_conflict(
                order_status=current_order_status,
                shipment_status=current_shipment_status,
                target_status=target_status,
            )
    elif target_status is ShipmentStatus.SHIPPED:
        if current_order_status is not OrderStatus.PROCESSING:
            _raise_order_state_conflict(
                order_status=current_order_status,
                shipment_status=current_shipment_status,
                target_status=target_status,
            )
        next_order_status = OrderStatus.SHIPPED
        try:
            validate_transition(current_order_status, next_order_status)
        except InvalidStateTransition:
            _raise_order_state_conflict(
                order_status=current_order_status,
                shipment_status=current_shipment_status,
                target_status=target_status,
            )
    elif target_status is ShipmentStatus.DELIVERED:
        if current_order_status is not OrderStatus.SHIPPED:
            _raise_order_state_conflict(
                order_status=current_order_status,
                shipment_status=current_shipment_status,
                target_status=target_status,
            )
        next_order_status = OrderStatus.DELIVERED
        try:
            validate_transition(current_order_status, next_order_status)
        except InvalidStateTransition:
            _raise_order_state_conflict(
                order_status=current_order_status,
                shipment_status=current_shipment_status,
                target_status=target_status,
            )
    elif target_status is ShipmentStatus.CANCELLED:
        if current_order_status not in {
            OrderStatus.PENDING_PAYMENT,
            OrderStatus.PAID,
            OrderStatus.PROCESSING,
        }:
            _raise_order_state_conflict(
                order_status=current_order_status,
                shipment_status=current_shipment_status,
                target_status=target_status,
            )
        next_order_status = OrderStatus.CANCELLED
        try:
            validate_transition(current_order_status, next_order_status)
        except InvalidStateTransition:
            _raise_order_state_conflict(
                order_status=current_order_status,
                shipment_status=current_shipment_status,
                target_status=target_status,
            )
    else:
        _raise_order_state_conflict(
            order_status=current_order_status,
            shipment_status=current_shipment_status,
            target_status=target_status,
        )

    shipment.tracking_status = target_status.value
    if next_order_status is not None:
        order.status = next_order_status.value
    today = date.today()
    if target_status is ShipmentStatus.SHIPPED and shipment.shipment_date is None:
        shipment.shipment_date = today
    if target_status is ShipmentStatus.DELIVERED and shipment.delivery_date is None:
        shipment.delivery_date = today


def _run_atomic(session: Session, operation: Callable[[], WriteResult]) -> WriteResult:
    committed = False
    try:
        result = operation()
        session.commit()
        committed = True
        return result
    finally:
        if not committed:
            rollback_safely(session)


def update_shipment_status(
    session: Session,
    *,
    shipment_id: int,
    target_status: ShipmentStatus,
) -> ShipmentRead:
    target_status = _shipment_status(target_status)

    def operation() -> ShipmentRead:
        link = _single_link(
            repository.find_shipments_for_shipment(
                session,
                shipment_id=shipment_id,
            )
        )
        order = repository.lock_order(session, order_id=link.order_id)
        if order is None:
            raise ShipmentNotFoundError()
        shipment = repository.lock_shipment(session, shipment_id=shipment_id)
        if shipment is None:
            raise ShipmentNotFoundError()
        locked_link = _single_link(
            repository.find_shipments_for_shipment(
                session,
                shipment_id=shipment_id,
            )
        )
        if (
            locked_link.order_id != link.order_id
            or locked_link.owner_id != link.owner_id
            or int(locked_link.shipment.id) != shipment_id
        ):
            raise ShipmentLinkAmbiguousError()
        _apply_coupled_transition(
            order,
            shipment,
            target_status=target_status,
        )
        session.flush()
        return _to_read(shipment, order_id=locked_link.order_id)

    return _run_atomic(session, operation)
