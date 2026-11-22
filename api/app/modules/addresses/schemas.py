from __future__ import annotations

from datetime import datetime

from pydantic import BaseModel, Field, StrictBool, StrictStr, conint, root_validator, validator

PositiveStrictInt = conint(strict=True, gt=0)
PAGE_SIZE_DEFAULT = 24
PAGE_SIZE_MAX = 100


def normalize_address_text(value: object) -> str:

    if not isinstance(value, str):
        raise ValueError("Address fields must be strings.")
    normalized = " ".join(value.strip().split())
    if not normalized:
        raise ValueError("Address fields cannot be empty.")
    return normalized


def normalize_optional_address_text(value: object) -> str | None:
    if value is None:
        return None
    return normalize_address_text(value)


def reject_null_address_text(value: object) -> str:
    if value is None:
        raise ValueError("This address field cannot be null.")
    return normalize_address_text(value)


class AddressCreate(BaseModel):
    street_name: StrictStr = Field(..., min_length=2, max_length=100)
    region: StrictStr = Field(..., min_length=2, max_length=50)
    commune: StrictStr = Field(..., min_length=2, max_length=50)
    directions: StrictStr | None = Field(None, max_length=200)
    address_type: StrictStr = Field(..., min_length=2, max_length=50)
    is_default: StrictBool = False

    _normalize_required = validator(
        "street_name",
        "region",
        "commune",
        "address_type",
        pre=True,
        allow_reuse=True,
    )(reject_null_address_text)
    _normalize_directions = validator(
        "directions",
        pre=True,
        allow_reuse=True,
    )(normalize_optional_address_text)

    class Config:
        extra = "forbid"


class AddressPatch(BaseModel):
    street_name: StrictStr | None = Field(None, min_length=2, max_length=100)
    region: StrictStr | None = Field(None, min_length=2, max_length=50)
    commune: StrictStr | None = Field(None, min_length=2, max_length=50)
    directions: StrictStr | None = Field(None, max_length=200)
    address_type: StrictStr | None = Field(None, min_length=2, max_length=50)

    @root_validator(pre=True)
    def reject_empty_patch(cls, values: object) -> object:
        if not isinstance(values, dict) or not values:
            raise ValueError("PATCH body must contain at least one field.")
        return values

    _normalize_required = validator(
        "street_name",
        "region",
        "commune",
        "address_type",
        pre=True,
        allow_reuse=True,
    )(reject_null_address_text)
    _normalize_directions = validator(
        "directions",
        pre=True,
        allow_reuse=True,
    )(normalize_optional_address_text)

    class Config:
        extra = "forbid"
        schema_extra = {"minProperties": 1}


class AddressRead(BaseModel):
    address_id: PositiveStrictInt
    street_name: StrictStr
    region: StrictStr
    commune: StrictStr
    directions: StrictStr | None = None
    address_type: StrictStr
    is_default: StrictBool
    created_at: datetime | None = None
    updated_at: datetime | None = None

    class Config:
        extra = "forbid"
        allow_mutation = False


class AddressPage(BaseModel):
    items: list[AddressRead]
    page: conint(strict=True, ge=1)
    page_size: conint(strict=True, ge=1, le=PAGE_SIZE_MAX)
    total: conint(strict=True, ge=0)

    class Config:
        extra = "forbid"
