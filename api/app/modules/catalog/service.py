from __future__ import annotations

from collections.abc import Callable
from typing import TypeVar

from pydantic import ValidationError
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session

from app.core.errors import (
    ConflictError,
    ResourceNotFoundError,
)
from app.database.session import rollback_safely
from app.modules.catalog_admin import gallery_service
from app.modules.catalog_admin.errors import CatalogIdentityConflictError, CatalogImageInvalidError
from app.modules.catalog_admin.gallery_values import asset_photo_id, legacy_photo_id
from app.repositories import (
    body_repo,
    catalog_media_repository,
    component_repo,
    guitar_gallery_repository,
    guitar_repo,
)

from .persistence import (
    ensure_body_not_in_use,
    persist_catalog_record,
)
from .schemas import (
    BODY_PATCH_NON_NULLABLE_FIELDS,
    COMPONENT_PATCH_NON_NULLABLE_FIELDS,
    GUITAR_PATCH_NON_NULLABLE_FIELDS,
    AdminBodyRead,
    AdminComponentRead,
    AdminGuitarRead,
    BodyCreate,
    BodyPatch,
    ComponentCreate,
    ComponentPage,
    ComponentPatch,
    GuitarCreate,
    GuitarPage,
    GuitarPatch,
    PublicBodyRead,
    PublicComponentRead,
    PublicGuitarDetailRead,
    PublicGuitarRead,
    validate_catalog_code,
)

WriteResult = TypeVar("WriteResult")


def _validate_pagination(page: int, page_size: int) -> None:
    if page < 1:
        raise ValueError("page must be greater than or equal to 1")
    if not 1 <= page_size <= 100:
        raise ValueError("page_size must be between 1 and 100")


def _run_write(
    db: Session,
    operation: Callable[[], WriteResult],
    *,
    details: dict[str, str],
) -> WriteResult:
    committed = False
    try:
        result = operation()
        db.commit()
        committed = True
        return result
    except IntegrityError as error:
        raise ConflictError(details) from error
    finally:
        if not committed:
            rollback_safely(db)


def _invalid_catalog_data(resource: str, error: ValidationError) -> None:
    raise ConflictError({"resource": resource, "reason": "invalid_persisted_data"}) from error


def _public_guitar_read(guitar: object) -> PublicGuitarRead:
    try:
        return PublicGuitarRead.from_orm(guitar)
    except ValidationError as error:
        _invalid_catalog_data("guitar", error)


def _admin_guitar_read(guitar: object) -> AdminGuitarRead:
    try:
        return AdminGuitarRead.from_orm(guitar)
    except ValidationError as error:
        _invalid_catalog_data("guitar", error)


def _public_body_read(body: object) -> PublicBodyRead:
    try:
        return PublicBodyRead.from_orm(body)
    except ValidationError as error:
        _invalid_catalog_data("body", error)


def _admin_body_read(body: object) -> AdminBodyRead:
    try:
        return AdminBodyRead.from_orm(body)
    except ValidationError as error:
        _invalid_catalog_data("body", error)


def _public_component_read(component: object) -> PublicComponentRead:
    try:
        return PublicComponentRead.from_orm(component)
    except ValidationError as error:
        _invalid_catalog_data("component", error)


def _admin_component_read(component: object) -> AdminComponentRead:
    try:
        return AdminComponentRead.from_orm(component)
    except ValidationError as error:
        _invalid_catalog_data("component", error)


def _patch_values(
    patch: BodyPatch | GuitarPatch | ComponentPatch,
    *,
    non_nullable_fields: frozenset[str],
) -> dict[str, object]:
    values = patch.dict(exclude_unset=True)
    if not values:
        raise ValueError("PATCH body must contain at least one field.")
    if "code" in values:
        raise ValueError("Catalog code is immutable.")
    for field_name in non_nullable_fields:
        if field_name in values and values[field_name] is None:
            raise ValueError(f"{field_name} cannot be null.")
    return values


def list_guitars(db: Session, *, page: int, page_size: int) -> GuitarPage:
    _validate_pagination(page, page_size)
    result = guitar_repo.list_public_guitars(
        db,
        page=page,
        page_size=page_size,
    )
    return GuitarPage(
        items=[_public_guitar_read(guitar) for guitar in result.items],
        page=page,
        page_size=page_size,
        total=result.total,
    )


def read_guitar(db: Session, *, guitar_code: str) -> PublicGuitarDetailRead:
    code = validate_catalog_code(guitar_code)
    guitar = guitar_repo.get_public_guitar_by_code(db, code=code)
    if guitar is None:
        raise ResourceNotFoundError("guitar")
    public_guitar = _public_guitar_read(guitar)
    try:
        return PublicGuitarDetailRead(
            **public_guitar.dict(),
            gallery=gallery_service.public_gallery_read(db, guitar),
        )
    except ValidationError as error:
        _invalid_catalog_data("guitar", error)


def _single_image_gallery_rows(
    db: Session,
    guitar: object,
    *,
    image_link: str | None,
    existing_rows: list[object],
) -> list[dict[str, object]]:
    guitar_id = guitar.id  # type: ignore[attr-defined]
    code = guitar.code  # type: ignore[attr-defined]
    alt_text = getattr(existing_rows[0], "alt_text", "") if existing_rows else ""
    if image_link is None:
        catalog_media_repository.remove_binding(db, "guitar", guitar_id)
        return []
    if type(image_link) is not str or not image_link:
        raise CatalogImageInvalidError({"field": "image_link", "reason": "invalid_legacy_url"})

    binding = catalog_media_repository.get_binding(
        db,
        "guitar",
        guitar_id,
        for_update=True,
    )
    if binding is not None and binding.public_url == image_link:
        asset = catalog_media_repository.get_asset(db, binding.asset_id, for_update=True)
        if asset is None or asset.ready is not True:
            raise CatalogIdentityConflictError(
                {"resource": "catalog_media_binding", "field": "asset_id", "reason": "asset_not_ready"}
            )
        photo_id = asset_photo_id(asset.id)
        return [
            {
                "photo_id": photo_id,
                "position": 0,
                "asset_id": asset.id,
                "legacy_url": None,
                "alt_text": alt_text,
                "is_cover": True,
            }
        ]

    catalog_media_repository.remove_binding(db, "guitar", guitar_id)
    photo_id = legacy_photo_id(code, image_link)
    return [
        {
            "photo_id": photo_id,
            "position": 0,
            "asset_id": None,
            "legacy_url": image_link,
            "alt_text": alt_text,
            "is_cover": True,
        }
    ]


def _read_legacy_gallery_for_mutation(db: Session, guitar: object) -> list[object] | None:
    if getattr(guitar, "is_custom", False) is True:
        return None
    guitar_id = guitar.id
    rows = guitar_gallery_repository.read_photos(db, guitar_id, for_update=True)
    gallery_service.require_legacy_cover_change(len(rows), changed=True)
    return rows


def _sync_legacy_gallery_image(
    db: Session,
    guitar: object,
    *,
    image_link: str | None,
    existing_rows: list[object],
) -> None:
    rows = _single_image_gallery_rows(
        db,
        guitar,
        image_link=image_link,
        existing_rows=existing_rows,
    )
    guitar_gallery_repository.replace_photos(db, guitar.id, rows)  # type: ignore[attr-defined]


def list_components(
    db: Session,
    *,
    page: int,
    page_size: int,
    component_type: str | None,
    body_code: str | None,
    subtype: str | None,
) -> ComponentPage:
    _validate_pagination(page, page_size)
    if body_code is not None:
        body_code = validate_catalog_code(body_code)
        if body_repo.get_public_body_by_code(db, code=body_code) is None:
            raise ResourceNotFoundError("body")
    result = component_repo.list_components(
        db,
        page=page,
        page_size=page_size,
        component_type=component_type,
        body_code=body_code,
        active_only=True,
        subtype=subtype,
    )
    return ComponentPage(
        items=[_public_component_read(component) for component in result.items],
        page=page,
        page_size=page_size,
        total=result.total,
    )


def read_component(db: Session, *, component_code: str) -> PublicComponentRead:
    code = validate_catalog_code(component_code)
    component = component_repo.get_public_component_by_code(db, code=code)
    if component is None:
        raise ResourceNotFoundError("component")
    return _public_component_read(component)


def create_body(db: Session, body: BodyCreate) -> AdminBodyRead:
    def operation() -> AdminBodyRead:
        created_body = persist_catalog_record(
            db,
            resource_kind="body",
            canonical=None,
            validated_data=body.dict(),
        )
        return _admin_body_read(created_body)

    return _run_write(db, operation, details={"field": "code"})


def update_body(
    db: Session,
    *,
    body_code: str,
    body: BodyPatch,
) -> AdminBodyRead:
    code = validate_catalog_code(body_code)
    current_body = body_repo.get_body_by_code(db, code=code, for_update=True)
    if current_body is None:
        raise ResourceNotFoundError("body")

    values = _patch_values(
        body,
        non_nullable_fields=frozenset(BODY_PATCH_NON_NULLABLE_FIELDS),
    )

    def operation() -> AdminBodyRead:
        updated_body = persist_catalog_record(
            db,
            resource_kind="body",
            canonical=current_body,
            validated_data=values,
        )
        return _admin_body_read(updated_body)

    return _run_write(db, operation, details={"field": "code"})


def deactivate_body(db: Session, *, body_code: str) -> None:
    code = validate_catalog_code(body_code)
    current_body = body_repo.get_body_by_code(db, code=code, for_update=True)
    if current_body is None:
        raise ResourceNotFoundError("body")
    ensure_body_not_in_use(db, body_id=current_body.id, code=code)
    deactivated = _run_write(
        db,
        lambda: body_repo.deactivate_body_by_code(db, code=code),
        details={"field": "code"},
    )
    if not deactivated:
        raise ResourceNotFoundError("body")


def create_guitar(db: Session, guitar: GuitarCreate) -> AdminGuitarRead:
    def operation() -> AdminGuitarRead:
        created_guitar = persist_catalog_record(
            db,
            resource_kind="guitar",
            canonical=None,
            validated_data=guitar.dict(),
        )
        if created_guitar.is_custom is not True and created_guitar.image_link is not None:
            gallery_rows = _read_legacy_gallery_for_mutation(db, created_guitar)
            if gallery_rows is not None:
                _sync_legacy_gallery_image(
                    db,
                    created_guitar,
                    image_link=created_guitar.image_link,
                    existing_rows=gallery_rows,
                )
        return _admin_guitar_read(created_guitar)

    return _run_write(db, operation, details={"field": "code"})


def update_guitar(
    db: Session,
    *,
    guitar_code: str,
    guitar: GuitarPatch,
) -> AdminGuitarRead:
    code = validate_catalog_code(guitar_code)
    current_guitar = guitar_repo.get_guitar_by_code(
        db,
        code=code,
        for_update=True,
    )
    if current_guitar is None:
        raise ResourceNotFoundError("guitar")

    values = _patch_values(
        guitar,
        non_nullable_fields=frozenset(GUITAR_PATCH_NON_NULLABLE_FIELDS),
    )

    def operation() -> AdminGuitarRead:
        gallery_rows = None
        if "image_link" in values and values["image_link"] != current_guitar.image_link:
            gallery_rows = _read_legacy_gallery_for_mutation(db, current_guitar)
        updated_guitar = persist_catalog_record(
            db,
            resource_kind="guitar",
            canonical=current_guitar,
            validated_data=values,
        )
        if gallery_rows is not None:
            _sync_legacy_gallery_image(
                db,
                updated_guitar,
                image_link=updated_guitar.image_link,
                existing_rows=gallery_rows,
            )
        return _admin_guitar_read(updated_guitar)

    return _run_write(db, operation, details={"field": "code"})


def deactivate_guitar(db: Session, *, guitar_code: str) -> None:
    code = validate_catalog_code(guitar_code)
    current_guitar = guitar_repo.get_guitar_by_code(
        db,
        code=code,
        for_update=True,
    )
    if current_guitar is None:
        raise ResourceNotFoundError("guitar")
    deactivated = _run_write(
        db,
        lambda: guitar_repo.deactivate_guitar_by_code(db, code=code),
        details={"field": "code"},
    )
    if not deactivated:
        raise ResourceNotFoundError("guitar")


def create_component(db: Session, component: ComponentCreate) -> AdminComponentRead:
    def operation() -> AdminComponentRead:
        created_component = persist_catalog_record(
            db,
            resource_kind="component",
            canonical=None,
            validated_data=component.dict(),
        )
        return _admin_component_read(created_component)

    return _run_write(db, operation, details={"field": "code"})


def update_component(
    db: Session,
    *,
    component_code: str,
    component: ComponentPatch,
) -> AdminComponentRead:
    code = validate_catalog_code(component_code)
    current_component = component_repo.get_component_by_code(db, code=code)
    if current_component is None:
        raise ResourceNotFoundError("component")

    values = _patch_values(
        component,
        non_nullable_fields=frozenset(COMPONENT_PATCH_NON_NULLABLE_FIELDS),
    )

    def operation() -> AdminComponentRead:
        updated_component = persist_catalog_record(
            db,
            resource_kind="component",
            canonical=current_component,
            validated_data=values,
        )
        return _admin_component_read(updated_component)

    return _run_write(db, operation, details={"field": "code"})


def deactivate_component(db: Session, *, component_code: str) -> None:
    code = validate_catalog_code(component_code)
    deactivated = _run_write(
        db,
        lambda: component_repo.deactivate_component_by_code(db, code=code),
        details={"field": "code"},
    )
    if not deactivated:
        raise ResourceNotFoundError("component")
