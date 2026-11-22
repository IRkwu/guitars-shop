from __future__ import annotations

from fastapi import APIRouter, Cookie, Depends, Query, Request, Response, status
from sqlalchemy.orm import Session

from app.api.dependencies import (
    CSRF_TOKEN_PATTERN,
    get_current_user,
    get_security,
    require_admin,
    require_csrf,
)
from app.core.config import Settings, get_settings
from app.core.rate_limit import client_ip, registrations_by_ip
from app.core.security import CSRF_COOKIE_NAME, SecurityService
from app.database.session import get_db
from app.models.user import User
from app.modules.auth.service import set_access_cookie, set_csrf_cookie
from app.repositories import user_repo

from . import service
from .schemas import (
    AdminUserCreate,
    AdminUserRead,
    AdminUserUpdate,
    UserCreate,
    UserPage,
    UserRead,
    UserUpdate,
)

router = APIRouter(prefix="/users", tags=["users"])
admin_router = APIRouter(prefix="/admin/users", tags=["admin-users"])


@router.post("", response_model=UserRead, status_code=status.HTTP_201_CREATED)
def register_user(
    user: UserCreate,
    request: Request,
    db: Session = Depends(get_db),
    security: SecurityService = Depends(get_security),
) -> UserRead:
    registrations_by_ip.hit(client_ip(request))
    return service.create_user(db=db, user=user, security=security)


@router.get("/me", response_model=UserRead)
def read_current_user(
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> UserRead:
    return service.read_current_user(db, user_id=current_user.id)


@router.patch("/me", response_model=UserRead)
def update_current_user(
    user: UserUpdate,
    response: Response,
    current_user: User = Depends(get_current_user),
    _csrf: None = Depends(require_csrf),
    csrf_cookie: str | None = Cookie(default=None, alias=CSRF_COOKIE_NAME),
    db: Session = Depends(get_db),
    security: SecurityService = Depends(get_security),
    settings: Settings = Depends(get_settings),
) -> UserRead:
    updated_user = service.update_current_user(
        db=db,
        user_id=current_user.id,
        user=user,
        security=security,
    )
    if user.password is not None:
        refreshed_user = user_repo.get_active_user_by_id(db, current_user.id)
        if refreshed_user is not None:
            set_access_cookie(
                response,
                security.create_access_token(refreshed_user.id, refreshed_user.hashed_password),
                settings,
            )
            if csrf_cookie is not None and CSRF_TOKEN_PATTERN.fullmatch(csrf_cookie):
                set_csrf_cookie(response, csrf_cookie, settings)
    return updated_user


@admin_router.get("", response_model=UserPage)
def list_users(
    page: int = Query(1, ge=1),
    limit: int = Query(10, ge=1, le=100),
    search: str | None = Query(None, max_length=100),
    _admin: User = Depends(require_admin),
    db: Session = Depends(get_db),
) -> UserPage:
    return service.list_admin_users(
        db,
        page=page,
        limit=limit,
        search=search,
    )


@admin_router.post(
    "",
    response_model=AdminUserRead,
    status_code=status.HTTP_201_CREATED,
)
def create_user(
    user: AdminUserCreate,
    admin: User = Depends(require_admin),
    _csrf: None = Depends(require_csrf),
    db: Session = Depends(get_db),
    security: SecurityService = Depends(get_security),
) -> AdminUserRead:
    return service.create_admin_user(
        db=db,
        user=user,
        security=security,
        acting_admin_id=admin.id,
    )


@admin_router.get("/{user_id}", response_model=AdminUserRead)
def read_user(
    user_id: int,
    _admin: User = Depends(require_admin),
    db: Session = Depends(get_db),
) -> AdminUserRead:
    return service.read_admin_user(db, user_id=user_id)


@admin_router.patch("/{user_id}", response_model=AdminUserRead)
def update_user(
    user_id: int,
    user: AdminUserUpdate,
    admin: User = Depends(require_admin),
    _csrf: None = Depends(require_csrf),
    db: Session = Depends(get_db),
    security: SecurityService = Depends(get_security),
) -> AdminUserRead:
    return service.update_admin_user(
        db=db,
        acting_admin_id=admin.id,
        user_id=user_id,
        user=user,
        security=security,
    )


@admin_router.delete(
    "/{user_id}",
    status_code=status.HTTP_204_NO_CONTENT,
    response_model=None,
)
def delete_user(
    user_id: int,
    admin: User = Depends(require_admin),
    _csrf: None = Depends(require_csrf),
    db: Session = Depends(get_db),
) -> Response:
    service.deactivate_admin_user(
        db=db,
        acting_admin_id=admin.id,
        user_id=user_id,
    )
    return Response(status_code=status.HTTP_204_NO_CONTENT)
