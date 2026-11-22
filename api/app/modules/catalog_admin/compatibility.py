from __future__ import annotations

from collections.abc import Mapping
from dataclasses import dataclass

from sqlalchemy import cast
from sqlalchemy.dialects.postgresql import JSONB
from sqlalchemy.orm import Session

from app.domain.catalog import CUSTOMIZER_COMPONENT_TYPES
from app.models.body import Body
from app.models.component import Component
from app.models.guitar import Guitar
from app.modules.catalog.schemas import (
    validate_compatible_body_codes,
    validate_stage_requirements,
)
from app.modules.catalog_admin.errors import (
    CatalogBodyStageInUseError,
    CatalogCompatibilityInvalidError,
    CatalogIdentityConflictError,
)
from app.modules.catalog_admin.schemas import ResourceKind

CanonicalRecord = Guitar | Body | Component


class CompatibilitySnapshotChanged(RuntimeError):

    def __init__(self, canonical: Component) -> None:
        super().__init__("Component compatibility changed while acquiring publication locks.")
        self.canonical = canonical


@dataclass(slots=True)
class PublicationLocks:
    canonical: CanonicalRecord | None
    bodies: dict[str, Body | None]
    active_components: list[Component]


def _invalid_compatibility(*, field: str, reason: str, **details: object) -> None:
    payload: dict[str, object] = {"field": field, "reason": reason, **details}
    raise CatalogCompatibilityInvalidError(payload)  # type: ignore[arg-type]


def _safe_component_codes(component: Component) -> list[str]:
    try:
        return validate_compatible_body_codes(component.compatible_body_codes)
    except (TypeError, ValueError):
        _invalid_compatibility(
            field="compatible_body_codes",
            reason="invalid_persisted_compatibility",
            component_code=component.code,
        )


def _lock_body_by_code(db: Session, code: str) -> Body | None:
    return db.query(Body).filter(Body.code == code).populate_existing().with_for_update().first()


def _lock_canonical_by_id(
    db: Session,
    resource_kind: ResourceKind,
    canonical: CanonicalRecord | None,
) -> CanonicalRecord | None:
    if canonical is None:
        return None
    models: dict[ResourceKind, type[CanonicalRecord]] = {
        "guitar": Guitar,
        "body": Body,
        "component": Component,
    }
    model = models[resource_kind]
    if not isinstance(canonical, model):
        raise ValueError(f"canonical must be a {model.__name__}.")
    locked = (
        db.query(model)
        .filter(model.id == canonical.id)
        .populate_existing()
        .with_for_update()
        .first()
    )
    if locked is None:
        raise CatalogIdentityConflictError(
            {"resource": resource_kind, "field": "code", "reason": "canonical_identity_missing"}
        )
    return locked


def _active_referencing_components(db: Session, body_code: str) -> list[Component]:
    rows = (
        db.query(Component)
        .filter(
            Component.is_active.is_(True),
            cast(Component.compatible_body_codes, JSONB).contains([body_code]),
        )
        .order_by(Component.code.asc(), Component.id.asc())
        .populate_existing()
        .with_for_update()
        .all()
    )
    active: list[Component] = []
    for component in rows:
        codes = _safe_component_codes(component)
        if component.is_active is True and body_code in codes:
            active.append(component)
    return active


def lock_publication_inventory(
    db: Session,
    *,
    resource_kind: ResourceKind,
    canonical: CanonicalRecord | None,
    proposed: Mapping[str, object],
) -> PublicationLocks:

    if resource_kind == "body":
        locked_body = _lock_canonical_by_id(db, "body", canonical)
        body_code = locked_body.code if isinstance(locked_body, Body) else proposed.get("code")
        if type(body_code) is not str:
            raise ValueError("A published Body requires a canonical code.")
        bodies = {body_code: locked_body if isinstance(locked_body, Body) else None}
        components = _active_referencing_components(db, body_code)
        return PublicationLocks(locked_body, bodies, components)

    if resource_kind == "component":
        old_codes: list[str] = []
        if canonical is not None:
            if not isinstance(canonical, Component):
                raise ValueError("canonical must be a Component.")
            old_codes = _safe_component_codes(canonical)
        try:
            proposed_codes = validate_compatible_body_codes(
                proposed.get("compatible_body_codes", [])
            )
        except (TypeError, ValueError):
            _invalid_compatibility(
                field="compatible_body_codes",
                reason="invalid_proposed_compatibility",
            )

        bodies: dict[str, Body | None] = {}
        for code in sorted(set(old_codes) | set(proposed_codes)):
            bodies[code] = _lock_body_by_code(db, code)

        locked_component = _lock_canonical_by_id(db, "component", canonical)
        if isinstance(canonical, Component) and isinstance(locked_component, Component):
            if sorted(_safe_component_codes(locked_component)) != sorted(old_codes):
                raise CompatibilitySnapshotChanged(locked_component)
        return PublicationLocks(locked_component, bodies, [])

    if resource_kind == "guitar":
        return PublicationLocks(
            _lock_canonical_by_id(db, "guitar", canonical),
            {},
            [],
        )
    raise ValueError("resource_kind must be guitar, body, or component.")


def _stage_requirements(body: Body) -> dict[str, object]:
    try:
        parsed = validate_stage_requirements(body.stage_requirements)
    except (TypeError, ValueError):
        _invalid_compatibility(
            field="stage_requirements",
            reason="invalid_persisted_stage_requirements",
            body_code=body.code,
        )
    return {
        stage: getattr(requirement, "value", requirement) for stage, requirement in parsed.items()
    }


def _validate_component_compatibility(
    *,
    bodies: dict[str, Body | None],
    proposed: Mapping[str, object],
) -> None:
    component_type = proposed.get("type")
    if type(component_type) is not str or component_type not in CUSTOMIZER_COMPONENT_TYPES:
        _invalid_compatibility(field="type", reason="invalid_proposed_component_type")

    try:
        proposed_codes = validate_compatible_body_codes(proposed.get("compatible_body_codes", []))
    except (TypeError, ValueError):
        _invalid_compatibility(
            field="compatible_body_codes",
            reason="invalid_proposed_compatibility",
        )

    for body_code in proposed_codes:
        body = bodies.get(body_code)
        if body is None or body.is_active is not True:
            _invalid_compatibility(
                field="compatible_body_codes",
                reason="body_missing_or_inactive",
                body_code=body_code,
                component_type=component_type,
            )
        requirements = _stage_requirements(body)
        if component_type not in requirements:
            _invalid_compatibility(
                field="compatible_body_codes",
                reason="body_does_not_support_component_type",
                body_code=body_code,
                component_type=component_type,
            )


def _validate_body_stage_requirements(
    *,
    body: Body | None,
    active_components: list[Component],
    proposed: Mapping[str, object],
) -> None:
    if proposed.get("is_active") is not True:
        if body is not None and body.is_active is True:
            return
        if active_components:
            body_code = body.code if body is not None else proposed.get("code")
            raise CatalogCompatibilityInvalidError(
                {
                    "field": "is_active",
                    "reason": "inactive_body_has_active_references",
                    "body_code": body_code,
                    "components": [
                        {
                            "code": component.code,
                            "name": component.name,
                            "type": component.type,
                        }
                        for component in active_components
                    ],
                }
            )
        return
    requirements = proposed.get("stage_requirements")
    if type(requirements) is not dict:
        _invalid_compatibility(
            field="stage_requirements",
            reason="invalid_proposed_stage_requirements",
        )
    incompatible: list[dict[str, object]] = []
    body_code = body.code if body is not None else proposed.get("code")
    for component in active_components:
        component_type = component.type
        if type(component_type) is not str or component_type not in requirements:
            incompatible.append(
                {
                    "code": component.code,
                    "name": component.name,
                    "type": component_type if type(component_type) is str else "invalid",
                }
            )
    if incompatible:
        raise CatalogBodyStageInUseError(
            {
                "body_code": body_code,
                "components": incompatible,
            }
        )


def validate_publication_compatibility(
    db: Session,
    *,
    resource_kind: ResourceKind,
    canonical: CanonicalRecord | None,
    proposed: Mapping[str, object],
) -> None:

    locks = lock_publication_inventory(
        db,
        resource_kind=resource_kind,
        canonical=canonical,
        proposed=proposed,
    )
    if resource_kind == "component":
        _validate_component_compatibility(bodies=locks.bodies, proposed=proposed)
    elif resource_kind == "body":
        body = locks.canonical if isinstance(locks.canonical, Body) else None
        _validate_body_stage_requirements(
            body=body,
            active_components=locks.active_components,
            proposed=proposed,
        )
