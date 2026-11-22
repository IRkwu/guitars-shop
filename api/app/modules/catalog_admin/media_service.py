from __future__ import annotations

from dataclasses import dataclass, field
from uuid import UUID, uuid4

from sqlalchemy.orm import Session

from app.core.errors import ResourceNotFoundError
from app.database.session import rollback_safely
from app.models.catalog_media_asset import CatalogMediaAsset
from app.models.catalog_revision import CatalogRevision
from app.models.user import User
from app.modules.catalog_admin.errors import (
    CatalogImageTooLargeError,
    CatalogMediaUnavailableError,
    CatalogRevisionClosedError,
    CatalogRevisionStaleError,
)
from app.modules.catalog_admin.image_validation import SanitizedImage, sanitize_image
from app.modules.catalog_admin.media_settings import (
    ALLOWED_MIME_TYPES,
    MAX_IMAGE_BYTES,
)
from app.modules.catalog_admin.media_settings import media_capabilities as build_media_capabilities
from app.modules.catalog_admin.schemas import AssetRead, MediaCapabilities
from app.modules.catalog_admin.storage import CatalogMediaStorage, create_catalog_media_storage
from app.modules.catalog_admin.transactions import run_revision_transaction
from app.repositories import catalog_media_repository, catalog_revision_repository


@dataclass(frozen=True, slots=True)
class _StoredImageMetadata:
    object_key: str = field(repr=False)
    mime_type: str
    byte_size: int


def get_media_capabilities() -> MediaCapabilities:

    from app.core.config import get_settings

    return MediaCapabilities.parse_obj(build_media_capabilities(get_settings()))


def _media_storage() -> CatalogMediaStorage:
    from app.core.config import get_settings

    return create_catalog_media_storage(get_settings())


def _actor_id(actor: User) -> int:
    actor_id = getattr(actor, "id", None)
    if type(actor_id) is not int or actor_id < 1:
        raise ValueError("actor must be a persisted user.")
    return actor_id


def _require_upload_revision(
    db: Session,
    *,
    revision_id: UUID,
    expected_version: int,
) -> CatalogRevision:
    revision = catalog_revision_repository.get_revision(db, revision_id, for_update=True)
    if revision is None:
        raise ResourceNotFoundError("catalog_revision")
    if revision.status != "open":
        raise CatalogRevisionClosedError(
            {
                "status": revision.status,
                "latest_revision_version": revision.version,
            }
        )
    if type(expected_version) is not int or expected_version < 1:
        raise ValueError("expected_version must be a positive integer.")
    if revision.version != expected_version:
        raise CatalogRevisionStaleError({"latest_revision_version": revision.version})
    return revision


def validate_upload_target(
    db: Session,
    actor: User,
    revision_id: UUID,
    expected_version: int,
) -> int:

    actor_id = _actor_id(actor)

    def operation() -> int:
        _require_upload_revision(
            db,
            revision_id=revision_id,
            expected_version=expected_version,
        )
        return actor_id

    return run_revision_transaction(db, operation)


def sanitize_uploaded_image(data: bytes, declared_mime: str) -> SanitizedImage:
    return sanitize_image(data, declared_mime)


def new_private_object_identity(revision_id: UUID) -> tuple[UUID, str]:
    asset_id = uuid4()
    object_key = f"catalog/{revision_id}/{asset_id}.webp"
    return asset_id, object_key


def put_private_image(object_key: str, image: SanitizedImage) -> None:
    _media_storage().put_image(object_key, image.data, image.mime_type)


def _asset_read(asset: CatalogMediaAsset) -> AssetRead:
    return AssetRead(
        id=asset.id,
        revision_id=asset.revision_id,
        mime_type=asset.mime_type,
        byte_size=asset.byte_size,
        width=asset.width,
        height=asset.height,
        preview_path=f"/api/v1/admin/catalog/media/{asset.id}",
    )


def persist_uploaded_asset(
    db: Session,
    *,
    actor_id: int,
    revision_id: UUID,
    expected_version: int,
    asset_id: UUID,
    object_key: str,
    image: SanitizedImage,
) -> AssetRead:

    def operation() -> AssetRead:
        revision = _require_upload_revision(
            db,
            revision_id=revision_id,
            expected_version=expected_version,
        )
        asset = catalog_media_repository.insert_asset(
            db,
            {
                "id": asset_id,
                "revision_id": revision.id,
                "object_key": object_key,
                "mime_type": image.mime_type,
                "byte_size": len(image.data),
                "width": image.width,
                "height": image.height,
                "ready": True,
                "created_by": actor_id,
            },
        )
        catalog_revision_repository.append_revision_event(
            db,
            {
                "revision_id": revision.id,
                "actor_id": actor_id,
                "event_kind": "image_uploaded",
                "revision_version": revision.version,
            },
        )
        return _asset_read(asset)

    return run_revision_transaction(db, operation)


def _stored_image_metadata(asset: CatalogMediaAsset) -> _StoredImageMetadata:
    object_key = asset.object_key
    mime_type = asset.mime_type
    byte_size = asset.byte_size
    if (
        type(object_key) is not str
        or not object_key.strip()
        or type(mime_type) is not str
        or mime_type not in ALLOWED_MIME_TYPES
        or type(byte_size) is not int
        or not 1 <= byte_size <= MAX_IMAGE_BYTES
    ):
        raise CatalogMediaUnavailableError({"reason": "invalid_asset_metadata"})
    return _StoredImageMetadata(object_key, mime_type, byte_size)


def _load_private_metadata(db: Session, asset_id: UUID) -> _StoredImageMetadata:
    try:
        asset = catalog_media_repository.get_asset(db, asset_id)
        if asset is None or asset.ready is not True:
            raise ResourceNotFoundError("catalog_media_asset")
        metadata = _stored_image_metadata(asset)
    except BaseException:
        rollback_safely(db)
        raise
    db.rollback()
    return metadata


def _load_public_metadata(db: Session, asset_id: UUID) -> _StoredImageMetadata:
    try:
        asset = catalog_media_repository.get_public_ready_asset(db, asset_id)
        if asset is None:
            raise ResourceNotFoundError("catalog_media_asset")
        metadata = _stored_image_metadata(asset)
    except BaseException:
        rollback_safely(db)
        raise
    db.rollback()
    return metadata


def _read_image(metadata: _StoredImageMetadata) -> tuple[bytes, str]:
    try:
        data = _media_storage().get_image(metadata.object_key, MAX_IMAGE_BYTES)
    except CatalogImageTooLargeError:
        raise CatalogMediaUnavailableError({"reason": "stored_asset_invalid"}) from None
    if type(data) is not bytes or len(data) != metadata.byte_size:
        raise CatalogMediaUnavailableError({"reason": "stored_asset_invalid"})
    return data, metadata.mime_type


def read_private_image(db: Session, asset_id: UUID) -> tuple[bytes, str]:

    return _read_image(_load_private_metadata(db, asset_id))


def read_public_image(db: Session, asset_id: UUID) -> tuple[bytes, str]:

    return _read_image(_load_public_metadata(db, asset_id))
