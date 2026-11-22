from __future__ import annotations

from datetime import datetime
from typing import Any

from pydantic import BaseModel, Field, StrictStr, conint, validator

from app.domain.commerce import CustomBuildStatus
from app.domain.money import CLP_MAX
from app.modules.catalog.schemas import validate_catalog_code

PositiveStrictInt = conint(strict=True, gt=0)


def _validate_build_code(value: object) -> str:
    if not isinstance(value, str):
        raise ValueError("Catalog codes must be strings.")
    return validate_catalog_code(value)


def _validate_components(value: object) -> dict[str, str]:
    if not isinstance(value, dict):
        raise ValueError("components must be a category-to-code mapping.")

    validated: dict[str, str] = {}
    component_codes: list[str] = []
    for category, component_code in value.items():
        if not isinstance(category, str) or not category or len(category) > 50:
            raise ValueError("Component categories must be non-empty strings.")
        if not isinstance(component_code, str):
            raise ValueError("Component codes must be strings.")
        validated_code = _validate_build_code(component_code)
        validated[category] = validated_code
        component_codes.append(validated_code)

    if len(component_codes) != len(set(component_codes)):
        raise ValueError("components must not select the same component code twice.")
    return validated


class _CustomBuildRequest(BaseModel):
    body_code: StrictStr
    components: dict[StrictStr, StrictStr]
    display_name: StrictStr | None = Field(None, min_length=1, max_length=200)

    _validate_body_code = validator(
        "body_code",
        pre=True,
        allow_reuse=True,
    )(_validate_build_code)
    _validate_component_mapping = validator(
        "components",
        pre=True,
        allow_reuse=True,
    )(_validate_components)

    class Config:
        extra = "forbid"


class CustomBuildCreate(_CustomBuildRequest):
    pass


class CustomBuildPatch(BaseModel):
    body_code: StrictStr | None = Field(None, min_length=1, max_length=100)
    components: dict[StrictStr, StrictStr] | None = None
    display_name: StrictStr | None = Field(None, min_length=1, max_length=200)
    revision: PositiveStrictInt = Field(..., description="Revision read from the last response.")

    @validator("body_code", pre=True)
    def validate_optional_body_code(cls, value: object) -> object:
        if value is None:
            raise ValueError("body_code cannot be null when supplied.")
        return _validate_build_code(value)

    _validate_component_mapping = validator(
        "components",
        pre=True,
        allow_reuse=True,
    )(_validate_components)

    class Config:
        extra = "forbid"
        schema_extra = {"minProperties": 1}


class CustomerCustomBuildRead(BaseModel):
    build_id: PositiveStrictInt
    body_code: str
    components: dict[str, str]
    display_name: str | None = None
    total_price: int = Field(
        ...,
        ge=0,
        le=CLP_MAX,
        description="Current CLP price preview.",
    )
    status: CustomBuildStatus
    revision: PositiveStrictInt
    created_at: datetime
    updated_at: datetime


class CustomBuildPage(BaseModel):
    items: list[CustomerCustomBuildRead]
    page: int = Field(..., ge=1)
    page_size: int = Field(..., ge=1, le=100)
    total: int = Field(..., ge=0)


CustomBuildRead = CustomerCustomBuildRead
CustomerCustomBuildPage = CustomBuildPage


def request_values(request: BaseModel) -> dict[str, Any]:

    return request.dict(exclude_unset=True)
