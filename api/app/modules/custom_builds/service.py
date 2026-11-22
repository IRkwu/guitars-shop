from __future__ import annotations

from collections.abc import Mapping, Sequence
from dataclasses import dataclass
from decimal import Decimal, InvalidOperation
from typing import Callable, TypeVar

from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session

from app.core.errors import (
    ApplicationError,
    ConflictError,
    CustomBuildInvalidTransitionError,
    CustomBuildNotEditableError,
    CustomBuildNotFoundError,
    CustomBuildPriceUnavailableError,
    CustomBuildSelectionError,
    ResourceNotFoundError,
    StaleCustomBuildError,
)
from app.database.session import rollback_safely
from app.domain.catalog import CustomizerRequirement
from app.domain.commerce import (
    CustomBuildStatus,
    InvalidStateTransition,
    validate_transition,
)
from app.domain.money import as_clp, to_clp_int
from app.models.body import Body
from app.models.component import Component
from app.models.custom_guitar import CustomGuitar
from app.modules.catalog.assembly_rules import V2_OPTIONS, enforce_assembly
from app.modules.catalog.schemas import validate_catalog_code
from app.repositories import body_repo, component_repo

from . import repository
from .schemas import (
    CustomBuildCreate,
    CustomBuildPage,
    CustomBuildPatch,
    CustomerCustomBuildRead,
    request_values,
)

WriteResult = TypeVar("WriteResult")


class _ConditionalUpdateMiss(Exception):
    pass


@dataclass(frozen=True, slots=True)
class ResolvedComponent:
    category: str
    component: Component
    unit_price: Decimal


@dataclass(frozen=True, slots=True)
class ResolvedBuild:
    body: Body
    components: tuple[ResolvedComponent, ...]
    total_price: Decimal

    @property
    def component_mapping(self) -> dict[str, str]:
        return {selection.category: selection.component.code for selection in self.components}


def _validate_pagination(page: int, page_size: int) -> None:
    if page < 1:
        raise ValueError("page must be greater than or equal to 1")
    if not 1 <= page_size <= 100:
        raise ValueError("page_size must be between 1 and 100")


def _run_write(
    session: Session,
    operation: Callable[[], WriteResult],
) -> WriteResult:
    committed = False
    try:
        result = operation()
        session.commit()
        committed = True
        return result
    except IntegrityError as error:
        raise ConflictError({"resource": "custom_build"}) from error
    finally:
        if not committed:
            rollback_safely(session)


def _catalog_price(value: object, *, catalog_code: str) -> Decimal:
    if value is None:
        raise CustomBuildPriceUnavailableError(catalog_code)
    try:
        return as_clp(str(value))
    except (InvalidOperation, TypeError, ValueError):
        raise CustomBuildPriceUnavailableError(catalog_code) from None


def calculate_price_preview(
    *,
    body: Body,
    components: Sequence[Component | ResolvedComponent],
) -> Decimal:

    prices = [_catalog_price(body.sale_price, catalog_code=body.code)]
    for item in components:
        component = item.component if isinstance(item, ResolvedComponent) else item
        prices.append(_catalog_price(component.sale_price, catalog_code=component.code))
    return as_clp(sum(prices, Decimal("0")))


def _validate_code_for_service(value: object, *, field: str) -> str:
    if not isinstance(value, str):
        raise CustomBuildSelectionError(
            code="custom_build_invalid_code",
            message=f"{field} must be a lowercase kebab-case catalog code.",
            details={"field": field},
        )
    try:
        return validate_catalog_code(value)
    except ValueError:
        raise CustomBuildSelectionError(
            code="custom_build_invalid_code",
            message=f"{field} must be a lowercase kebab-case catalog code.",
            details={"field": field},
        ) from None


def _duplicate_component_codes(components: Mapping[str, str]) -> None:
    codes = list(components.values())
    if len(codes) != len(set(codes)):
        raise CustomBuildSelectionError(
            code="duplicate_component_code",
            message="A custom build cannot select the same component code twice.",
        )


def resolve_build_selection(
    session: Session,
    *,
    body_code: str,
    components: Mapping[str, str],
    lock_body: bool = False,
) -> ResolvedBuild:

    validated_body_code = _validate_code_for_service(
        body_code,
        field="body_code",
    )
    if not isinstance(components, Mapping):
        raise CustomBuildSelectionError(
            code="custom_build_invalid_components",
            message="components must be a category-to-code mapping.",
        )

    validated_components: dict[str, str] = {}
    for category, component_code in components.items():
        if not isinstance(category, str) or not category or len(category) > 50:
            raise CustomBuildSelectionError(
                code="custom_build_invalid_component_category",
                message="Component categories must be non-empty strings.",
            )
        validated_components[category] = _validate_code_for_service(
            component_code,
            field=f"components.{category}",
        )
    body = body_repo.get_public_body_by_code(
        session,
        code=validated_body_code,
        for_update=lock_body,
    )
    if body is None:
        raise ResourceNotFoundError("body")
    if body.stock is None or body.stock <= 0:
        raise CustomBuildSelectionError(
            code="custom_build_body_unavailable",
            message="The selected body is not in stock.",
            details={"body_code": validated_body_code},
        )

    requirements = body.stage_requirements
    applicable = set(requirements)
    required = {
        category
        for category, requirement in requirements.items()
        if requirement == CustomizerRequirement.REQUIRED.value
    }
    supplied = set(validated_components)
    missing = sorted(required - supplied)
    not_applicable = sorted(supplied - applicable)

    _duplicate_component_codes(validated_components)
    enforce_assembly(validated_body_code, validated_components, complete=False)

    resolved_components: list[ResolvedComponent] = []
    for category, component_code in validated_components.items():
        if category not in applicable:
            continue
        component = component_repo.get_public_component_by_code(
            session,
            code=component_code,
        )
        if component is None:
            raise ResourceNotFoundError("component")
        if component.stock is None or component.stock <= 0:
            raise CustomBuildSelectionError(
                code="custom_build_component_unavailable",
                message="The selected component is not in stock.",
                details={
                    "category": category,
                    "component_code": component_code,
                },
            )
        if component.type != category:
            raise CustomBuildSelectionError(
                code="custom_build_component_type_mismatch",
                message="The component category does not match the catalog type.",
                details={
                    "category": category,
                    "component_code": component_code,
                },
            )
        compatible_body_codes = component.compatible_body_codes
        if not isinstance(compatible_body_codes, list):
            raise CustomBuildSelectionError(
                code="custom_build_component_incompatible",
                message="The component compatibility metadata is invalid.",
                details={"component_code": component_code},
            )
        if validated_body_code not in compatible_body_codes:
            raise CustomBuildSelectionError(
                code="custom_build_component_incompatible",
                message="The selected component is not compatible with the selected body.",
                details={
                    "category": category,
                    "component_code": component_code,
                    "body_code": validated_body_code,
                },
            )
        resolved_components.append(
            ResolvedComponent(
                category=category,
                component=component,
                unit_price=_catalog_price(
                    component.sale_price,
                    catalog_code=component_code,
                ),
            )
        )

    if missing and validated_body_code not in V2_OPTIONS:
        raise CustomBuildSelectionError(
            code="custom_build_missing_required_categories",
            message="Required customizer categories are missing.",
            details={"categories": missing},
        )
    if not_applicable:
        raise CustomBuildSelectionError(
            code="custom_build_not_applicable_categories",
            message="Selections were supplied for not-applicable categories.",
            details={"categories": not_applicable},
        )

    return ResolvedBuild(
        body=body,
        components=tuple(resolved_components),
        total_price=calculate_price_preview(
            body=body,
            components=resolved_components,
        ),
    )


def _status(value: object) -> CustomBuildStatus:
    try:
        return value if isinstance(value, CustomBuildStatus) else CustomBuildStatus(str(value))
    except ValueError:
        raise CustomBuildInvalidTransitionError(str(value), "archived") from None


def _stored_component_mapping(build: CustomGuitar) -> dict[str, str]:
    mapping: dict[str, str] = {}
    for detail in build.component_details:
        component = detail.component
        if component is None or not component.code or not component.type:
            raise ResourceNotFoundError("component")
        if component.type in mapping and mapping[component.type] != component.code:
            raise CustomBuildSelectionError(
                code="custom_build_duplicate_component_category",
                message="Stored custom build components contain duplicate categories.",
            )
        mapping[component.type] = component.code
    return mapping


def _read_from_resolution(
    build: CustomGuitar,
    *,
    resolved: ResolvedBuild,
    display_name: str | None,
    revision: int,
    status: CustomBuildStatus,
) -> CustomerCustomBuildRead:
    return CustomerCustomBuildRead(
        build_id=build.id,
        body_code=resolved.body.code,
        components=resolved.component_mapping,
        display_name=display_name,
        total_price=to_clp_int(resolved.total_price),
        status=status,
        revision=revision,
        created_at=build.created_at,
        updated_at=build.updated_at,
    )


def _read_from_persisted_build(build: CustomGuitar) -> CustomerCustomBuildRead:
    if build.body is None or not build.body.code:
        raise ResourceNotFoundError("body")

    prices = [_catalog_price(build.body.sale_price, catalog_code=build.body.code)]
    mapping: dict[str, str] = {}
    for detail in build.component_details:
        component = detail.component
        if component is None or not component.code or not component.type:
            raise ResourceNotFoundError("component")
        if component.type in mapping and mapping[component.type] != component.code:
            raise CustomBuildSelectionError(
                code="custom_build_duplicate_component_category",
                message="Stored custom build components contain duplicate categories.",
            )
        mapping[component.type] = component.code
        prices.append(_catalog_price(component.sale_price, catalog_code=component.code))

    return CustomerCustomBuildRead(
        build_id=build.id,
        body_code=build.body.code,
        components=mapping,
        display_name=build.display_name,
        total_price=to_clp_int(as_clp(sum(prices, Decimal("0")))),
        status=_status(build.status),
        revision=build.revision,
        created_at=build.created_at,
        updated_at=build.updated_at,
    )


def _build_write_selections(resolved: ResolvedBuild) -> list[tuple[int, Decimal]]:
    return [(selection.component.id, selection.unit_price) for selection in resolved.components]


def _create_build_with_response(
    session: Session,
    *,
    owner_id: int,
    request: CustomBuildCreate,
) -> CustomerCustomBuildRead:

    def operation() -> CustomerCustomBuildRead:
        resolved = resolve_build_selection(
            session,
            body_code=request.body_code,
            components=request.components,
            lock_body=True,
        )
        build = repository.create_custom_build(
            session,
            owner_id=owner_id,
            body_id=resolved.body.id,
            display_name=request.display_name,
            total_price=resolved.total_price,
            status=CustomBuildStatus.DRAFT.value,
            revision=1,
        )
        session.refresh(build)
        repository.replace_component_details(
            session,
            build_id=build.id,
            selections=_build_write_selections(resolved),
        )
        fresh_build = repository.get_custom_build_for_owner(
            session,
            owner_id=owner_id,
            build_id=build.id,
        )
        if fresh_build is None:
            raise CustomBuildNotFoundError()
        return _read_from_persisted_build(fresh_build)

    return _run_write(session, operation)


def create_build(
    session: Session,
    *,
    owner_id: int,
    request: CustomBuildCreate,
) -> CustomerCustomBuildRead:
    return _create_build_with_response(
        session,
        owner_id=owner_id,
        request=request,
    )


def list_builds(
    session: Session,
    *,
    owner_id: int,
    page: int,
    page_size: int,
    drafts_only: bool = False,
) -> CustomBuildPage:
    _validate_pagination(page, page_size)
    result = repository.list_custom_builds_for_owner(
        session,
        owner_id=owner_id,
        page=page,
        page_size=page_size,
        drafts_only=drafts_only,
    )
    return CustomBuildPage(
        items=[_read_from_persisted_build(build) for build in result.items],
        page=page,
        page_size=page_size,
        total=result.total,
    )


def get_build(
    session: Session,
    *,
    owner_id: int,
    build_id: int,
) -> CustomerCustomBuildRead:
    build = repository.get_custom_build_for_owner(
        session,
        owner_id=owner_id,
        build_id=build_id,
    )
    if build is None:
        raise CustomBuildNotFoundError()
    return _read_from_persisted_build(build)


def _raise_update_miss(
    session: Session,
    *,
    owner_id: int,
    build_id: int,
    expected_revision: int,
) -> None:
    current = repository.get_custom_build_for_owner(
        session,
        owner_id=owner_id,
        build_id=build_id,
        for_update=True,
    )
    if current is None:
        raise CustomBuildNotFoundError()
    if current.revision != expected_revision:
        raise StaleCustomBuildError(expected_revision, current.revision)
    if _status(current.status) is not CustomBuildStatus.DRAFT:
        raise CustomBuildNotEditableError(_status(current.status).value)
    raise ConflictError({"resource": "custom_build"})


def update_build(
    session: Session,
    *,
    owner_id: int,
    build_id: int,
    request: CustomBuildPatch,
) -> CustomerCustomBuildRead:
    values = request_values(request)
    expected_revision = values.pop("revision")

    def operation() -> CustomerCustomBuildRead:
        current = repository.get_custom_build_for_owner(
            session,
            owner_id=owner_id,
            build_id=build_id,
            for_update=True,
        )
        if current is None:
            raise CustomBuildNotFoundError()

        current_status = _status(current.status)
        if current_status is not CustomBuildStatus.DRAFT:
            raise CustomBuildNotEditableError(current_status.value)
        if current.revision != expected_revision:
            raise StaleCustomBuildError(expected_revision, current.revision)
        if current.body is None or not current.body.code:
            raise ResourceNotFoundError("body")

        body_code = values.get("body_code", current.body.code)
        component_mapping = values.get(
            "components",
            _stored_component_mapping(current),
        )
        resolved = resolve_build_selection(
            session,
            body_code=body_code,
            components=component_mapping,
            lock_body=True,
        )
        display_name = values.get("display_name", current.display_name)
        updated = repository.update_custom_build_if_revision(
            session,
            owner_id=owner_id,
            build_id=build_id,
            expected_revision=expected_revision,
            expected_status=CustomBuildStatus.DRAFT.value,
            values={
                "body_id": resolved.body.id,
                "display_name": display_name,
                "total_price": resolved.total_price,
                "status": CustomBuildStatus.DRAFT.value,
            },
        )
        if updated is None:
            raise _ConditionalUpdateMiss()
        repository.replace_component_details(
            session,
            build_id=build_id,
            selections=_build_write_selections(resolved),
        )
        return _read_from_resolution(
            updated,
            resolved=resolved,
            display_name=display_name,
            revision=updated.revision,
            status=_status(updated.status),
        )

    try:
        return _run_write(session, operation)
    except _ConditionalUpdateMiss:
        try:
            _run_write(
                session,
                lambda: _raise_update_miss(
                    session,
                    owner_id=owner_id,
                    build_id=build_id,
                    expected_revision=expected_revision,
                ),
            )
        except ApplicationError:
            raise
        raise AssertionError("unreachable") from None


def archive_build(
    session: Session,
    *,
    owner_id: int,
    build_id: int,
) -> None:
    def operation() -> None:
        current = repository.get_custom_build_for_owner(
            session,
            owner_id=owner_id,
            build_id=build_id,
            for_update=True,
        )
        if current is None:
            raise CustomBuildNotFoundError()

        current_status = _status(current.status)
        target_status = CustomBuildStatus.ARCHIVED
        try:
            validate_transition(current_status, target_status)
        except InvalidStateTransition:
            raise CustomBuildInvalidTransitionError(
                current_status.value,
                target_status.value,
            ) from None

        archived = repository.archive_custom_build_for_owner(
            session,
            owner_id=owner_id,
            build_id=build_id,
            expected_revision=current.revision,
            expected_status=current_status.value,
            status=target_status.value,
        )
        if archived is None:
            raise CustomBuildNotFoundError()
        if (
            _status(archived.status) is not target_status
            or archived.revision != current.revision + 1
        ):
            raise ConflictError({"resource": "custom_build"})

    _run_write(session, operation)
