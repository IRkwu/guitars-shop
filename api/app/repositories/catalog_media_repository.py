from __future__ import annotations

from collections.abc import Mapping
from uuid import UUID

from sqlalchemy import and_, func, or_
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session

from app.core.integrity import is_expected_unique_violation
from app.models.body import Body
from app.models.catalog_media_asset import CatalogMediaAsset
from app.models.catalog_media_binding import CatalogMediaBinding
from app.models.component import Component
from app.models.guitar import Guitar
from app.models.guitar_gallery_photo import GuitarGalleryPhoto
from app.modules.catalog_admin.errors import CatalogIdentityConflictError

_BINDING_ID_COLUMNS = {
    "guitar": "guitar_id",
    "body": "body_id",
    "component": "component_id",
}


def _is_expected_unique_violation(
    error: IntegrityError,
    *,
    constraint_name: str,
    table_name: str,
    columns: tuple[str, ...],
) -> bool:
    return is_expected_unique_violation(
        error,
        constraint_name=constraint_name,
        table_name=table_name,
        sqlite_columns=columns,
    )


def get_asset(
    db: Session,
    asset_id: UUID,
    for_update: bool = False,
) -> CatalogMediaAsset | None:
    query = db.query(CatalogMediaAsset).filter(CatalogMediaAsset.id == asset_id).populate_existing()
    if for_update:
        query = query.with_for_update()
    return query.first()


def get_public_ready_asset(db: Session, asset_id: UUID) -> CatalogMediaAsset | None:

    public_resource_matches = or_(
        and_(
            CatalogMediaBinding.resource_kind == "guitar",
            Guitar.id.is_not(None),
            Guitar.is_active.is_(True),
            Guitar.is_custom.is_(False),
            Guitar.image_link == CatalogMediaBinding.public_url,
        ),
        and_(
            CatalogMediaBinding.resource_kind == "body",
            Body.id.is_not(None),
            Body.is_active.is_(True),
            Body.image_link == CatalogMediaBinding.public_url,
        ),
        and_(
            CatalogMediaBinding.resource_kind == "component",
            Component.id.is_not(None),
            Component.is_active.is_(True),
            Component.image_link == CatalogMediaBinding.public_url,
        ),
    )
    cover_asset = (
        db.query(CatalogMediaAsset)
        .join(CatalogMediaBinding, CatalogMediaBinding.asset_id == CatalogMediaAsset.id)
        .outerjoin(Guitar, CatalogMediaBinding.guitar_id == Guitar.id)
        .outerjoin(Body, CatalogMediaBinding.body_id == Body.id)
        .outerjoin(Component, CatalogMediaBinding.component_id == Component.id)
        .filter(
            CatalogMediaAsset.id == asset_id,
            CatalogMediaAsset.ready.is_(True),
            public_resource_matches,
        )
        .populate_existing()
        .first()
    )
    if cover_asset is not None:
        return cover_asset

    return (
        db.query(CatalogMediaAsset)
        .join(GuitarGalleryPhoto, GuitarGalleryPhoto.asset_id == CatalogMediaAsset.id)
        .join(Guitar, Guitar.id == GuitarGalleryPhoto.guitar_id)
        .filter(
            CatalogMediaAsset.id == asset_id,
            CatalogMediaAsset.ready.is_(True),
            GuitarGalleryPhoto.asset_id == asset_id,
            Guitar.is_active.is_(True),
            Guitar.is_custom.is_(False),
        )
        .populate_existing()
        .first()
    )


def get_binding(
    db: Session,
    kind: str,
    canonical_id: int,
    for_update: bool = False,
) -> CatalogMediaBinding | None:
    id_column_name = _BINDING_ID_COLUMNS.get(kind)
    if id_column_name is None:
        raise ValueError("kind must be guitar, body, or component.")
    id_column = getattr(CatalogMediaBinding, id_column_name)
    query = (
        db.query(CatalogMediaBinding)
        .filter(
            CatalogMediaBinding.resource_kind == kind,
            id_column == canonical_id,
        )
        .populate_existing()
    )
    if for_update:
        query = query.with_for_update()
    return query.first()


def insert_asset(
    db: Session,
    values: Mapping[str, object],
) -> CatalogMediaAsset:
    asset = CatalogMediaAsset(**dict(values))
    db.add(asset)
    try:
        db.flush()
    except IntegrityError as error:
        if _is_expected_unique_violation(
            error,
            constraint_name="pk_catalog_media_assets",
            table_name="catalog_media_assets",
            columns=("id",),
        ) or _is_expected_unique_violation(
            error,
            constraint_name="uq_catalog_media_assets_object_key",
            table_name="catalog_media_assets",
            columns=("object_key",),
        ):
            raise CatalogIdentityConflictError({"resource": "catalog_media_asset"}) from error
        raise
    return asset


def upsert_binding(
    db: Session,
    kind: str,
    canonical_id: int,
    asset_id: UUID,
    public_url: str,
) -> CatalogMediaBinding:
    id_column_name = _BINDING_ID_COLUMNS.get(kind)
    if id_column_name is None:
        raise ValueError("kind must be guitar, body, or component.")
    id_column = getattr(CatalogMediaBinding, id_column_name)
    binding = (
        db.query(CatalogMediaBinding)
        .filter(id_column == canonical_id)
        .populate_existing()
        .with_for_update()
        .first()
    )
    if binding is None:
        binding = CatalogMediaBinding(
            resource_kind=kind,
            **{id_column_name: canonical_id},
            asset_id=asset_id,
            public_url=public_url,
        )
        db.add(binding)
    else:
        binding.resource_kind = kind
        binding.asset_id = asset_id
        binding.public_url = public_url
        binding.updated_at = func.now()

    constraint_name = f"uq_catalog_media_bindings_{id_column_name}"
    try:
        db.flush()
    except IntegrityError as error:
        if _is_expected_unique_violation(
            error,
            constraint_name=constraint_name,
            table_name="catalog_media_bindings",
            columns=(id_column_name,),
        ):
            raise CatalogIdentityConflictError({"resource": "catalog_media_binding"}) from error
        raise
    return binding


def remove_binding(db: Session, kind: str, canonical_id: int) -> None:
    id_column_name = _BINDING_ID_COLUMNS.get(kind)
    if id_column_name is None:
        raise ValueError("kind must be guitar, body, or component.")
    id_column = getattr(CatalogMediaBinding, id_column_name)
    binding = (
        db.query(CatalogMediaBinding)
        .filter(id_column == canonical_id)
        .populate_existing()
        .with_for_update()
        .first()
    )
    if binding is None:
        return
    db.delete(binding)
    db.flush()
