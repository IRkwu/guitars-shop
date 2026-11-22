from __future__ import annotations

import re
import secrets

from fastapi import Cookie, Depends, Header, Request

from app.core.config import Settings, get_settings
from app.core.errors import (
    AuthenticationRequiredError,
    DatabaseUnavailableError,
    PermissionDeniedError,
)
from app.core.roles import UserRole, can_manage_catalog
from app.core.security import (
    ACCESS_COOKIE_NAME,
    CSRF_COOKIE_NAME,
    SecurityService,
)
from app.core.session_revocation import revoked_tokens
from app.database.session import session_scope
from app.models.user import User
from app.repositories.user_repo import get_active_user_by_id

CSRF_TOKEN_PATTERN = re.compile(r"^[A-Za-z0-9_-]{43}$")
MAX_AUTH_TOKEN_LENGTH = 4096


def get_security(settings: Settings = Depends(get_settings)) -> SecurityService:
    if not settings.database_url:
        raise DatabaseUnavailableError()
    return SecurityService(settings)


def _resolve_auth_token(
    *,
    session_token: str | None,
    required: bool,
) -> str | None:
    if session_token and len(session_token) <= MAX_AUTH_TOKEN_LENGTH:
        return session_token
    if required:
        raise AuthenticationRequiredError()
    return None


def get_current_user(
    request: Request,
    session_token: str | None = Cookie(default=None, alias=ACCESS_COOKIE_NAME),
    security: SecurityService = Depends(get_security),
) -> User:
    token = _resolve_auth_token(
        session_token=session_token,
        required=True,
    )
    try:
        token_payload = security.decode_access_token(token)
    except ValueError as error:
        raise AuthenticationRequiredError() from error

    if revoked_tokens.is_revoked(token_payload.token_id):
        raise AuthenticationRequiredError()

    with session_scope(request) as db:
        user = get_active_user_by_id(db, token_payload.user_id)
    if user is None or not security.matches_password_fingerprint(
        token_payload.password_fingerprint,
        user.hashed_password,
    ):
        raise AuthenticationRequiredError()

    return user


def require_admin(user: User = Depends(get_current_user)) -> User:
    if not user.is_active or user.role != UserRole.ADMIN.value:
        raise PermissionDeniedError()
    return user


def require_catalog_manager(user: User = Depends(get_current_user)) -> User:
    if not user.is_active or not can_manage_catalog(user.role):
        raise PermissionDeniedError()
    return user


def require_csrf(
    csrf_cookie: str | None = Cookie(default=None, alias=CSRF_COOKIE_NAME),
    csrf_header: str | None = Header(default=None, alias="X-CSRF-Token"),
) -> None:
    if (
        csrf_cookie is None
        or csrf_header is None
        or len(csrf_cookie) != len(csrf_header)
        or CSRF_TOKEN_PATTERN.fullmatch(csrf_cookie) is None
        or CSRF_TOKEN_PATTERN.fullmatch(csrf_header) is None
        or not secrets.compare_digest(csrf_cookie, csrf_header)
    ):
        raise PermissionDeniedError()
