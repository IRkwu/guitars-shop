from __future__ import annotations

from pydantic import ValidationError
from sqlalchemy.orm import Session

from app.core.errors import ConflictError
from app.domain.catalog import (
    CUSTOMIZER_COMPONENT_TYPES,
    CUSTOMIZER_STAGE_ORDER,
    CustomizerRequirement,
)
from app.repositories import body_repo, component_repo

from .assembly_rules import V2_OPTIONS, assembly_options_payload, supports_body_directly
from .schemas import AssemblyOptionsRead, CustomizerCatalogRead, PublicBodyRead, PublicComponentRead

_V2_COMPONENT_CODES = frozenset(
    code for stages in V2_OPTIONS.values() for codes in stages.values() for code in codes
)


def _invalid_catalog_data(resource: str, error: Exception) -> None:
    raise ConflictError({"resource": resource, "reason": "invalid_persisted_data"}) from error


def _public_body_read(body: object) -> PublicBodyRead:
    try:
        return PublicBodyRead.from_orm(body)
    except ValidationError as error:
        _invalid_catalog_data("body", error)


def _public_component_read(component: object) -> PublicComponentRead:
    try:
        component_type = getattr(component, "type", None)
        if component_type not in CUSTOMIZER_COMPONENT_TYPES:
            raise ValueError("The persisted component type is not in the customizer vocabulary.")
        return PublicComponentRead.from_orm(component)
    except (TypeError, ValueError, ValidationError) as error:
        _invalid_catalog_data("component", error)


def _list_active_components(db: Session) -> list[object]:
    page = 1
    components: list[object] = []
    while True:
        result = component_repo.list_components(
            db,
            page=page,
            page_size=100,
            active_only=True,
        )
        components.extend(result.items)
        if not result.items or len(components) >= result.total:
            return components
        page += 1


def _assembly_options_if_ready(
    bodies: dict[str, PublicBodyRead],
    components: dict[str, PublicComponentRead],
) -> AssemblyOptionsRead | None:
    if not V2_OPTIONS.keys() <= bodies.keys():
        return None

    expected_components: dict[str, str] = {}
    expected_compatibility: dict[str, set[str]] = {}
    for body_code, stages in V2_OPTIONS.items():
        expected_stages = dict.fromkeys(stages, CustomizerRequirement.REQUIRED)
        if bodies[body_code].stage_requirements != expected_stages:
            return None
        for category, codes in stages.items():
            for code in codes:
                expected_components[code] = category
                supported_bodies = expected_compatibility.setdefault(code, set())
                if supports_body_directly(body_code, category, code):
                    supported_bodies.add(body_code)

    for code, category in expected_components.items():
        component = components.get(code)
        if component is None or component.type != category or not component.is_active:
            return None
        if component.stock < 0:
            return None
        compatibility = set(component.compatible_body_codes) & V2_OPTIONS.keys()
        if compatibility != expected_compatibility[code]:
            return None

    return AssemblyOptionsRead.parse_obj(assembly_options_payload())


def read_customizer_catalog(db: Session) -> CustomizerCatalogRead:
    body_reads = [(body, _public_body_read(body)) for body in body_repo.list_public_bodies(db)]
    body_reads.sort(
        key=lambda item: (
            item[1].code,
            getattr(item[0], "id", 0),
        )
    )

    component_reads = []
    for component in _list_active_components(db):
        component_reads.append(
            (
                component,
                _public_component_read(component),
            )
        )
    component_reads.sort(
        key=lambda item: (
            item[1].type,
            item[1].code,
            getattr(item[0], "id", 0),
        )
    )

    bodies = {body_read.code: body_read for _, body_read in body_reads}
    assembly_options = _assembly_options_if_ready(
        bodies,
        {component.code: component for _, component in component_reads},
    )
    if assembly_options is None:
        bodies = {code: body for code, body in bodies.items() if code not in V2_OPTIONS}

    components = []
    for _, component in component_reads:
        compatible_codes = [code for code in component.compatible_body_codes if code in bodies]
        uses_v2 = component.code in _V2_COMPONENT_CODES or not V2_OPTIONS.keys().isdisjoint(
            component.compatible_body_codes
        )
        if assembly_options is None and uses_v2 and not compatible_codes:
            continue
        components.append(component.copy(update={"compatible_body_codes": compatible_codes}))

    catalog = CustomizerCatalogRead(
        stage_order=list(CUSTOMIZER_STAGE_ORDER),
        bodies=[body_read for _, body_read in body_reads if body_read.code in bodies],
        components=components,
    )
    if assembly_options is not None:
        return catalog.copy(update={"assembly_options": assembly_options})
    return catalog
