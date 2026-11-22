import json
from datetime import date
from typing import Literal

from pydantic import StrictBool, StrictStr, conint, constr, validator

from app.domain.catalog import CUSTOMIZER_COMPONENT_TYPES
from app.domain.money import CLP_MAX
from app.modules.catalog.schemas import BodyCreate, ComponentCreate, GuitarCreate
from app.modules.catalog_admin.errors import CatalogImageInvalidError
from app.modules.catalog_admin.schemas import (
    CatalogCode,
    ComponentType,
    ImageLink,
    ResourceKind,
    StockValue,
    StrictModel,
)

CLPValue = conint(strict=True, ge=0, le=CLP_MAX)
GuitarModelName = constr(strict=True, min_length=2, max_length=100)
GuitarBrand = constr(strict=True, min_length=2, max_length=50)
GuitarDescription = constr(strict=True, min_length=10, max_length=500)
BodyOrComponentDescription = constr(strict=True, max_length=500)
BodyName = constr(strict=True, min_length=2, max_length=200)
ComponentName = constr(strict=True, min_length=2, max_length=100)


class CommonDraftPayload(StrictModel):
    code: CatalogCode | None = None
    sale_price: CLPValue | None = None
    stock: StockValue | None = None
    is_active: StrictBool | None = None
    image_link: ImageLink | None = None


class GuitarDraftPayload(CommonDraftPayload):
    model: GuitarModelName | None = None
    brand: GuitarBrand | None = None
    description: GuitarDescription | None = None
    purchase_price: CLPValue | None = None
    liquidation_price: CLPValue | None = None
    purchase_date: date | None = None
    wood_type: constr(strict=True, min_length=2, max_length=50) | None = None
    color: constr(strict=True, min_length=2, max_length=30) | None = None
    fret_count: conint(strict=True, ge=21, le=24) | None = None
    is_custom: StrictBool = False

    @validator("purchase_date", pre=True)
    def validate_purchase_date(cls, value: object) -> object:
        return _validate_iso_date(value)

    @validator("is_custom", pre=True)
    def reject_custom_guitars(cls, value: object) -> object:
        if type(value) is not bool or value is not False:
            raise ValueError("Managed guitar revisions must use is_custom=false.")
        return value


class ComponentDraftPayload(CommonDraftPayload):
    name: ComponentName | None = None
    type: ComponentType | None = None
    subtype: constr(strict=True, max_length=50) | None = None
    purchase_price: CLPValue | None = None
    description: BodyOrComponentDescription | None = None
    purchase_date: date | None = None
    brand: constr(strict=True, min_length=2, max_length=50) | None = None
    material: constr(strict=True, min_length=2, max_length=50) | None = None
    compatible_body_codes: list[CatalogCode] | None = None

    @validator("type", pre=True)
    def validate_component_type(cls, value: object) -> object:
        if value is not None and (
            type(value) is not str or value not in CUSTOMIZER_COMPONENT_TYPES
        ):
            raise ValueError("type must be a supported customizer component type.")
        return value

    @validator("purchase_date", pre=True)
    def validate_purchase_date(cls, value: object) -> object:
        return _validate_iso_date(value)

    @validator("compatible_body_codes", pre=True)
    def validate_body_code_list(cls, value: object) -> object:
        if value is None:
            return None
        if type(value) is not list:
            raise ValueError("compatible_body_codes must be an array of codes.")
        if len(value) > 1000:
            raise ValueError("compatible_body_codes cannot contain more than 1000 codes.")
        if any(type(code) is not str for code in value):
            raise ValueError("compatible_body_codes entries must be strings.")
        if len(value) != len(set(value)):
            raise ValueError("compatible_body_codes must not contain duplicates.")
        return value


class BodyDraftPayload(CommonDraftPayload):
    name: BodyName | None = None
    description: BodyOrComponentDescription | None = None
    stage_requirements: (
        dict[
            StrictStr,
            Literal["required", "optional"],
        ]
        | None
    ) = None

    @validator("stage_requirements", pre=True)
    def validate_stage_requirements(cls, value: object) -> object:
        if value is None:
            return None
        if type(value) is not dict:
            raise ValueError("stage_requirements must be an object.")
        permitted_types = set(CUSTOMIZER_COMPONENT_TYPES)
        if any(type(key) is not str or key not in permitted_types for key in value):
            raise ValueError("stage_requirements contains an unsupported component type.")
        if any(
            type(requirement) is not str or requirement not in ("required", "optional")
            for requirement in value.values()
        ):
            raise ValueError("stage_requirements values must be 'required' or 'optional'.")
        return value


_DRAFT_MODELS: dict[ResourceKind, type[StrictModel]] = {
    "guitar": GuitarDraftPayload,
    "body": BodyDraftPayload,
    "component": ComponentDraftPayload,
}
_PUBLISH_MODELS = {
    "guitar": GuitarCreate,
    "body": BodyCreate,
    "component": ComponentCreate,
}


def _validate_iso_date(value: object) -> object:
    if value is None:
        return None
    if type(value) is not str:
        raise ValueError("purchase_date must be an ISO date string.")
    try:
        parsed = date.fromisoformat(value)
    except ValueError:
        raise ValueError("purchase_date must be an ISO date string.") from None
    if parsed.isoformat() != value:
        raise ValueError("purchase_date must be an ISO date string.")
    return value


def _json_model_data(model: StrictModel, *, exclude_unset: bool) -> dict[str, object]:
    return json.loads(model.json(exclude_unset=exclude_unset, ensure_ascii=False))


def validate_draft_payload(resource_kind: ResourceKind, data: object) -> dict[str, object]:

    if type(resource_kind) is not str or resource_kind not in _DRAFT_MODELS:
        raise ValueError("resource_kind must be guitar, body, or component.")
    if type(data) is not dict:
        raise ValueError("Draft data must be a JSON object.")
    model = _DRAFT_MODELS[resource_kind].parse_obj(data)
    return _json_model_data(model, exclude_unset=True)


def validate_preserved_image_link(
    data: dict[str, object],
    baseline_data: dict[str, object] | None,
) -> None:

    if "image_link" not in data:
        return
    image_link = data["image_link"]
    baseline_image_link = None if baseline_data is None else baseline_data.get("image_link")
    if image_link is not None and image_link != baseline_image_link:
        raise CatalogImageInvalidError(
            {"field": "image_link", "reason": "replacement_requires_uploaded_asset"}
        )


def validate_publish_payload(resource_kind: ResourceKind, data: object) -> dict[str, object]:

    draft_data = validate_draft_payload(resource_kind, data)
    if resource_kind == "guitar" and draft_data.get("is_custom") is True:
        raise ValueError("Managed guitar revisions cannot publish is_custom=true.")
    canonical = _PUBLISH_MODELS[resource_kind].parse_obj(draft_data)
    return _json_model_data(canonical, exclude_unset=False)
