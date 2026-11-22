from __future__ import annotations

import hashlib
import json
from collections.abc import Mapping
from datetime import date
from typing import Literal

from sqlalchemy.orm import Session
from sqlalchemy.orm.exc import ObjectDeletedError

from app.core.errors import CatalogBodyInUseError, ConflictError, ResourceNotFoundError
from app.domain.catalog import CUSTOMIZER_COMPONENT_TYPES
from app.domain.money import CLP_MAX
from app.models.body import Body
from app.models.component import Component
from app.models.guitar import Guitar
from app.modules.catalog.schemas import (
    normalize_catalog_clp,
    validate_catalog_code,
    validate_compatible_body_codes,
)
from app.repositories import body_repo, component_repo, guitar_repo

ResourceKind = Literal["guitar", "body", "component"]
CanonicalRecord = Guitar | Body | Component
MAX_IMAGE_LINK_LENGTH = 8192


def _require_kind(resource_kind: str) -> ResourceKind:
    if resource_kind not in ("guitar", "body", "component"):
        raise ValueError("resource_kind must be guitar, body, or component.")
    return resource_kind  # type: ignore[return-value]


def ensure_catalog_code_available(
    db: Session,
    *,
    resource_kind: ResourceKind,
    code: str,
) -> None:
    if resource_kind == "guitar":
        existing = guitar_repo.get_guitar_by_code(db, code=code)
    elif resource_kind == "body":
        existing = body_repo.get_body_by_code(db, code=code)
    else:
        existing = component_repo.get_component_by_code(db, code=code)
    if existing is not None:
        raise ConflictError({"field": "code"})


def ensure_body_not_in_use(db: Session, *, body_id: int, code: str) -> None:
    if component_repo.has_active_compatible_body_reference(db, body_code=code):
        raise CatalogBodyInUseError(code)
    if body_repo.has_active_draft_reference(db, body_id=body_id):
        raise CatalogBodyInUseError(code)


def resolve_compatible_body_codes(db: Session, codes: object) -> list[str]:
    validated_codes = validate_compatible_body_codes(codes)
    for code in sorted(set(validated_codes)):
        body = body_repo.get_public_body_by_code(
            db,
            code=code,
            for_update=True,
        )
        if body is None:
            raise ResourceNotFoundError("body")
    return validated_codes


def serialize_stage_requirements(values: dict[str, object]) -> dict[str, object]:
    serialized = dict(values)
    requirements = serialized.get("stage_requirements")
    if isinstance(requirements, dict):
        serialized["stage_requirements"] = {
            category: getattr(requirement, "value", requirement)
            for category, requirement in requirements.items()
        }
    return serialized


def _safe_existing_compatibility_codes(value: object) -> set[str]:
    if not isinstance(value, list):
        raise ConflictError(
            {
                "resource": "component",
                "field": "compatible_body_codes",
                "reason": "invalid_persisted_compatibility",
            }
        )
    codes: set[str] = set()
    for code in value:
        if type(code) is not str:
            raise ConflictError(
                {
                    "resource": "component",
                    "field": "compatible_body_codes",
                    "reason": "invalid_persisted_compatibility",
                }
            )
        try:
            codes.add(validate_catalog_code(code))
        except ValueError:
            raise ConflictError(
                {
                    "resource": "component",
                    "field": "compatible_body_codes",
                    "reason": "invalid_persisted_compatibility",
                }
            ) from None
    return codes


def _compatibility_observation(value: object) -> tuple[str, ...]:
    if isinstance(value, list):
        return tuple(sorted((repr(item) for item in value)))
    return (f"{type(value).__name__}:{value!r}",)


def _lock_component_compatibility(
    db: Session,
    *,
    component: Component,
    proposed_codes: object,
) -> list[str]:
    validated_proposed = validate_compatible_body_codes(proposed_codes)
    proposed_set = set(validated_proposed)
    observed_codes = component.compatible_body_codes
    old_codes = _safe_existing_compatibility_codes(observed_codes)

    for body_code in sorted(old_codes | proposed_set):
        if body_code in proposed_set:
            body = body_repo.get_public_body_by_code(
                db,
                code=body_code,
                for_update=True,
            )
            if body is None:
                raise ResourceNotFoundError("body")
        else:
            body_repo.get_body_by_code(db, code=body_code, for_update=True)

    observed_compatibility = _compatibility_observation(observed_codes)
    try:
        db.refresh(component, with_for_update=True)
    except ObjectDeletedError as error:
        raise ResourceNotFoundError("component") from error
    if _compatibility_observation(component.compatible_body_codes) != observed_compatibility:
        raise ConflictError(
            {
                "resource": "component",
                "field": "compatible_body_codes",
                "reason": "changed_concurrently",
            }
        )
    return validated_proposed


def _persist_create(
    db: Session,
    *,
    resource_kind: ResourceKind,
    values: dict[str, object],
) -> CanonicalRecord:
    code = values.get("code")
    if type(code) is not str:
        raise ValueError("A canonical catalog record requires a code.")
    ensure_catalog_code_available(db, resource_kind=resource_kind, code=code)

    if resource_kind == "guitar":
        return guitar_repo.create_guitar_with_code(db, values=values)
    if resource_kind == "body":
        return body_repo.create_body_with_code(
            db,
            values=serialize_stage_requirements(values),
        )

    values["compatible_body_codes"] = resolve_compatible_body_codes(
        db,
        values.get("compatible_body_codes", []),
    )
    return component_repo.create_component_with_code(db, values=values)


def _persist_update(
    db: Session,
    *,
    resource_kind: ResourceKind,
    canonical: CanonicalRecord,
    values: dict[str, object],
) -> CanonicalRecord:
    expected_model = {
        "guitar": Guitar,
        "body": Body,
        "component": Component,
    }[resource_kind]
    if not isinstance(canonical, expected_model):
        raise ValueError(f"canonical must be a {expected_model.__name__}.")
    code = validate_catalog_code(canonical.code)
    if "code" in values:
        if values["code"] != code:
            raise ValueError("Catalog code is immutable.")
        values.pop("code")

    if resource_kind == "guitar":
        updated = guitar_repo.update_guitar_by_code(db, code=code, values=values)
    elif resource_kind == "body":
        if canonical.is_active is True and values.get("is_active") is False:
            ensure_body_not_in_use(db, body_id=canonical.id, code=code)
        values = serialize_stage_requirements(values)
        updated = body_repo.update_body_by_code(db, code=code, values=values)
    else:
        assert isinstance(canonical, Component)
        compatibility_changed = "compatible_body_codes" in values
        compatibility_activated = canonical.is_active is False and values.get("is_active") is True
        if compatibility_changed or compatibility_activated:
            proposed_codes = values.get(
                "compatible_body_codes",
                canonical.compatible_body_codes,
            )
            resolved_codes = _lock_component_compatibility(
                db,
                component=canonical,
                proposed_codes=proposed_codes,
            )
            if compatibility_changed:
                values["compatible_body_codes"] = resolved_codes
        elif values.get("is_active") is True:
            was_active = canonical.is_active
            try:
                db.refresh(canonical, with_for_update=True)
            except ObjectDeletedError as error:
                raise ResourceNotFoundError("component") from error
            if was_active is True and canonical.is_active is False:
                raise ConflictError(
                    {
                        "resource": "component",
                        "field": "is_active",
                        "reason": "changed_concurrently",
                    }
                )
        updated = component_repo.update_component_by_code(db, code=code, values=values)

    if updated is None:
        raise ResourceNotFoundError(resource_kind)
    return updated


def persist_catalog_record(
    db: Session,
    *,
    resource_kind: ResourceKind,
    canonical: CanonicalRecord | None,
    validated_data: Mapping[str, object],
) -> CanonicalRecord:

    kind = _require_kind(resource_kind)
    values = dict(validated_data)
    if canonical is None:
        return _persist_create(db, resource_kind=kind, values=values)
    return _persist_update(
        db,
        resource_kind=kind,
        canonical=canonical,
        values=values,
    )


def _normalized_money(value: object) -> int | None:
    normalized = normalize_catalog_clp(value)
    if normalized is None:
        return None
    if type(normalized) is not int or not 0 <= normalized <= CLP_MAX:
        raise ValueError("Persisted CLP amount is outside the supported range.")
    return normalized


def _iso_date(value: object) -> str | None:
    if value is None:
        return None
    if isinstance(value, date):
        return value.isoformat()
    raise ValueError("Persisted purchase_date is not a date.")


def _image_link(value: object) -> str | None:
    if value is None:
        return None
    if type(value) is not str or len(value) > MAX_IMAGE_LINK_LENGTH:
        raise ConflictError(
            {
                "resource": "catalog_record",
                "field": "image_link",
                "reason": "incompatible_legacy_record",
            }
        )
    return value


def snapshot_catalog_record(
    db: Session,
    *,
    resource_kind: ResourceKind,
    canonical: CanonicalRecord,
) -> dict[str, object]:

    kind = _require_kind(resource_kind)
    common = {
        "code": validate_catalog_code(canonical.code),
        "sale_price": _normalized_money(canonical.sale_price),
        "stock": canonical.stock,
        "image_link": _image_link(canonical.image_link),
        "is_active": canonical.is_active,
    }
    if kind == "guitar":
        if not isinstance(canonical, Guitar):
            raise ValueError("canonical must be a Guitar for resource_kind=guitar.")
        return {
            **common,
            "model": canonical.model,
            "brand": canonical.brand,
            "description": canonical.description,
            "purchase_price": _normalized_money(canonical.purchase_price),
            "liquidation_price": _normalized_money(canonical.liquidation_price),
            "purchase_date": _iso_date(canonical.purchase_date),
            "wood_type": canonical.wood_type,
            "color": canonical.color,
            "fret_count": canonical.fret_count,
        }
    if kind == "body":
        if not isinstance(canonical, Body):
            raise ValueError("canonical must be a Body for resource_kind=body.")
        requirements = canonical.stage_requirements
        if not isinstance(requirements, dict):
            raise ValueError("Persisted stage_requirements cannot be represented safely.")
        normalized_requirements: dict[str, str] = {}
        for stage, requirement in sorted(requirements.items()):
            if stage not in CUSTOMIZER_COMPONENT_TYPES:
                raise ValueError("Persisted stage_requirements contains an unknown stage.")
            value = getattr(requirement, "value", requirement)
            if value not in ("required", "optional"):
                raise ValueError("Persisted stage_requirements contains an invalid value.")
            normalized_requirements[stage] = value
        return {
            **common,
            "name": canonical.name,
            "description": canonical.description,
            "stage_requirements": normalized_requirements,
        }
    if not isinstance(canonical, Component):
        raise ValueError("canonical must be a Component for resource_kind=component.")
    compatible_codes = validate_compatible_body_codes(canonical.compatible_body_codes)
    return {
        **common,
        "name": canonical.name,
        "type": canonical.type,
        "subtype": canonical.subtype,
        "purchase_price": _normalized_money(canonical.purchase_price),
        "description": canonical.description,
        "purchase_date": _iso_date(canonical.purchase_date),
        "brand": canonical.brand,
        "material": canonical.material,
        "compatible_body_codes": sorted(compatible_codes),
    }


def metadata_token(snapshot: dict[str, object]) -> str:
    metadata = {key: value for key, value in snapshot.items() if key != "stock"}
    encoded = json.dumps(metadata, sort_keys=True, separators=(",", ":"), ensure_ascii=False)
    return hashlib.sha256(encoded.encode("utf-8")).hexdigest()


def reviewed_live_token(snapshot: dict[str, object]) -> str:
    encoded = json.dumps(snapshot, sort_keys=True, separators=(",", ":"), ensure_ascii=False)
    return hashlib.sha256(encoded.encode("utf-8")).hexdigest()
