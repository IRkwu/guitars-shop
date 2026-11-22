from __future__ import annotations

from dataclasses import dataclass

from sqlalchemy.orm import Session

from app.models.order import Order
from app.models.shipment import Shipment
from app.models.shipment_detail import ShipmentDetail


@dataclass(frozen=True, slots=True)
class ShipmentProjection:
    shipment: Shipment
    order_id: int
    owner_id: int


def find_order_for_owner(
    session: Session,
    *,
    owner_id: int,
    order_id: int,
) -> Order | None:
    return session.query(Order).filter(Order.id == order_id, Order.user_id == owner_id).first()


def _linked_shipment_query(session: Session):
    return (
        session.query(Shipment, ShipmentDetail.order_id, Order.user_id)
        .join(ShipmentDetail, ShipmentDetail.shipment_id == Shipment.id)
        .join(Order, Order.id == ShipmentDetail.order_id)
    )


def find_shipments_for_order(
    session: Session,
    *,
    order_id: int,
) -> list[ShipmentProjection]:
    query = _linked_shipment_query(session).filter(Order.id == order_id)
    rows = query.order_by(Shipment.id.asc(), ShipmentDetail.order_id.asc()).all()
    return [
        ShipmentProjection(
            shipment=shipment,
            order_id=int(linked_order_id),
            owner_id=int(linked_owner_id),
        )
        for shipment, linked_order_id, linked_owner_id in rows
    ]


def find_shipments_for_shipment(
    session: Session,
    *,
    shipment_id: int,
) -> list[ShipmentProjection]:
    query = _linked_shipment_query(session).filter(Shipment.id == shipment_id)
    rows = query.order_by(ShipmentDetail.order_id.asc()).all()
    return [
        ShipmentProjection(
            shipment=shipment,
            order_id=int(linked_order_id),
            owner_id=int(linked_owner_id),
        )
        for shipment, linked_order_id, linked_owner_id in rows
    ]


def lock_order(session: Session, *, order_id: int) -> Order | None:
    return (
        session.query(Order)
        .execution_options(populate_existing=True)
        .filter(Order.id == order_id)
        .with_for_update()
        .first()
    )


def lock_shipment(session: Session, *, shipment_id: int) -> Shipment | None:
    return (
        session.query(Shipment)
        .execution_options(populate_existing=True)
        .filter(Shipment.id == shipment_id)
        .with_for_update()
        .first()
    )
