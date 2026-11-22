from __future__ import annotations

from sqlalchemy.orm import Session

from app.core.errors import ResourceNotFoundError
from app.models.body import Body
from app.modules.catalog.persistence import reviewed_live_token, snapshot_catalog_record
from app.modules.catalog_admin import revision_service
from app.modules.catalog_admin.inventory_query import inventory_page_rows
from app.modules.catalog_admin.schemas import (
    BodyOption,
    BodyOptionPage,
    BodyOptionsQuery,
    InventoryItem,
    InventoryPage,
    InventoryQuery,
    ResourceDetail,
    ResourceGalleryDetail,
    ResourceKind,
)
from app.repositories import body_repo, catalog_revision_repository, component_repo, guitar_repo

_INVENTORY_ITEM_FIELDS = (
    "resource_kind",
    "code",
    "name",
    "category",
    "brand",
    "sale_price",
    "stock",
    "image_link",
    "publication_state",
    "published",
    "draft",
    "has_pending_changes",
    "revision_id",
    "revision_version",
    "updated_at",
)


def list_inventory(db: Session, query: InventoryQuery) -> InventoryPage:
    rows, total = inventory_page_rows(db, query)
    items = [
        InventoryItem(**{field: row[field] for field in _INVENTORY_ITEM_FIELDS}) for row in rows
    ]
    return InventoryPage(
        items=items,
        page=query.page,
        page_size=20,
        total=total,
    )


def list_body_options(db: Session, query: BodyOptionsQuery) -> BodyOptionPage:
    body_query = db.query(
        Body.code,
        Body.name,
        Body.is_active,
        Body.stage_requirements,
    ).filter(Body.is_active.is_(True))
    if query.search:
        escaped = query.search.replace("\\", "\\\\").replace("%", "\\%").replace("_", "\\_")
        pattern = f"%{escaped}%"
        body_query = body_query.filter(
            Body.code.ilike(pattern, escape="\\") | Body.name.ilike(pattern, escape="\\")
        )

    total = body_query.count()
    rows = (
        body_query.order_by(Body.code.asc(), Body.id.asc())
        .offset((query.page - 1) * 20)
        .limit(20)
        .all()
    )
    items = [
        BodyOption(
            code=code,
            name=name,
            is_active=is_active,
            stage_requirements=stage_requirements,
        )
        for code, name, is_active, stage_requirements in rows
    ]
    return BodyOptionPage(
        items=items,
        page=query.page,
        page_size=20,
        total=total,
    )


def read_resource_detail(
    db: Session,
    *,
    resource_kind: ResourceKind,
    code: str,
    include_gallery: bool = False,
) -> ResourceDetail | ResourceGalleryDetail:
    if resource_kind == "guitar":
        canonical = guitar_repo.get_guitar_by_code(db, code=code)
        if canonical is None or canonical.is_custom is True:
            raise ResourceNotFoundError("guitar")
    elif resource_kind == "body":
        canonical = body_repo.get_body_by_code(db, code=code)
        if canonical is None:
            raise ResourceNotFoundError("body")
    else:
        canonical = component_repo.get_component_by_code(db, code=code)
        if canonical is None:
            raise ResourceNotFoundError("component")

    live_data = snapshot_catalog_record(
        db,
        resource_kind=resource_kind,
        canonical=canonical,
    )
    revision = catalog_revision_repository.find_open_revision_for_canonical(
        db,
        resource_kind,
        canonical.id,
    )
    open_revision = (
        None
        if revision is None
        else revision_service.read_revision(
            db,
            revision.id,
            include_gallery=include_gallery,
        )
    )
    if include_gallery:
        live_gallery = None
        gallery_available = False
        current_live_token = reviewed_live_token(live_data)
        if resource_kind == "guitar":
            from app.modules.catalog_admin import gallery_service

            gallery_available = True
            live_gallery = gallery_service.read_live_gallery(
                db,
                canonical,
            )
            assert live_gallery is not None
            current_live_token = reviewed_live_token(
                gallery_service.live_comparison_snapshot(live_data, live_gallery)
            )
        return ResourceGalleryDetail(
            resource_kind=resource_kind,
            code=code,
            live_data=live_data,
            open_revision=open_revision,
            current_live_token=current_live_token,
            gallery_available=gallery_available,
            live_gallery=live_gallery,
        )
    return ResourceDetail(
        resource_kind=resource_kind,
        code=code,
        live_data=live_data,
        open_revision=open_revision,
        current_live_token=reviewed_live_token(live_data),
    )
