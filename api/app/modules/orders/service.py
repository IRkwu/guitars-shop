from __future__ import annotations

import hashlib
import json
from collections import Counter
from collections.abc import Mapping, Sequence
from copy import deepcopy
from dataclasses import dataclass
from decimal import Decimal, InvalidOperation
from typing import Callable, TypeVar

from pydantic import ValidationError
from sqlalchemy.orm import Session

from app.core.errors import (
    CatalogPriceUnavailableError,
    CheckoutAmountOutOfRangeError,
    ConflictError,
    CustomBuildNotOrderableError,
    CustomBuildSelectionError,
    IdempotencyConflictError,
    InsufficientStockError,
    ResourceNotFoundError,
)
from app.database.session import rollback_safely
from app.domain.commerce import (
    CustomBuildStatus,
    InvalidStateTransition,
    OrderStatus,
    ShipmentStatus,
    validate_transition,
)
from app.domain.money import MoneyOutOfRangeError, as_clp, to_clp_int
from app.models.body import Body
from app.models.component import Component
from app.models.custom_guitar import CustomGuitar
from app.models.guitar import Guitar
from app.modules.catalog.assembly_rules import enforce_assembly
from app.modules.custom_builds import repository as custom_build_repository
from app.modules.orders.projections import to_order_read as _to_order_read
from app.modules.orders.queries import (
    get_admin_order as get_admin_order,
)
from app.modules.orders.queries import (
    get_order as get_order,
)
from app.modules.orders.queries import (
    list_admin_orders as list_admin_orders,
)
from app.modules.orders.queries import (
    list_orders as list_orders,
)
from app.repositories import body_repo

from . import repository
from .pricing import CURRENCY, PriceBreakdown, PricedLine, calculate_checkout
from .schemas import (
    AddressSnapshotRead,
    CheckoutRequest,
    CustomConfigurationSnapshotRead,
    InlineAddress,
    OrderItemRequest,
    OrderRead,
)

WriteResult = TypeVar("WriteResult")


@dataclass(frozen=True, slots=True)
class AggregatedItem:
    guitar_code: str
    quantity: int


@dataclass(frozen=True, slots=True)
class _CustomSelection:
    build: CustomGuitar
    body_code: str
    component_quantities: dict[str, int]
    component_types: tuple[tuple[str, object], ...]


@dataclass(frozen=True, slots=True)
class _ResolvedLine:
    item_type: str
    item_code: str
    item_name: str
    quantity: int
    unit_price: Decimal
    guitar_id: int | None
    custom_guitar_id: int | None
    configuration_snapshot: dict[str, object] | None


@dataclass(frozen=True, slots=True)
class _ResolvedCheckout:
    lines: tuple[_ResolvedLine, ...]
    build: CustomGuitar | None
    price: PriceBreakdown


def aggregate_items(items: Sequence[OrderItemRequest]) -> tuple[AggregatedItem, ...]:

    quantities: Counter[str] = Counter()
    for item in items:
        quantities[item.guitar_code] += item.quantity
    return tuple(
        AggregatedItem(guitar_code=code, quantity=quantities[code]) for code in sorted(quantities)
    )


def canonical_request_payload(request: CheckoutRequest) -> dict[str, object]:
    aggregated_items = aggregate_items(request.items)
    payload: dict[str, object] = {
        "items": [
            {"guitar_code": item.guitar_code, "quantity": item.quantity}
            for item in aggregated_items
        ],
        "custom_build_id": request.custom_build_id,
    }
    if request.address_id is not None:
        payload["address_id"] = request.address_id
    else:
        payload["shipping_address"] = request.shipping_address.dict()
    return payload


def canonical_request_hash(request: CheckoutRequest) -> str:
    encoded = json.dumps(
        canonical_request_payload(request),
        ensure_ascii=False,
        sort_keys=True,
        separators=(",", ":"),
    ).encode("utf-8")
    return hashlib.sha256(encoded).hexdigest()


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


def _catalog_price(value: object, *, catalog_code: str) -> Decimal:
    if value is None:
        raise CatalogPriceUnavailableError(catalog_code)
    try:
        return as_clp(str(value))
    except MoneyOutOfRangeError:
        raise
    except (InvalidOperation, TypeError, ValueError):
        raise CatalogPriceUnavailableError(catalog_code) from None


def _status(value: object) -> CustomBuildStatus:
    try:
        return value if isinstance(value, CustomBuildStatus) else CustomBuildStatus(str(value))
    except ValueError:
        raise CustomBuildNotOrderableError(str(value)) from None


def _address_snapshot_from_model(address: object) -> dict[str, object]:
    values = {
        "street_name": getattr(address, "street_name", None),
        "region": getattr(address, "region", None),
        "commune": getattr(address, "commune", None),
        "directions": getattr(address, "directions", None),
        "address_type": getattr(address, "address_type", None),
    }
    try:
        normalized = InlineAddress(**values)
        return AddressSnapshotRead(**normalized.dict()).dict()
    except ValidationError as error:
        raise ConflictError({"resource": "address", "reason": "invalid_persisted_data"}) from error


def _resolve_address(
    session: Session,
    *,
    owner_id: int,
    request: CheckoutRequest,
) -> dict[str, object]:
    if request.address_id is not None:
        address = repository.get_address_for_owner(
            session,
            owner_id=owner_id,
            address_id=request.address_id,
            for_update=True,
        )
        if address is None:
            raise ResourceNotFoundError("address")
        return _address_snapshot_from_model(address)
    if request.shipping_address is None:
        raise ResourceNotFoundError("address")
    return request.shipping_address.dict()


def _resolve_custom_selection(
    session: Session,
    *,
    owner_id: int,
    build_id: int,
) -> _CustomSelection:
    build = custom_build_repository.get_custom_build_for_owner(
        session,
        owner_id=owner_id,
        build_id=build_id,
        for_update=True,
    )
    if build is None:
        raise ResourceNotFoundError("custom_build")
    if _status(build.status) is not CustomBuildStatus.DRAFT:
        raise CustomBuildNotOrderableError(str(build.status))

    body = getattr(build, "body", None)
    body_code = getattr(body, "code", None)
    if not isinstance(body_code, str) or not body_code:
        raise ResourceNotFoundError("body")

    quantities: Counter[str] = Counter()
    component_types: list[tuple[str, object]] = []
    for detail in getattr(build, "component_details", ()) or ():
        component = getattr(detail, "component", None)
        component_code = getattr(component, "code", None)
        if not isinstance(component_code, str) or not component_code:
            raise CustomBuildSelectionError(
                code="custom_build_invalid_components",
                message="Stored custom-build components must reference catalog components.",
            )
        quantity = getattr(detail, "quantity", None)
        if isinstance(quantity, bool) or not isinstance(quantity, int) or not 1 <= quantity <= 99:
            raise CustomBuildSelectionError(
                code="custom_build_invalid_components",
                message="Stored custom-build component quantities are invalid.",
            )
        quantities[component_code] += quantity
        component_types.append((component_code, getattr(component, "type", None)))

    return _CustomSelection(
        build=build,
        body_code=body_code,
        component_quantities=dict(quantities),
        component_types=tuple(component_types),
    )


def _lock_stock_rows(
    session: Session,
    *,
    standard_items: Sequence[AggregatedItem],
    custom_selection: _CustomSelection | None,
) -> tuple[dict[str, Body], dict[str, Component], dict[str, Guitar]]:
    body_codes = [custom_selection.body_code] if custom_selection is not None else []
    component_codes = (
        sorted(custom_selection.component_quantities) if custom_selection is not None else []
    )
    guitar_codes = {item.guitar_code for item in standard_items}

    locked_bodies: dict[str, Body] = {}
    for code in sorted(body_codes):
        body = body_repo.get_public_body_by_code(
            session,
            code=code,
            for_update=True,
        )
        if body is None:
            raise ResourceNotFoundError("body")
        locked_bodies[code] = body

    locked_components: dict[str, Component] = {}
    for code in component_codes:
        component = repository.lock_component_by_code(
            session,
            code=code,
            for_update=True,
        )
        if component is None:
            raise CustomBuildSelectionError(
                code="custom_build_invalid_components",
                message="Stored custom-build components could not be locked.",
            )
        locked_components[code] = component

    locked_guitars: dict[str, Guitar] = {}
    for code in sorted(guitar_codes):
        guitar = repository.lock_guitar_by_code(
            session,
            code=code,
            for_update=True,
        )
        if guitar is None or not bool(guitar.is_active) or guitar.is_custom is not False:
            raise ResourceNotFoundError("guitar")
        locked_guitars[code] = guitar

    return locked_bodies, locked_components, locked_guitars


def _validate_custom_components_after_locks(
    selection: _CustomSelection,
    *,
    locked_bodies: Mapping[str, Body],
    locked_components: Mapping[str, Component],
) -> None:
    if selection.body_code not in locked_bodies:
        raise CustomBuildSelectionError(
            code="custom_build_invalid_components",
            message="The stored custom build has no valid locked body.",
        )

    seen_codes: set[str] = set()
    selections: dict[str, str] = {}
    for code, persisted_category in selection.component_types:
        if code in seen_codes:
            raise CustomBuildSelectionError(
                code="custom_build_invalid_components",
                message="Stored custom-build components contain duplicates.",
            )
        seen_codes.add(code)
        if not isinstance(persisted_category, str) or not persisted_category.strip():
            raise CustomBuildSelectionError(
                code="custom_build_invalid_components",
                message="Every stored custom-build component must have a category/type.",
            )
        component = locked_components.get(code)
        if component is None:
            raise CustomBuildSelectionError(
                code="custom_build_invalid_components",
                message="Stored custom-build components could not be locked.",
            )
        category = getattr(component, "type", None)
        if not isinstance(category, str) or not category.strip():
            raise CustomBuildSelectionError(
                code="custom_build_invalid_components",
                message="Every stored custom-build component must have a category/type.",
            )
        if category != persisted_category:
            raise CustomBuildSelectionError(
                code="custom_build_invalid_components",
                message="Stored custom-build component type changed during locking.",
            )
        name = getattr(component, "name", None)
        if not isinstance(name, str) or not name.strip():
            raise CustomBuildSelectionError(
                code="custom_build_invalid_components",
                message="Every stored custom-build component must have a non-empty name.",
            )
        if category in selections:
            raise CustomBuildSelectionError(
                code="custom_build_invalid_components",
                message="Stored custom-build components contain duplicate categories.",
            )
        selections[category] = code
        if not bool(getattr(component, "is_active", False)):
            raise CustomBuildSelectionError(
                code="custom_build_invalid_components",
                message="Every stored custom-build component must be active.",
            )

    enforce_assembly(selection.body_code, selections, complete=True)

    for code in selections.values():
        compatible_codes = locked_components[code].compatible_body_codes
        if not isinstance(compatible_codes, list) or selection.body_code not in compatible_codes:
            raise CustomBuildSelectionError(
                code="custom_build_invalid_components",
                message="Stored custom-build components must be compatible with the locked body.",
                details={
                    "component_code": code,
                    "body_code": selection.body_code,
                },
            )


def _check_stock(
    *,
    locked_bodies: Mapping[str, Body],
    locked_components: Mapping[str, Component],
    locked_guitars: Mapping[str, Guitar],
    body_requirements: Mapping[str, int],
    component_requirements: Mapping[str, int],
    guitar_requirements: Mapping[str, int],
) -> None:
    insufficient: list[dict[str, object]] = []
    for code in sorted(body_requirements):
        body = locked_bodies[code]
        available = int(body.stock or 0)
        requested = body_requirements[code]
        if available < requested:
            insufficient.append(
                {
                    "item_type": "body",
                    "code": code,
                    "requested": requested,
                    "available": available,
                }
            )
    for code in sorted(component_requirements):
        component = locked_components[code]
        available = int(component.stock or 0)
        requested = component_requirements[code]
        if available < requested:
            insufficient.append(
                {
                    "item_type": "component",
                    "code": code,
                    "requested": requested,
                    "available": available,
                }
            )
    for code in sorted(guitar_requirements):
        guitar = locked_guitars[code]
        available = int(guitar.stock or 0)
        requested = guitar_requirements[code]
        if available < requested:
            insufficient.append(
                {
                    "item_type": "guitar",
                    "code": code,
                    "requested": requested,
                    "available": available,
                }
            )
    if insufficient:
        raise InsufficientStockError(insufficient)


def _decrement_stock(
    *,
    locked_bodies: Mapping[str, Body],
    locked_components: Mapping[str, Component],
    locked_guitars: Mapping[str, Guitar],
    body_requirements: Mapping[str, int],
    component_requirements: Mapping[str, int],
    guitar_requirements: Mapping[str, int],
    session: Session,
) -> None:

    for code in sorted(body_requirements):
        locked_bodies[code].stock -= body_requirements[code]
    for code in sorted(component_requirements):
        locked_components[code].stock -= component_requirements[code]
    for code in sorted(guitar_requirements):
        locked_guitars[code].stock -= guitar_requirements[code]
    session.flush()


def _guitar_name(guitar: Guitar) -> str:
    model = getattr(guitar, "model", None)
    brand = getattr(guitar, "brand", None)
    if isinstance(brand, str) and isinstance(model, str) and brand and model:
        return f"{brand} {model}"
    if isinstance(model, str) and model:
        return model
    return str(guitar.code)


def _resolve_checkout_for_owner(
    session: Session,
    *,
    owner_id: int,
    request: CheckoutRequest,
) -> _ResolvedCheckout:
    standard_items = aggregate_items(request.items)
    custom_selection = (
        _resolve_custom_selection(
            session,
            owner_id=owner_id,
            build_id=request.custom_build_id,
        )
        if request.custom_build_id is not None
        else None
    )
    locked_bodies, locked_components, locked_guitars = _lock_stock_rows(
        session,
        standard_items=standard_items,
        custom_selection=custom_selection,
    )

    body_requirements: Counter[str] = Counter()
    component_requirements: Counter[str] = Counter()
    guitar_requirements: Counter[str] = Counter(
        {item.guitar_code: item.quantity for item in standard_items}
    )
    if custom_selection is not None:
        body_requirements[custom_selection.body_code] += 1
        component_requirements.update(custom_selection.component_quantities)
        _validate_custom_components_after_locks(
            custom_selection,
            locked_bodies=locked_bodies,
            locked_components=locked_components,
        )

    lines: list[_ResolvedLine] = []
    for item in standard_items:
        guitar = locked_guitars[item.guitar_code]
        lines.append(
            _ResolvedLine(
                item_type="guitar",
                item_code=guitar.code,
                item_name=_guitar_name(guitar),
                quantity=item.quantity,
                unit_price=_catalog_price(
                    guitar.sale_price,
                    catalog_code=guitar.code,
                ),
                guitar_id=guitar.id,
                custom_guitar_id=None,
                configuration_snapshot=None,
            )
        )

    if custom_selection is not None:
        body = locked_bodies[custom_selection.body_code]
        component_snapshots: list[dict[str, object]] = []
        custom_unit_price = _catalog_price(
            body.sale_price,
            catalog_code=body.code,
        )
        for component_code in sorted(custom_selection.component_quantities):
            component = locked_components[component_code]
            quantity = custom_selection.component_quantities[component_code]
            component_price = _catalog_price(
                component.sale_price,
                catalog_code=component.code,
            )
            custom_unit_price = as_clp(custom_unit_price + component_price * quantity)
            component_snapshots.append(
                {
                    "code": component.code,
                    "name": component.name,
                    "type": component.type,
                    "quantity": quantity,
                    "unit_price": to_clp_int(component_price),
                }
            )
        custom_unit_price = as_clp(custom_unit_price)
        configuration_snapshot: dict[str, object] = {
            "body_code": body.code,
            "body_name": body.name,
            "body_quantity": 1,
            "components": component_snapshots,
        }
        display_name = getattr(custom_selection.build, "display_name", None)
        item_name = (
            display_name
            if isinstance(display_name, str) and display_name
            else f"Custom build — {body.name}"
        )
        lines.append(
            _ResolvedLine(
                item_type="custom_build",
                item_code="custom-build",
                item_name=item_name,
                quantity=1,
                unit_price=custom_unit_price,
                guitar_id=None,
                custom_guitar_id=custom_selection.build.id,
                configuration_snapshot=configuration_snapshot,
            )
        )

    for line in lines:
        as_clp(line.unit_price * line.quantity)
        if line.configuration_snapshot is not None:
            try:
                CustomConfigurationSnapshotRead(**deepcopy(line.configuration_snapshot))
            except ValidationError as error:
                raise ConflictError(
                    {
                        "resource": "order_detail",
                        "reason": "invalid_configuration_snapshot",
                    }
                ) from error

    price = calculate_checkout(
        [PricedLine(unit_price=line.unit_price, quantity=line.quantity) for line in lines]
    )
    _check_stock(
        locked_bodies=locked_bodies,
        locked_components=locked_components,
        locked_guitars=locked_guitars,
        body_requirements=body_requirements,
        component_requirements=component_requirements,
        guitar_requirements=guitar_requirements,
    )
    _decrement_stock(
        locked_bodies=locked_bodies,
        locked_components=locked_components,
        locked_guitars=locked_guitars,
        body_requirements=body_requirements,
        component_requirements=component_requirements,
        guitar_requirements=guitar_requirements,
        session=session,
    )

    return _ResolvedCheckout(
        lines=tuple(lines),
        build=(custom_selection.build if custom_selection else None),
        price=price,
    )


def _replay_order_request(
    session: Session,
    *,
    owner_id: int,
    request_hash: str,
    record: object,
) -> OrderRead:
    if getattr(record, "request_hash", None) != request_hash:
        raise IdempotencyConflictError()
    order_id = getattr(record, "order_id", None)
    if order_id is None:
        raise ConflictError({"resource": "order_request"})
    existing_order = repository.get_order_for_owner(
        session,
        owner_id=owner_id,
        order_id=order_id,
    )
    if existing_order is None:
        raise ResourceNotFoundError("order")
    return _to_order_read(existing_order, admin=False)


def _place_order_in_transaction(
    session: Session,
    *,
    owner_id: int,
    request: CheckoutRequest,
    idempotency_key: str,
    request_hash: str,
) -> OrderRead:
    existing_request = repository.get_order_request(
        session,
        owner_id=owner_id,
        idempotency_key=idempotency_key,
    )
    if existing_request is not None:
        return _replay_order_request(
            session,
            owner_id=owner_id,
            request_hash=request_hash,
            record=existing_request,
        )

    address_snapshot = _resolve_address(
        session,
        owner_id=owner_id,
        request=request,
    )
    reservation = repository.reserve_order_request(
        session,
        owner_id=owner_id,
        idempotency_key=idempotency_key,
        request_hash=request_hash,
    )
    if not reservation.created:
        return _replay_order_request(
            session,
            owner_id=owner_id,
            request_hash=request_hash,
            record=reservation.record,
        )
    resolved = _resolve_checkout_for_owner(
        session,
        owner_id=owner_id,
        request=request,
    )
    price = resolved.price
    order = repository.create_order(
        session,
        owner_id=owner_id,
        subtotal=price.subtotal,
        discount=price.discount,
        shipping=price.shipping,
        tax=price.tax,
        total=price.total,
        currency=CURRENCY,
        status=OrderStatus.PENDING_PAYMENT.value,
        address_snapshot=address_snapshot,
    )
    for line in resolved.lines:
        repository.add_order_detail(
            session,
            order=order,
            item_type=line.item_type,
            item_code=line.item_code,
            item_name=line.item_name,
            quantity=line.quantity,
            unit_price=line.unit_price,
            line_total=as_clp(line.unit_price * line.quantity),
            guitar_id=line.guitar_id,
            custom_guitar_id=line.custom_guitar_id,
            configuration_snapshot=line.configuration_snapshot,
        )
    session.flush()

    repository.create_initial_shipment(
        session,
        owner_id=owner_id,
        order_id=order.id,
        status=ShipmentStatus.PENDING.value,
        price=Decimal("0"),
    )
    if resolved.build is not None:
        try:
            validate_transition(CustomBuildStatus.DRAFT, CustomBuildStatus.ORDERED)
        except InvalidStateTransition:
            raise CustomBuildNotOrderableError(str(resolved.build.status)) from None
        resolved.build.status = CustomBuildStatus.ORDERED.value
        resolved.build.revision = int(resolved.build.revision) + 1
        session.flush()

    repository.attach_order_request(
        session,
        reservation=reservation.record,
        order_id=order.id,
    )
    return _to_order_read(order, admin=False)


def place_order(
    session: Session,
    *,
    owner_id: int,
    request: CheckoutRequest,
    idempotency_key: str,
) -> OrderRead:
    request_hash = canonical_request_hash(request)
    aggregate_items(request.items)
    try:
        return _run_atomic(
            session,
            lambda: _place_order_in_transaction(
                session,
                owner_id=owner_id,
                request=request,
                idempotency_key=idempotency_key,
                request_hash=request_hash,
            ),
        )
    except MoneyOutOfRangeError as error:
        raise CheckoutAmountOutOfRangeError() from error
