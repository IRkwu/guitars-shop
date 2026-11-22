from __future__ import annotations

from collections.abc import Sequence
from copy import deepcopy
from decimal import Decimal, DecimalException
from typing import NoReturn

from pydantic import ValidationError

from app.core.errors import ConflictError
from app.domain.commerce import OrderStatus
from app.domain.money import as_clp, to_clp_int
from app.models.order import Order
from app.modules.catalog.schemas import validate_catalog_code
from app.modules.orders.pricing import CURRENCY, PricedLine, calculate_checkout
from app.modules.orders.schemas import (
    AddressSnapshotRead,
    AdminOrderRead,
    CustomConfigurationSnapshotRead,
    OrderLineRead,
    OrderRead,
)

_MISSING = object()


def _projection_conflict(resource: str, reason: str) -> NoReturn:
    raise ConflictError({"resource": resource, "reason": reason})


def _required_persisted_value(
    model: object,
    field_name: str,
    *,
    resource: str,
) -> object:
    value = getattr(model, field_name, _MISSING)
    if value is _MISSING or value is None:
        _projection_conflict(resource, f"missing_{field_name}")
    return value


def _ordered_persisted_order_details(
    raw_details: Sequence[object],
) -> list[object]:
    details_by_id: dict[int, object] = {}
    for detail in raw_details:
        detail_id = _required_persisted_value(
            detail,
            "id",
            resource="order_detail",
        )
        if type(detail_id) is not int or detail_id <= 0 or detail_id in details_by_id:
            _projection_conflict("order_detail", "invalid_id")
        details_by_id[detail_id] = detail
    return [details_by_id[detail_id] for detail_id in sorted(details_by_id)]


def _present_persisted_value(
    model: object,
    field_name: str,
    *,
    resource: str,
) -> object:
    value = getattr(model, field_name, _MISSING)
    if value is _MISSING:
        _projection_conflict(resource, f"missing_{field_name}")
    return value


def _persisted_clp(
    value: object,
    *,
    resource: str,
    reason: str,
) -> Decimal:
    try:
        return as_clp(value)
    except (DecimalException, TypeError, ValueError, OverflowError):
        _projection_conflict(resource, reason)


def _address_snapshot_read(value: object) -> AddressSnapshotRead:
    if type(value) is not dict:
        _projection_conflict("order", "invalid_address_snapshot")
    try:
        return AddressSnapshotRead(**deepcopy(value))
    except ValidationError as error:
        raise ConflictError({"resource": "order", "reason": "invalid_address_snapshot"}) from error


def _custom_configuration_snapshot_read(
    value: object,
) -> CustomConfigurationSnapshotRead:
    if type(value) is not dict:
        _projection_conflict("order_detail", "invalid_configuration_snapshot")
    try:
        return CustomConfigurationSnapshotRead(**deepcopy(value))
    except ValidationError as error:
        raise ConflictError(
            {
                "resource": "order_detail",
                "reason": "invalid_configuration_snapshot",
            }
        ) from error


def to_order_read(order: Order, *, admin: bool) -> OrderRead | AdminOrderRead:
    order_id = _required_persisted_value(order, "id", resource="order")
    currency = _required_persisted_value(order, "currency", resource="order")
    if type(currency) is not str or currency != CURRENCY:
        _projection_conflict("order", "invalid_currency")

    status_value = _required_persisted_value(order, "status", resource="order")
    try:
        order_status = (
            status_value
            if isinstance(status_value, OrderStatus)
            else OrderStatus(str(status_value))
        )
    except (TypeError, ValueError):
        _projection_conflict("order", "invalid_status")

    address = _address_snapshot_read(
        _required_persisted_value(order, "address_snapshot", resource="order")
    )
    subtotal = _persisted_clp(
        _required_persisted_value(order, "subtotal", resource="order"),
        resource="order",
        reason="invalid_subtotal",
    )
    discount = _persisted_clp(
        _required_persisted_value(order, "discount", resource="order"),
        resource="order",
        reason="invalid_discount",
    )
    shipping = _persisted_clp(
        _required_persisted_value(order, "shipping", resource="order"),
        resource="order",
        reason="invalid_shipping",
    )
    tax = _persisted_clp(
        _required_persisted_value(order, "tax", resource="order"),
        resource="order",
        reason="invalid_tax",
    )
    total = _persisted_clp(
        _required_persisted_value(order, "total_price", resource="order"),
        resource="order",
        reason="invalid_total_price",
    )

    raw_details = _required_persisted_value(order, "order_details", resource="order")
    if isinstance(raw_details, (str, bytes)) or not isinstance(raw_details, Sequence):
        _projection_conflict("order", "invalid_items")
    if not raw_details:
        _projection_conflict("order", "empty_items")
    ordered_details = _ordered_persisted_order_details(raw_details)

    details: list[OrderLineRead] = []
    priced_lines: list[PricedLine] = []
    line_sum = Decimal("0")
    for detail in ordered_details:
        item_type = _required_persisted_value(
            detail,
            "item_type",
            resource="order_detail",
        )
        if type(item_type) is not str or item_type not in {"guitar", "custom_build"}:
            _projection_conflict("order_detail", "invalid_item_type")

        item_code = _required_persisted_value(
            detail,
            "item_code",
            resource="order_detail",
        )
        if type(item_code) is not str or not item_code.strip():
            _projection_conflict("order_detail", "invalid_item_code")
        if item_type == "custom_build":
            if item_code != "custom-build":
                _projection_conflict("order_detail", "invalid_item_code")
        else:
            try:
                validate_catalog_code(item_code)
            except (TypeError, ValueError):
                _projection_conflict("order_detail", "invalid_item_code")

        item_name = _required_persisted_value(
            detail,
            "item_name",
            resource="order_detail",
        )
        if type(item_name) is not str or not item_name.strip():
            _projection_conflict("order_detail", "invalid_item_name")

        quantity = _required_persisted_value(
            detail,
            "quantity",
            resource="order_detail",
        )
        if type(quantity) is not int or not 1 <= quantity <= 99:
            _projection_conflict("order_detail", "invalid_quantity")

        unit_price = _persisted_clp(
            _required_persisted_value(detail, "unit_price", resource="order_detail"),
            resource="order_detail",
            reason="invalid_unit_price",
        )
        line_total = _persisted_clp(
            _required_persisted_value(detail, "line_total", resource="order_detail"),
            resource="order_detail",
            reason="invalid_line_total",
        )
        expected_line_total = _persisted_clp(
            unit_price * quantity,
            resource="order_detail",
            reason="invalid_arithmetic",
        )
        if line_total != expected_line_total:
            _projection_conflict("order_detail", "invalid_arithmetic")

        detail_total_price = getattr(detail, "total_price", _MISSING)
        if detail_total_price is not _MISSING:
            detail_total = _persisted_clp(
                detail_total_price,
                resource="order_detail",
                reason="invalid_total_price",
            )
            if detail_total != line_total:
                _projection_conflict("order_detail", "invalid_arithmetic")

        line_sum = _persisted_clp(
            line_sum + line_total,
            resource="order",
            reason="invalid_arithmetic",
        )
        priced_lines.append(PricedLine(unit_price=unit_price, quantity=quantity))

        configuration_snapshot = _present_persisted_value(
            detail,
            "configuration_snapshot",
            resource="order_detail",
        )
        if item_type == "guitar":
            if configuration_snapshot is not None:
                _projection_conflict(
                    "order_detail",
                    "invalid_configuration_snapshot",
                )
            configuration_read = None
        else:
            configuration_read = _custom_configuration_snapshot_read(configuration_snapshot)

        try:
            details.append(
                OrderLineRead(
                    item_type=item_type,
                    item_code=item_code,
                    item_name=item_name,
                    unit_price=to_clp_int(unit_price),
                    quantity=quantity,
                    line_total=to_clp_int(line_total),
                    configuration_snapshot=configuration_read,
                )
            )
        except ValidationError as error:
            raise ConflictError(
                {"resource": "order_detail", "reason": "invalid_persisted_data"}
            ) from error

    if line_sum != subtotal:
        _projection_conflict("order", "invalid_arithmetic")
    if discount != 0 or shipping != 0 or total != subtotal:
        _projection_conflict("order", "invalid_arithmetic")

    try:
        canonical_price = calculate_checkout(priced_lines)
    except (DecimalException, TypeError, ValueError, OverflowError):
        _projection_conflict("order", "invalid_arithmetic")
    if canonical_price.tax != tax:
        _projection_conflict("order", "invalid_arithmetic")

    values = {
        "order_id": order_id,
        "status": order_status,
        "currency": currency,
        "subtotal": to_clp_int(subtotal),
        "discount": to_clp_int(discount),
        "shipping": to_clp_int(shipping),
        "tax": to_clp_int(tax),
        "total": to_clp_int(total),
        "address_snapshot": address,
        "items": details,
        "created_at": getattr(order, "created_at", None),
    }
    try:
        return AdminOrderRead(**values) if admin else OrderRead(**values)
    except ValidationError as error:
        raise ConflictError({"resource": "order", "reason": "invalid_persisted_data"}) from error
