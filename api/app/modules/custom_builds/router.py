from __future__ import annotations

from fastapi import APIRouter, Depends, Path, Query, Response, status
from sqlalchemy.orm import Session

from app.api.dependencies import get_current_user, require_csrf
from app.database.session import get_db
from app.models.user import User

from . import service
from .schemas import CustomBuildCreate, CustomBuildPage, CustomBuildPatch, CustomerCustomBuildRead

router = APIRouter(prefix="/custom-builds", tags=["custom-builds"])


@router.post(
    "",
    response_model=CustomerCustomBuildRead,
    status_code=status.HTTP_201_CREATED,
)
def create_custom_build(
    request: CustomBuildCreate,
    current_user: User = Depends(get_current_user),
    _csrf: None = Depends(require_csrf),
    db: Session = Depends(get_db),
) -> CustomerCustomBuildRead:
    return service.create_build(db, owner_id=current_user.id, request=request)


@router.get("", response_model=CustomBuildPage)
def list_custom_builds(
    page: int = Query(1, ge=1),
    page_size: int = Query(24, ge=1, le=100),
    drafts_only: bool = Query(False),
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> CustomBuildPage:
    return service.list_builds(
        db,
        owner_id=current_user.id,
        page=page,
        page_size=page_size,
        drafts_only=drafts_only,
    )


@router.get("/{build_id}", response_model=CustomerCustomBuildRead)
def get_custom_build(
    build_id: int = Path(..., gt=0),
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> CustomerCustomBuildRead:
    return service.get_build(db, owner_id=current_user.id, build_id=build_id)


@router.patch("/{build_id}", response_model=CustomerCustomBuildRead)
def update_custom_build(
    request: CustomBuildPatch,
    build_id: int = Path(..., gt=0),
    current_user: User = Depends(get_current_user),
    _csrf: None = Depends(require_csrf),
    db: Session = Depends(get_db),
) -> CustomerCustomBuildRead:
    return service.update_build(
        db,
        owner_id=current_user.id,
        build_id=build_id,
        request=request,
    )


@router.delete(
    "/{build_id}",
    status_code=status.HTTP_204_NO_CONTENT,
    response_model=None,
)
def archive_custom_build(
    build_id: int = Path(..., gt=0),
    current_user: User = Depends(get_current_user),
    _csrf: None = Depends(require_csrf),
    db: Session = Depends(get_db),
) -> Response:
    service.archive_build(db, owner_id=current_user.id, build_id=build_id)
    return Response(status_code=status.HTTP_204_NO_CONTENT)
