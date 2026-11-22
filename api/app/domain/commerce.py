from __future__ import annotations

from collections.abc import Collection, Mapping
from enum import Enum
from types import MappingProxyType
from typing import Final


class OrderStatus(str, Enum):
    PENDING_PAYMENT = "pending_payment"
    PAID = "paid"
    PROCESSING = "processing"
    SHIPPED = "shipped"
    DELIVERED = "delivered"
    CANCELLED = "cancelled"


class ShipmentStatus(str, Enum):
    PENDING = "pending"
    PREPARING = "preparing"
    SHIPPED = "shipped"
    DELIVERED = "delivered"
    CANCELLED = "cancelled"


class CustomBuildStatus(str, Enum):
    DRAFT = "draft"
    ORDERED = "ordered"
    ARCHIVED = "archived"


class InvalidStateTransition(ValueError):

    def __init__(self, current: object, target: object) -> None:
        super().__init__(f"Invalid state transition: {current!r} -> {target!r}")
        self.current = current
        self.target = target


ORDER_TRANSITIONS: Final[Mapping[OrderStatus, frozenset[OrderStatus]]] = MappingProxyType(
    {
        OrderStatus.PENDING_PAYMENT: frozenset({OrderStatus.PAID, OrderStatus.CANCELLED}),
        OrderStatus.PAID: frozenset({OrderStatus.PROCESSING, OrderStatus.CANCELLED}),
        OrderStatus.PROCESSING: frozenset({OrderStatus.SHIPPED, OrderStatus.CANCELLED}),
        OrderStatus.SHIPPED: frozenset({OrderStatus.DELIVERED}),
        OrderStatus.DELIVERED: frozenset(),
        OrderStatus.CANCELLED: frozenset(),
    }
)

SHIPMENT_TRANSITIONS: Final[Mapping[ShipmentStatus, frozenset[ShipmentStatus]]] = MappingProxyType(
    {
        ShipmentStatus.PENDING: frozenset({ShipmentStatus.PREPARING, ShipmentStatus.CANCELLED}),
        ShipmentStatus.PREPARING: frozenset({ShipmentStatus.SHIPPED, ShipmentStatus.CANCELLED}),
        ShipmentStatus.SHIPPED: frozenset({ShipmentStatus.DELIVERED}),
        ShipmentStatus.DELIVERED: frozenset(),
        ShipmentStatus.CANCELLED: frozenset(),
    }
)

CUSTOM_BUILD_TRANSITIONS: Final[Mapping[CustomBuildStatus, frozenset[CustomBuildStatus]]] = (
    MappingProxyType(
        {
            CustomBuildStatus.DRAFT: frozenset(
                {CustomBuildStatus.ORDERED, CustomBuildStatus.ARCHIVED}
            ),
            CustomBuildStatus.ORDERED: frozenset({CustomBuildStatus.ARCHIVED}),
            CustomBuildStatus.ARCHIVED: frozenset(),
        }
    )
)

_TRANSITIONS_BY_STATUS: Final[Mapping[type[Enum], Mapping[Enum, Collection[Enum]]]] = (
    MappingProxyType(
        {
            OrderStatus: ORDER_TRANSITIONS,
            ShipmentStatus: SHIPMENT_TRANSITIONS,
            CustomBuildStatus: CUSTOM_BUILD_TRANSITIONS,
        }
    )
)


def _status_value(status: object, current: object, target: object) -> str:
    if isinstance(status, Enum):
        if not isinstance(status.value, str):
            raise InvalidStateTransition(current, target)
        return status.value
    if isinstance(status, str):
        return status
    raise InvalidStateTransition(current, target)


def _transition_enum_type(transitions: object, current: object, target: object) -> type[Enum]:
    if not isinstance(transitions, Mapping):
        raise InvalidStateTransition(current, target)

    enum_types: set[type[Enum]] = set()
    for source, allowed_targets in transitions.items():
        if not isinstance(source, Enum):
            raise InvalidStateTransition(current, target)
        source_type = type(source)
        enum_types.add(source_type)
        if isinstance(allowed_targets, (str, bytes)) or not isinstance(allowed_targets, Collection):
            raise InvalidStateTransition(current, target)
        for candidate in allowed_targets:
            if not isinstance(candidate, Enum) or type(candidate) is not source_type:
                raise InvalidStateTransition(current, target)

    if len(enum_types) != 1:
        raise InvalidStateTransition(current, target)

    enum_type = next(iter(enum_types))
    if enum_type not in _TRANSITIONS_BY_STATUS:
        raise InvalidStateTransition(current, target)
    return enum_type


def validate_transition(
    current: str | Enum,
    target: str | Enum,
    transitions: Mapping[Enum, Collection[Enum]] | None = None,
) -> None:

    if transitions is None:
        if not isinstance(current, Enum):
            raise InvalidStateTransition(current, target)
        transitions = _TRANSITIONS_BY_STATUS.get(type(current))
        if transitions is None:
            raise InvalidStateTransition(current, target)

    enum_type = _transition_enum_type(transitions, current, target)
    if isinstance(current, Enum) and type(current) is not enum_type:
        raise InvalidStateTransition(current, target)
    if isinstance(target, Enum) and type(target) is not enum_type:
        raise InvalidStateTransition(current, target)

    current_value = _status_value(current, current, target)
    target_value = _status_value(target, current, target)

    allowed_targets: Collection[Enum] | None = None
    for source, targets in transitions.items():
        if _status_value(source, current, target) == current_value:
            allowed_targets = targets
            break

    allowed_values = {
        _status_value(candidate, current, target) for candidate in allowed_targets or ()
    }
    if target_value not in allowed_values:
        raise InvalidStateTransition(current, target)
