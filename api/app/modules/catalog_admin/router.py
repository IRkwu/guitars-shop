from __future__ import annotations

from fastapi import APIRouter, Depends, Request, Response, status
from sqlalchemy.orm import Session
from starlette.concurrency import run_in_threadpool

from app.api.dependencies import require_catalog_manager, require_csrf
from app.database.session import get_db
from app.models.user import User
from app.modules.catalog_admin import availability_service, publication_service, revision_service
from app.modules.catalog_admin import media_router as catalog_media_router
from app.modules.catalog_admin.errors import CatalogPayloadInvalidError
from app.modules.catalog_admin.gallery_projection import project_gallery_fields
from app.modules.catalog_admin.inventory_service import (
    list_body_options,
    list_inventory,
    read_resource_detail,
)
from app.modules.catalog_admin.request_body import (
    parse_catalog_code,
    parse_resource_kind,
    parse_revision_id,
    parse_strict_model,
    read_json_model,
)
from app.modules.catalog_admin.schemas import (
    AvailabilityRequest,
    BodyOptionPage,
    BodyOptionsQuery,
    CreateRevision,
    DiscardRevision,
    GalleryRevisionRead,
    InventoryPage,
    InventoryQuery,
    OpenRevisionRequest,
    PublicationRead,
    PublishRevision,
    RebaseRevision,
    ResourceGalleryDetail,
    RestoreRevision,
    RevisionRead,
    SaveRevision,
)

router = APIRouter(tags=["admin-catalog"])
router.include_router(catalog_media_router.admin_media_router)


def _query_values(request: Request) -> dict[str, str]:
    pairs = request.query_params.multi_items()
    if len(pairs) != len({key for key, _ in pairs}):
        raise CatalogPayloadInvalidError(
            {
                "reason": "invalid_payload",
                "fields": [{"field": "data", "rule": "value_error.duplicate"}],
            }
        )
    return dict(pairs)


def _no_store(response: Response) -> None:
    response.headers["Cache-Control"] = "no-store"


def _revision_response(value: RevisionRead, *, include_gallery: bool) -> dict[str, object]:
    gallery_is_projected = include_gallery or "gallery_available" in value.__fields_set__
    return project_gallery_fields(
        value.dict(exclude_unset=True),
        include_gallery=gallery_is_projected,
    )


@router.get("/inventory", response_model=InventoryPage)
def get_inventory(
    request: Request,
    response: Response,
    _admin: User = Depends(require_catalog_manager),
    db: Session = Depends(get_db),
) -> InventoryPage:
    _no_store(response)
    query = parse_strict_model(InventoryQuery, _query_values(request))
    return list_inventory(db, query)


@router.get(
    "/inventory/{resource_kind}/{code}",
    response_model=ResourceGalleryDetail,
    response_model_exclude_unset=True,
)
def get_resource_detail(
    resource_kind: str,
    code: str,
    response: Response,
    include_gallery: bool = False,
    _admin: User = Depends(require_catalog_manager),
    db: Session = Depends(get_db),
) -> dict[str, object]:
    _no_store(response)
    detail = read_resource_detail(
        db,
        resource_kind=parse_resource_kind(resource_kind),
        code=parse_catalog_code(code),
        include_gallery=include_gallery,
    )
    return project_gallery_fields(
        detail.dict(exclude_unset=True),
        include_gallery=include_gallery,
    )


@router.get("/body-options", response_model=BodyOptionPage)
def get_body_options(
    request: Request,
    response: Response,
    _admin: User = Depends(require_catalog_manager),
    db: Session = Depends(get_db),
) -> BodyOptionPage:
    _no_store(response)
    query = parse_strict_model(BodyOptionsQuery, _query_values(request))
    return list_body_options(db, query)


@router.post(
    "/revisions",
    response_model=GalleryRevisionRead,
    response_model_exclude_unset=True,
    status_code=status.HTTP_201_CREATED,
)
async def post_revision(
    request: Request,
    response: Response,
    include_gallery: bool = False,
    _admin: User = Depends(require_catalog_manager),
    _csrf: None = Depends(require_csrf),
    db: Session = Depends(get_db),
) -> RevisionRead:
    body = await read_json_model(request, CreateRevision)
    outcome = await run_in_threadpool(
        revision_service._create_revision_with_outcome,
        db,
        _admin,
        body,
        include_gallery=include_gallery,
    )
    response.status_code = status.HTTP_201_CREATED if outcome.created else status.HTTP_200_OK
    return _revision_response(outcome.revision, include_gallery=include_gallery)


@router.post(
    "/inventory/{resource_kind}/{code}/revision",
    response_model=GalleryRevisionRead,
    response_model_exclude_unset=True,
    status_code=status.HTTP_201_CREATED,
)
async def post_open_revision(
    resource_kind: str,
    code: str,
    request: Request,
    response: Response,
    include_gallery: bool = False,
    _admin: User = Depends(require_catalog_manager),
    _csrf: None = Depends(require_csrf),
    db: Session = Depends(get_db),
) -> RevisionRead:
    await read_json_model(request, OpenRevisionRequest)
    outcome = await run_in_threadpool(
        revision_service._open_revision_with_outcome,
        db,
        _admin,
        parse_resource_kind(resource_kind),
        parse_catalog_code(code),
        include_gallery=include_gallery,
    )
    response.status_code = status.HTTP_201_CREATED if outcome.created else status.HTTP_200_OK
    return _revision_response(outcome.revision, include_gallery=include_gallery)


@router.put(
    "/inventory/{resource_kind}/{code}/availability",
    status_code=status.HTTP_204_NO_CONTENT,
    response_model=None,
)
async def put_resource_availability(
    resource_kind: str,
    code: str,
    request: Request,
    _admin: User = Depends(require_catalog_manager),
    _csrf: None = Depends(require_csrf),
    db: Session = Depends(get_db),
) -> Response:
    body = await read_json_model(request, AvailabilityRequest)
    parsed_kind = parse_resource_kind(resource_kind)
    parsed_code = parse_catalog_code(code)
    await run_in_threadpool(
        availability_service.set_availability,
        db,
        _admin,
        resource_kind=parsed_kind,
        code=parsed_code,
        is_active=body.is_active,
    )
    return Response(status_code=status.HTTP_204_NO_CONTENT)


@router.get(
    "/revisions/{revision_id}",
    response_model=GalleryRevisionRead,
    response_model_exclude_unset=True,
)
def get_revision(
    revision_id: str,
    response: Response,
    include_gallery: bool = False,
    _admin: User = Depends(require_catalog_manager),
    db: Session = Depends(get_db),
) -> dict[str, object]:
    _no_store(response)
    revision = revision_service.read_revision(
        db,
        parse_revision_id(revision_id),
        include_gallery=include_gallery,
    )
    return _revision_response(revision, include_gallery=include_gallery)


@router.patch(
    "/revisions/{revision_id}",
    response_model=GalleryRevisionRead,
    response_model_exclude_unset=True,
)
async def patch_revision(
    revision_id: str,
    request: Request,
    include_gallery: bool = False,
    _admin: User = Depends(require_catalog_manager),
    _csrf: None = Depends(require_csrf),
    db: Session = Depends(get_db),
) -> dict[str, object]:
    body = await read_json_model(request, SaveRevision)
    saved = await run_in_threadpool(
        revision_service.save_revision,
        db,
        _admin,
        parse_revision_id(revision_id),
        body,
        include_gallery=include_gallery,
    )
    return _revision_response(saved, include_gallery=include_gallery)


@router.post("/revisions/{revision_id}/publish", response_model=PublicationRead)
async def post_publish_revision(
    revision_id: str,
    request: Request,
    _admin: User = Depends(require_catalog_manager),
    _csrf: None = Depends(require_csrf),
    db: Session = Depends(get_db),
) -> PublicationRead:
    body = await read_json_model(request, PublishRevision)
    return await run_in_threadpool(
        publication_service.publish_revision,
        db,
        _admin,
        parse_revision_id(revision_id),
        body.expected_version,
    )


@router.post(
    "/revisions/{revision_id}/discard",
    response_model=GalleryRevisionRead,
    response_model_exclude_unset=True,
)
async def post_discard_revision(
    revision_id: str,
    request: Request,
    include_gallery: bool = False,
    _admin: User = Depends(require_catalog_manager),
    _csrf: None = Depends(require_csrf),
    db: Session = Depends(get_db),
) -> dict[str, object]:
    body = await read_json_model(request, DiscardRevision)
    discarded = await run_in_threadpool(
        revision_service.discard_revision,
        db,
        _admin,
        parse_revision_id(revision_id),
        body,
        include_gallery=include_gallery,
    )
    return _revision_response(discarded, include_gallery=include_gallery)


@router.post(
    "/revisions/{revision_id}/restore",
    response_model=GalleryRevisionRead,
    response_model_exclude_unset=True,
)
async def post_restore_revision(
    revision_id: str,
    request: Request,
    include_gallery: bool = False,
    _admin: User = Depends(require_catalog_manager),
    _csrf: None = Depends(require_csrf),
    db: Session = Depends(get_db),
) -> dict[str, object]:
    body = await read_json_model(request, RestoreRevision)
    restored = await run_in_threadpool(
        revision_service.restore_revision,
        db,
        _admin,
        parse_revision_id(revision_id),
        body,
        include_gallery=include_gallery,
    )
    return _revision_response(restored, include_gallery=include_gallery)


@router.post(
    "/revisions/{revision_id}/rebase",
    response_model=GalleryRevisionRead,
    response_model_exclude_unset=True,
)
async def post_rebase_revision(
    revision_id: str,
    request: Request,
    include_gallery: bool = False,
    _admin: User = Depends(require_catalog_manager),
    _csrf: None = Depends(require_csrf),
    db: Session = Depends(get_db),
) -> dict[str, object]:
    body = await read_json_model(request, RebaseRevision)
    rebased = await run_in_threadpool(
        revision_service.rebase_revision,
        db,
        _admin,
        parse_revision_id(revision_id),
        body,
        include_gallery=include_gallery,
    )
    return _revision_response(rebased, include_gallery=include_gallery)
