from __future__ import annotations

from uuid import UUID

from fastapi import APIRouter, Depends, Request, Response, status
from sqlalchemy.orm import Session
from starlette.concurrency import run_in_threadpool

from app.api.dependencies import require_catalog_manager, require_csrf
from app.core.errors import ResourceNotFoundError
from app.database.session import get_db
from app.models.user import User
from app.modules.catalog_admin import media_service
from app.modules.catalog_admin.errors import (
    CatalogImageInvalidError,
    CatalogImageTooLargeError,
    CatalogPayloadInvalidError,
    CatalogRequestTooLargeError,
)
from app.modules.catalog_admin.media_settings import ALLOWED_MIME_TYPES, MAX_IMAGE_BYTES
from app.modules.catalog_admin.request_body import (
    parse_revision_id,
    parse_strict_model,
    read_limited_body,
)
from app.modules.catalog_admin.schemas import AssetRead, MediaCapabilities, MediaUploadQuery

admin_media_router = APIRouter(tags=["admin-catalog"])
public_media_router = APIRouter(tags=["catalog"])
_INLINE_FILENAMES = {
    "image/jpeg": "catalog-image.jpg",
    "image/png": "catalog-image.png",
    "image/webp": "catalog-image.webp",
}


def _binary_response(image: bytes, mime_type: str) -> Response:
    filename = _INLINE_FILENAMES.get(mime_type)
    if filename is None:
        raise ResourceNotFoundError("catalog_media_asset")
    return Response(
        content=image,
        media_type=mime_type,
        headers={
            "Cache-Control": "no-store",
            "X-Content-Type-Options": "nosniff",
            "Content-Disposition": f'inline; filename="{filename}"',
        },
    )


def _parse_asset_id(value: str) -> UUID:
    try:
        return UUID(value)
    except (AttributeError, TypeError, ValueError):
        raise CatalogPayloadInvalidError(
            {
                "reason": "invalid_payload",
                "fields": [{"field": "asset_id", "rule": "type_error.uuid"}],
            }
        ) from None


def _upload_query_values(request: Request) -> MediaUploadQuery:
    pairs = request.query_params.multi_items()
    keys = [key for key, _value in pairs]
    if len(pairs) != len(set(keys)):
        field = "expected_version" if keys.count("expected_version") > 1 else "data"
        raise CatalogPayloadInvalidError(
            {
                "reason": "invalid_payload",
                "fields": [{"field": field, "rule": "value_error.duplicate"}],
            }
        )
    return parse_strict_model(MediaUploadQuery, dict(pairs))


def _declared_image_mime(request: Request) -> str:
    mime_type = request.headers.get("content-type", "").split(";", 1)[0].strip().lower()
    if mime_type not in ALLOWED_MIME_TYPES:
        raise CatalogImageInvalidError({"reason": "unsupported_mime_type"})
    return mime_type


def _reject_large_content_length(request: Request) -> None:
    raw_length = request.headers.get("content-length")
    if raw_length is None:
        return
    value = raw_length.strip()
    if not value or not value.isascii() or not value.isdigit():
        raise CatalogImageInvalidError({"reason": "invalid_content_length"})
    if len(value) > 20:
        raise CatalogImageTooLargeError({"reason": "image_too_large"})
    if int(value) > MAX_IMAGE_BYTES:
        raise CatalogImageTooLargeError({"reason": "image_too_large"})


async def _read_image_body(request: Request) -> bytes:
    try:
        return await read_limited_body(request, MAX_IMAGE_BYTES)
    except CatalogRequestTooLargeError:
        raise CatalogImageTooLargeError({"reason": "image_too_large"}) from None


@admin_media_router.get("/media/capabilities", response_model=MediaCapabilities)
def get_media_capabilities(
    response: Response,
    _admin: User = Depends(require_catalog_manager),
) -> MediaCapabilities:
    response.headers["Cache-Control"] = "no-store"
    return media_service.get_media_capabilities()


@admin_media_router.post(
    "/revisions/{revision_id}/image",
    response_model=AssetRead,
    status_code=status.HTTP_201_CREATED,
)
async def post_revision_image(
    revision_id: str,
    request: Request,
    _admin: User = Depends(require_catalog_manager),
    _csrf: None = Depends(require_csrf),
    db: Session = Depends(get_db),
) -> AssetRead:
    parsed_revision_id = parse_revision_id(revision_id)
    expected_version = _upload_query_values(request).expected_version
    declared_mime = _declared_image_mime(request)
    _reject_large_content_length(request)

    actor_id = await run_in_threadpool(
        media_service.validate_upload_target,
        db,
        _admin,
        parsed_revision_id,
        expected_version,
    )
    source_image = await _read_image_body(request)
    sanitized_image = await run_in_threadpool(
        media_service.sanitize_uploaded_image,
        source_image,
        declared_mime,
    )
    asset_id, object_key = media_service.new_private_object_identity(parsed_revision_id)
    await run_in_threadpool(media_service.put_private_image, object_key, sanitized_image)
    return await run_in_threadpool(
        media_service.persist_uploaded_asset,
        db,
        actor_id=actor_id,
        revision_id=parsed_revision_id,
        expected_version=expected_version,
        asset_id=asset_id,
        object_key=object_key,
        image=sanitized_image,
    )


@admin_media_router.get("/media/{asset_id}")
def get_admin_media_preview(
    asset_id: str,
    _admin: User = Depends(require_catalog_manager),
    db: Session = Depends(get_db),
) -> Response:
    image, mime_type = media_service.read_private_image(db, _parse_asset_id(asset_id))
    return _binary_response(image, mime_type)


@public_media_router.get("/media/{asset_id}")
def get_public_catalog_media(
    asset_id: str,
    db: Session = Depends(get_db),
) -> Response:
    image, mime_type = media_service.read_public_image(db, _parse_asset_id(asset_id))
    return _binary_response(image, mime_type)
