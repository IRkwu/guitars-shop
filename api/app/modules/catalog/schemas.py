from __future__ import annotations

import re
from datetime import date
from decimal import Decimal
from typing import Literal

from pydantic import BaseModel, Field, StrictBool, StrictStr, conint, root_validator, validator

from app.domain.catalog import (
    CUSTOMIZER_COMPONENT_TYPES,
    MAX_CODE_LENGTH,
    STABLE_CATALOG_CODE_PATTERN,
    CustomizerRequirement,
)
from app.domain.money import CLP_MAX
from app.modules.catalog_admin.schemas import PublicGalleryRead

from .assembly_rules import AssemblyReason

CODE_PATTERN = re.compile(STABLE_CATALOG_CODE_PATTERN)
GUITAR_PATCH_NON_NULLABLE_FIELDS = (
    "model",
    "brand",
    "sale_price",
    "stock",
    "is_custom",
    "is_active",
)
COMPONENT_PATCH_NON_NULLABLE_FIELDS = (
    "name",
    "type",
    "sale_price",
    "stock",
    "is_active",
    "compatible_body_codes",
)
BODY_PATCH_NON_NULLABLE_FIELDS = (
    "name",
    "sale_price",
    "stock",
    "is_active",
    "stage_requirements",
)
CLPInt = conint(strict=True, ge=0, le=CLP_MAX)
BodyStockInt = conint(strict=True, ge=0)


def normalize_catalog_clp(value: object) -> object:

    if value is None:
        return None
    if isinstance(value, bool):
        raise TypeError("CLP amounts cannot be booleans")
    if type(value) is int:
        if value < 0 or value > CLP_MAX:
            raise ValueError("CLP amounts are outside the supported range")
        return value
    if isinstance(value, Decimal):
        if not value.is_finite() or value != value.to_integral_value():
            raise ValueError("CLP amounts must be whole pesos")
        integer = int(value)
        if integer < 0 or integer > CLP_MAX:
            raise ValueError("CLP amounts cannot be negative")
        return integer
    raise TypeError("Catalog CLP responses must be integers or whole Decimals")


def validate_catalog_code(value: object) -> str:

    if (
        not isinstance(value, str)
        or len(value) > MAX_CODE_LENGTH
        or CODE_PATTERN.fullmatch(value) is None
    ):
        raise ValueError("Code must contain only lowercase letters, numbers, and single hyphens.")
    return value


def validate_compatible_body_codes(value: object) -> list[str]:

    if not isinstance(value, list):
        raise ValueError("compatible_body_codes must be a list of codes.")
    validated_codes = [validate_catalog_code(code) for code in value]
    if len(validated_codes) != len(set(validated_codes)):
        raise ValueError("compatible_body_codes must not contain duplicates.")
    return validated_codes


def validate_stage_requirements(value: object) -> dict[str, CustomizerRequirement]:

    if not isinstance(value, dict):
        raise ValueError("stage_requirements must be a JSON object.")

    validated: dict[str, CustomizerRequirement] = {}
    for category, requirement in value.items():
        if category not in CUSTOMIZER_COMPONENT_TYPES:
            raise ValueError(f"Unknown customizer component type: {category!r}.")
        if isinstance(requirement, CustomizerRequirement):
            validated[category] = requirement
        elif isinstance(requirement, str):
            try:
                validated[category] = CustomizerRequirement(requirement)
            except ValueError:
                raise ValueError(
                    "stage_requirements values must be 'required' or 'optional'."
                ) from None
        else:
            raise ValueError("stage_requirements values must be strings.")
    return validated


def reject_explicit_null(value: object) -> object:
    if value is None:
        raise ValueError("This field cannot be null.")
    return value


class GuitarCreate(BaseModel):
    code: str = Field(..., min_length=1, max_length=100)
    model: str = Field(..., min_length=2, max_length=100)
    brand: str = Field(..., min_length=2, max_length=50)
    description: str | None = Field(None, min_length=10, max_length=500)
    purchase_price: CLPInt | None = None
    sale_price: CLPInt
    liquidation_price: CLPInt | None = None
    purchase_date: date | None = None
    wood_type: str | None = Field(None, min_length=2, max_length=50)
    image_link: str | None = None
    color: str | None = Field(None, min_length=2, max_length=30)
    stock: int = Field(..., ge=0)
    is_custom: bool = False
    is_active: bool = True
    fret_count: int | None = Field(None, ge=21, le=24)

    _validate_code = validator("code", pre=True, allow_reuse=True)(validate_catalog_code)

    class Config:
        extra = "forbid"


class GuitarPatch(BaseModel):
    model: str | None = Field(None, min_length=2, max_length=100)
    brand: str | None = Field(None, min_length=2, max_length=50)
    description: str | None = Field(None, min_length=10, max_length=500)
    purchase_price: CLPInt | None = None
    sale_price: CLPInt | None = None
    liquidation_price: CLPInt | None = None
    purchase_date: date | None = None
    wood_type: str | None = Field(None, min_length=2, max_length=50)
    image_link: str | None = None
    color: str | None = Field(None, min_length=2, max_length=30)
    stock: int | None = Field(None, ge=0)
    is_custom: bool | None = None
    is_active: bool | None = None
    fret_count: int | None = Field(None, ge=21, le=24)

    @root_validator(pre=True)
    def reject_empty_patch(cls, values: object) -> object:
        if not isinstance(values, dict) or not values:
            raise ValueError("PATCH body must contain at least one field.")
        return values

    _validate_non_nullable = validator(
        *GUITAR_PATCH_NON_NULLABLE_FIELDS,
        pre=True,
        allow_reuse=True,
    )(reject_explicit_null)

    class Config:
        extra = "forbid"
        schema_extra = {"minProperties": 1}


class ComponentCreate(BaseModel):
    code: str = Field(..., min_length=1, max_length=100)
    name: str = Field(..., min_length=2, max_length=100)
    type: str = Field(..., min_length=2, max_length=50)
    subtype: str | None = Field(None, max_length=50)
    purchase_price: CLPInt | None = None
    sale_price: CLPInt
    stock: int = Field(..., ge=0)
    description: str | None = Field(None, max_length=500)
    purchase_date: date | None = None
    brand: str | None = Field(None, min_length=2, max_length=50)
    material: str | None = Field(None, min_length=2, max_length=50)
    image_link: str | None = None
    is_active: bool = True
    compatible_body_codes: list[str] = Field(default_factory=list)

    _validate_code = validator("code", pre=True, allow_reuse=True)(validate_catalog_code)
    _validate_compatible_body_codes = validator(
        "compatible_body_codes",
        pre=True,
        allow_reuse=True,
    )(validate_compatible_body_codes)

    class Config:
        extra = "forbid"


class ComponentPatch(BaseModel):
    name: str | None = Field(None, min_length=2, max_length=100)
    type: str | None = Field(None, min_length=2, max_length=50)
    subtype: str | None = Field(None, max_length=50)
    purchase_price: CLPInt | None = None
    sale_price: CLPInt | None = None
    stock: int | None = Field(None, ge=0)
    description: str | None = Field(None, max_length=500)
    purchase_date: date | None = None
    brand: str | None = Field(None, min_length=2, max_length=50)
    material: str | None = Field(None, min_length=2, max_length=50)
    image_link: str | None = None
    is_active: bool | None = None
    compatible_body_codes: list[str] | None = None

    _validate_compatible_body_codes = validator(
        "compatible_body_codes",
        pre=True,
        allow_reuse=True,
    )(validate_compatible_body_codes)

    _validate_non_nullable = validator(
        *COMPONENT_PATCH_NON_NULLABLE_FIELDS,
        pre=True,
        allow_reuse=True,
    )(reject_explicit_null)

    @root_validator(pre=True)
    def reject_empty_patch(cls, values: object) -> object:
        if not isinstance(values, dict) or not values:
            raise ValueError("PATCH body must contain at least one field.")
        return values

    class Config:
        extra = "forbid"
        schema_extra = {"minProperties": 1}


class BodyCreate(BaseModel):
    code: StrictStr = Field(..., min_length=1, max_length=100)
    name: StrictStr = Field(..., min_length=2, max_length=200)
    description: StrictStr | None = Field(None, max_length=500)
    sale_price: CLPInt
    stock: BodyStockInt
    image_link: StrictStr | None = None
    is_active: StrictBool = True
    stage_requirements: dict[StrictStr, CustomizerRequirement] = Field(default_factory=dict)

    _validate_code = validator("code", pre=True, allow_reuse=True)(validate_catalog_code)
    _validate_stage_requirements = validator(
        "stage_requirements",
        pre=True,
        allow_reuse=True,
    )(validate_stage_requirements)

    class Config:
        extra = "forbid"


class BodyPatch(BaseModel):
    name: StrictStr | None = Field(None, min_length=2, max_length=200)
    description: StrictStr | None = Field(None, max_length=500)
    sale_price: CLPInt | None = None
    stock: BodyStockInt | None = None
    image_link: StrictStr | None = None
    is_active: StrictBool | None = None
    stage_requirements: dict[StrictStr, CustomizerRequirement] | None = None

    @root_validator(pre=True)
    def reject_empty_patch(cls, values: object) -> object:
        if not isinstance(values, dict) or not values:
            raise ValueError("PATCH body must contain at least one field.")
        return values

    _validate_stage_requirements = validator(
        "stage_requirements",
        pre=True,
        allow_reuse=True,
    )(validate_stage_requirements)
    _validate_non_nullable = validator(
        *BODY_PATCH_NON_NULLABLE_FIELDS,
        pre=True,
        allow_reuse=True,
    )(reject_explicit_null)

    class Config:
        extra = "forbid"
        schema_extra = {"minProperties": 1}


class PublicGuitarRead(BaseModel):
    code: str
    model: str = Field(..., min_length=2, max_length=100)
    brand: str = Field(..., min_length=2, max_length=50)
    description: str | None = None
    sale_price: CLPInt
    liquidation_price: CLPInt | None = None
    wood_type: str | None = None
    image_link: str | None = None
    color: str | None = None
    stock: int
    fret_count: int | None = None

    class Config:
        orm_mode = True

    _validate_code = validator("code", pre=True, allow_reuse=True)(validate_catalog_code)
    _normalize_prices = validator(
        "sale_price",
        "liquidation_price",
        pre=True,
        allow_reuse=True,
    )(normalize_catalog_clp)


class PublicGuitarDetailRead(PublicGuitarRead):
    gallery: PublicGalleryRead


class PublicBodyRead(BaseModel):
    code: StrictStr
    name: StrictStr = Field(..., min_length=2, max_length=200)
    description: StrictStr | None = None
    sale_price: CLPInt
    stock: BodyStockInt
    image_link: StrictStr | None = None
    stage_requirements: dict[StrictStr, CustomizerRequirement]

    class Config:
        orm_mode = True
        extra = "forbid"

    _validate_code = validator("code", pre=True, allow_reuse=True)(validate_catalog_code)
    _validate_stage_requirements = validator(
        "stage_requirements",
        pre=True,
        allow_reuse=True,
    )(validate_stage_requirements)
    _normalize_price = validator("sale_price", pre=True, allow_reuse=True)(normalize_catalog_clp)


class AdminBodyRead(PublicBodyRead):
    is_active: StrictBool


class AdminGuitarRead(PublicGuitarRead):
    purchase_price: CLPInt | None = None
    net_price: CLPInt | None = None
    iva: CLPInt | None = None
    purchase_date: date | None = None
    is_custom: bool
    is_active: bool

    _normalize_prices = validator(
        "purchase_price",
        "net_price",
        "iva",
        pre=True,
        allow_reuse=True,
    )(normalize_catalog_clp)


class PublicComponentRead(BaseModel):
    code: str
    name: str = Field(..., min_length=2, max_length=100)
    type: str = Field(..., min_length=2, max_length=50)
    subtype: str | None = None
    sale_price: CLPInt
    stock: int
    description: str | None = None
    brand: str | None = None
    material: str | None = None
    image_link: str | None = None
    is_active: bool
    compatible_body_codes: list[str]

    class Config:
        orm_mode = True

    _validate_code = validator("code", pre=True, allow_reuse=True)(validate_catalog_code)
    _validate_compatible_body_codes = validator(
        "compatible_body_codes",
        pre=True,
        allow_reuse=True,
    )(validate_compatible_body_codes)
    _normalize_prices = validator("sale_price", pre=True, allow_reuse=True)(normalize_catalog_clp)


class AdminComponentRead(PublicComponentRead):
    purchase_price: CLPInt | None = None
    net_price: CLPInt | None = None
    purchase_date: date | None = None

    _normalize_prices = validator(
        "purchase_price",
        "net_price",
        pre=True,
        allow_reuse=True,
    )(normalize_catalog_clp)


class GuitarPage(BaseModel):
    items: list[PublicGuitarRead]
    page: int = Field(..., ge=1)
    page_size: int = Field(..., ge=1, le=100)
    total: int = Field(..., ge=0)


class ComponentPage(BaseModel):
    items: list[PublicComponentRead]
    page: int = Field(..., ge=1)
    page_size: int = Field(..., ge=1, le=100)
    total: int = Field(..., ge=0)


class BodyPage(BaseModel):
    items: list[PublicBodyRead]
    page: int = Field(..., ge=1)
    page_size: int = Field(..., ge=1, le=100)
    total: int = Field(..., ge=0)

    class Config:
        extra = "forbid"


class AssemblyConstraintRead(BaseModel):
    body_code: str
    category: str
    component_code: str
    requires_category: str | None = Field(...)
    allowed_codes: list[str]
    reason_code: AssemblyReason

    class Config:
        extra = "forbid"


class AssemblyOptionsRead(BaseModel):
    version: Literal[2]
    options_by_body: dict[str, dict[str, list[str]]]
    constraints: list[AssemblyConstraintRead]

    class Config:
        extra = "forbid"


class CustomizerCatalogRead(BaseModel):
    stage_order: list[str]
    bodies: list[PublicBodyRead]
    components: list[PublicComponentRead]
    assembly_options: AssemblyOptionsRead | None = None

    class Config:
        allow_mutation = False
        extra = "forbid"
