from __future__ import annotations

import re
from datetime import datetime
from typing import Any, Literal

from pydantic import BaseModel, Field, StrictStr, conint, root_validator, validator

from app.domain.commerce import OrderStatus
from app.domain.money import CLP_MAX
from app.modules.addresses.schemas import (
    normalize_address_text,
    normalize_optional_address_text,
)
from app.modules.catalog.schemas import validate_catalog_code

PositiveStrictInt = conint(strict=True, gt=0)
QuantityInt = conint(strict=True, ge=1, le=99)
NonNegativeInt = conint(strict=True, ge=0, le=CLP_MAX)
HEX_COLOR_PATTERN = re.compile(r"^#[0-9A-Fa-f]{6}$")
LEGACY_ATTRIBUTE_KEYS = frozenset({"custom_color", "custom_fret", "jack_position"})


def _validate_catalog_code(value: object, *, field: str) -> str:
    if not isinstance(value, str):
        raise ValueError(f"{field} must be a string.")
    try:
        return validate_catalog_code(value)
    except ValueError:
        raise ValueError(f"{field} must be lowercase kebab-case.") from None


def _validate_guitar_code(value: object) -> str:
    return _validate_catalog_code(value, field="guitar_code")


def _validate_body_code(value: object) -> str:
    return _validate_catalog_code(value, field="body_code")


class InlineAddress(BaseModel):

    street_name: StrictStr = Field(..., min_length=2, max_length=100)
    region: StrictStr = Field(..., min_length=2, max_length=50)
    commune: StrictStr = Field(..., min_length=2, max_length=50)
    directions: StrictStr | None = Field(None, max_length=200)
    address_type: StrictStr = Field(..., min_length=2, max_length=50)

    _normalize_required = validator(
        "street_name",
        "region",
        "commune",
        "address_type",
        pre=True,
        allow_reuse=True,
    )(normalize_address_text)
    _normalize_directions = validator(
        "directions",
        pre=True,
        allow_reuse=True,
    )(normalize_optional_address_text)

    class Config:
        extra = "forbid"


class OrderItemRequest(BaseModel):
    guitar_code: StrictStr = Field(..., min_length=1, max_length=100)
    quantity: QuantityInt

    _validate_code = validator("guitar_code", pre=True, allow_reuse=True)(_validate_guitar_code)

    class Config:
        extra = "forbid"


class CheckoutRequest(BaseModel):
    items: list[OrderItemRequest] = Field(..., min_items=0)
    custom_build_id: PositiveStrictInt | None = None
    address_id: PositiveStrictInt | None = None
    shipping_address: InlineAddress | None = None

    @root_validator
    def validate_checkout_sources(cls, values: dict[str, Any]) -> dict[str, Any]:
        items = values.get("items") or []
        custom_build_id = values.get("custom_build_id")
        address_id = values.get("address_id")
        shipping_address = values.get("shipping_address")

        if not items and custom_build_id is None:
            raise ValueError("Checkout must contain items or a custom_build_id.")
        aggregated_quantities: dict[str, int] = {}
        for item in items:
            aggregated_quantities[item.guitar_code] = (
                aggregated_quantities.get(item.guitar_code, 0) + item.quantity
            )
        if any(quantity > 99 for quantity in aggregated_quantities.values()):
            raise ValueError("The combined quantity for a guitar code cannot exceed 99.")
        if (address_id is None) == (shipping_address is None):
            raise ValueError("Exactly one of address_id or shipping_address must be supplied.")
        return values

    class Config:
        extra = "forbid"


class AddressSnapshotRead(BaseModel):
    street_name: StrictStr = Field(..., min_length=2, max_length=100)
    region: StrictStr = Field(..., min_length=2, max_length=50)
    commune: StrictStr = Field(..., min_length=2, max_length=50)
    directions: StrictStr | None = Field(None, max_length=200)
    address_type: StrictStr = Field(..., min_length=2, max_length=50)

    @validator("street_name", "region", "commune", "address_type")
    def validate_nonempty_text(cls, value: str) -> str:
        if not value.strip():
            raise ValueError("address snapshot text must not be blank")
        return value

    class Config:
        allow_mutation = False
        extra = "forbid"


class CustomConfigurationComponentRead(BaseModel):
    code: StrictStr = Field(..., min_length=1, max_length=100)
    name: StrictStr = Field(..., min_length=1, max_length=200)
    type: StrictStr = Field(..., min_length=1, max_length=100)
    quantity: QuantityInt
    unit_price: NonNegativeInt

    _validate_code = validator("code", pre=True, allow_reuse=True)(_validate_guitar_code)

    @validator("name", "type")
    def validate_nonempty_text(cls, value: str) -> str:
        if not value.strip():
            raise ValueError("custom configuration text must not be blank")
        return value

    class Config:
        allow_mutation = False
        extra = "forbid"


class CustomConfigurationSnapshotRead(BaseModel):
    body_code: StrictStr = Field(..., min_length=1, max_length=100)
    body_name: StrictStr = Field(..., min_length=1, max_length=200)
    body_quantity: QuantityInt
    components: list[CustomConfigurationComponentRead]
    legacy_attributes: dict[str, object] | None = None

    _validate_snapshot_body_code = validator(
        "body_code",
        pre=True,
        allow_reuse=True,
    )(_validate_body_code)

    @validator("body_name")
    def validate_body_name(cls, value: str) -> str:
        if not value.strip():
            raise ValueError("custom configuration body name must not be blank")
        return value

    @validator("components", pre=True)
    def validate_components_array(cls, value: object) -> object:
        if type(value) is not list:
            raise ValueError("custom configuration components must be an array")
        return value

    @validator("legacy_attributes", pre=True)
    def validate_legacy_attributes(cls, value: object) -> object:
        if value is None:
            return None
        if type(value) is not dict:
            raise ValueError("legacy_attributes must be an object")
        unsupported = sorted(set(value) - LEGACY_ATTRIBUTE_KEYS, key=repr)
        if unsupported:
            raise ValueError(f"legacy_attributes contains unsupported keys: {unsupported}")
        if "custom_color" in value:
            custom_color = value["custom_color"]
            if custom_color is not None and (
                type(custom_color) is not str or HEX_COLOR_PATTERN.fullmatch(custom_color) is None
            ):
                raise ValueError(
                    "legacy_attributes.custom_color must match the approved hexadecimal format"
                )
        if "custom_fret" in value:
            custom_fret = value["custom_fret"]
            if custom_fret is not None and (
                type(custom_fret) is not int or not 0 <= custom_fret <= 2_147_483_647
            ):
                raise ValueError("legacy_attributes.custom_fret must be a supported integer")
        if "jack_position" in value:
            jack_position = value["jack_position"]
            if jack_position is not None and (
                type(jack_position) is not str or len(jack_position) > 200
            ):
                raise ValueError(
                    "legacy_attributes.jack_position must be a string of at most 200 characters"
                )
        return value

    class Config:
        allow_mutation = False
        extra = "forbid"


class OrderLineRead(BaseModel):
    item_type: Literal["guitar", "custom_build"]
    item_code: StrictStr = Field(..., min_length=1, max_length=100)
    item_name: StrictStr = Field(..., min_length=1, max_length=200)
    unit_price: NonNegativeInt
    quantity: QuantityInt
    line_total: NonNegativeInt
    configuration_snapshot: CustomConfigurationSnapshotRead | None = None

    class Config:
        allow_mutation = False
        extra = "forbid"


class PriceBreakdownRead(BaseModel):
    currency: Literal["CLP"]
    subtotal: int = Field(..., ge=0, le=CLP_MAX)
    discount: int = Field(..., ge=0, le=CLP_MAX)
    shipping: int = Field(..., ge=0, le=CLP_MAX)
    tax: int = Field(..., ge=0, le=CLP_MAX)
    total: int = Field(..., ge=0, le=CLP_MAX)

    class Config:
        allow_mutation = False
        extra = "forbid"


class OrderRead(BaseModel):
    order_id: PositiveStrictInt
    status: OrderStatus
    currency: Literal["CLP"]
    subtotal: NonNegativeInt
    discount: NonNegativeInt
    shipping: NonNegativeInt
    tax: NonNegativeInt
    total: NonNegativeInt
    address_snapshot: AddressSnapshotRead
    items: list[OrderLineRead] = Field(..., min_items=1)
    created_at: datetime | None = None

    class Config:
        extra = "forbid"


class OrderList(BaseModel):
    items: list[OrderRead]
    page: int = Field(..., ge=1)
    page_size: int = Field(..., ge=1, le=100)
    total: int = Field(..., ge=0)

    class Config:
        extra = "forbid"


class AdminOrderRead(OrderRead):
    pass


class AdminOrderList(BaseModel):
    items: list[AdminOrderRead]
    page: int = Field(..., ge=1)
    page_size: int = Field(..., ge=1, le=100)
    total: int = Field(..., ge=0)

    class Config:
        extra = "forbid"


CheckoutResponse = OrderRead
OrderResponse = OrderRead
OrderListResponse = OrderList
AdminOrderResponse = AdminOrderRead
AdminOrderListResponse = AdminOrderList
