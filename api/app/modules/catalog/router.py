from __future__ import annotations

from fastapi import APIRouter, Depends, Path, Query, Response, status
from sqlalchemy.orm import Session

from app.api.dependencies import require_catalog_manager, require_csrf
from app.database.session import get_db
from app.models.user import User
from app.modules.catalog_admin.media_router import public_media_router
from app.modules.catalog_admin.router import router as catalog_admin_router

from . import customizer_service, service
from .schemas import (
    CODE_PATTERN,
    AdminBodyRead,
    AdminComponentRead,
    AdminGuitarRead,
    BodyCreate,
    BodyPatch,
    ComponentCreate,
    ComponentPage,
    ComponentPatch,
    CustomizerCatalogRead,
    GuitarCreate,
    GuitarPage,
    GuitarPatch,
    PublicComponentRead,
    PublicGuitarDetailRead,
)

router = APIRouter(prefix="/catalog", tags=["catalog"])
router.include_router(public_media_router)
admin_router = APIRouter(prefix="/admin/catalog", tags=["admin-catalog"])
admin_router.include_router(catalog_admin_router)


@router.get("/customizer", response_model=CustomizerCatalogRead, response_model_exclude_unset=True)
def read_customizer_catalog(db: Session = Depends(get_db)) -> CustomizerCatalogRead:
    return customizer_service.read_customizer_catalog(db)


@router.get("/guitars", response_model=GuitarPage)
def list_guitars(
    page: int = Query(1, ge=1),
    page_size: int = Query(24, ge=1, le=100),
    db: Session = Depends(get_db),
) -> GuitarPage:
    return service.list_guitars(db, page=page, page_size=page_size)


@router.get("/guitars/{guitar_code}", response_model=PublicGuitarDetailRead)
def read_guitar(
    guitar_code: str = Path(
        ...,
        min_length=1,
        max_length=100,
        regex=CODE_PATTERN.pattern,
    ),
    db: Session = Depends(get_db),
) -> PublicGuitarDetailRead:
    return service.read_guitar(db, guitar_code=guitar_code)


@router.get("/components", response_model=ComponentPage)
def list_components(
    page: int = Query(1, ge=1),
    page_size: int = Query(24, ge=1, le=100),
    component_type: str | None = Query(None, max_length=50),
    body_code: str | None = Query(
        None,
        min_length=1,
        max_length=100,
        regex=CODE_PATTERN.pattern,
    ),
    subtype: str | None = Query(None, max_length=50),
    db: Session = Depends(get_db),
) -> ComponentPage:
    return service.list_components(
        db,
        page=page,
        page_size=page_size,
        component_type=component_type,
        body_code=body_code,
        subtype=subtype,
    )


@router.get("/components/{component_code}", response_model=PublicComponentRead)
def read_component(
    component_code: str = Path(
        ...,
        min_length=1,
        max_length=100,
        regex=CODE_PATTERN.pattern,
    ),
    db: Session = Depends(get_db),
) -> PublicComponentRead:
    return service.read_component(db, component_code=component_code)


@admin_router.post(
    "/bodies",
    response_model=AdminBodyRead,
    status_code=status.HTTP_201_CREATED,
)
def create_body(
    body: BodyCreate,
    _admin: User = Depends(require_catalog_manager),
    _csrf: None = Depends(require_csrf),
    db: Session = Depends(get_db),
) -> AdminBodyRead:
    return service.create_body(db, body)


@admin_router.patch("/bodies/{body_code}", response_model=AdminBodyRead)
def update_body(
    body: BodyPatch,
    body_code: str = Path(
        ...,
        min_length=1,
        max_length=100,
        regex=CODE_PATTERN.pattern,
    ),
    _admin: User = Depends(require_catalog_manager),
    _csrf: None = Depends(require_csrf),
    db: Session = Depends(get_db),
) -> AdminBodyRead:
    return service.update_body(db, body_code=body_code, body=body)


@admin_router.delete(
    "/bodies/{body_code}",
    status_code=status.HTTP_204_NO_CONTENT,
    response_model=None,
)
def delete_body(
    body_code: str = Path(
        ...,
        min_length=1,
        max_length=100,
        regex=CODE_PATTERN.pattern,
    ),
    _admin: User = Depends(require_catalog_manager),
    _csrf: None = Depends(require_csrf),
    db: Session = Depends(get_db),
) -> Response:
    service.deactivate_body(db, body_code=body_code)
    return Response(status_code=status.HTTP_204_NO_CONTENT)


@admin_router.post(
    "/guitars",
    response_model=AdminGuitarRead,
    status_code=status.HTTP_201_CREATED,
)
def create_guitar(
    guitar: GuitarCreate,
    _admin: User = Depends(require_catalog_manager),
    _csrf: None = Depends(require_csrf),
    db: Session = Depends(get_db),
) -> AdminGuitarRead:
    return service.create_guitar(db, guitar)


@admin_router.patch("/guitars/{guitar_code}", response_model=AdminGuitarRead)
def update_guitar(
    guitar: GuitarPatch,
    guitar_code: str = Path(
        ...,
        min_length=1,
        max_length=100,
        regex=CODE_PATTERN.pattern,
    ),
    _admin: User = Depends(require_catalog_manager),
    _csrf: None = Depends(require_csrf),
    db: Session = Depends(get_db),
) -> AdminGuitarRead:
    return service.update_guitar(
        db,
        guitar_code=guitar_code,
        guitar=guitar,
    )


@admin_router.delete(
    "/guitars/{guitar_code}",
    status_code=status.HTTP_204_NO_CONTENT,
    response_model=None,
)
def delete_guitar(
    guitar_code: str = Path(
        ...,
        min_length=1,
        max_length=100,
        regex=CODE_PATTERN.pattern,
    ),
    _admin: User = Depends(require_catalog_manager),
    _csrf: None = Depends(require_csrf),
    db: Session = Depends(get_db),
) -> Response:
    service.deactivate_guitar(db, guitar_code=guitar_code)
    return Response(status_code=status.HTTP_204_NO_CONTENT)


@admin_router.post(
    "/components",
    response_model=AdminComponentRead,
    status_code=status.HTTP_201_CREATED,
)
def create_component(
    component: ComponentCreate,
    _admin: User = Depends(require_catalog_manager),
    _csrf: None = Depends(require_csrf),
    db: Session = Depends(get_db),
) -> AdminComponentRead:
    return service.create_component(db, component)


@admin_router.patch(
    "/components/{component_code}",
    response_model=AdminComponentRead,
)
def update_component(
    component: ComponentPatch,
    component_code: str = Path(
        ...,
        min_length=1,
        max_length=100,
        regex=CODE_PATTERN.pattern,
    ),
    _admin: User = Depends(require_catalog_manager),
    _csrf: None = Depends(require_csrf),
    db: Session = Depends(get_db),
) -> AdminComponentRead:
    return service.update_component(
        db,
        component_code=component_code,
        component=component,
    )


@admin_router.delete(
    "/components/{component_code}",
    status_code=status.HTTP_204_NO_CONTENT,
    response_model=None,
)
def delete_component(
    component_code: str = Path(
        ...,
        min_length=1,
        max_length=100,
        regex=CODE_PATTERN.pattern,
    ),
    _admin: User = Depends(require_catalog_manager),
    _csrf: None = Depends(require_csrf),
    db: Session = Depends(get_db),
) -> Response:
    service.deactivate_component(db, component_code=component_code)
    return Response(status_code=status.HTTP_204_NO_CONTENT)
