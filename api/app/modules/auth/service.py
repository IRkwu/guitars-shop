from __future__ import annotations

import secrets

from fastapi import Response
from sqlalchemy.orm import Session

from app.core.config import Settings
from app.core.email import normalize_email_identity
from app.core.roles import UserRole
from app.core.security import (
    ACCESS_COOKIE_NAME,
    CSRF_COOKIE_NAME,
    SecurityService,
)
from app.core.session_revocation import revoked_tokens
from app.models.user import User
from app.repositories.user_repo import get_active_user_by_email

from .schemas import SessionUser

COOKIE_PATH = "/"
COOKIE_DOMAIN: str | None = None
COOKIE_SAMESITE = "lax"


def authenticate(
    db: Session,
    email: str,
    password: str,
    security: SecurityService,
) -> User | None:
    normalized_email = normalize_email_identity(email)
    user = get_active_user_by_email(db, normalized_email)
    if user is None:
        security.verify_dummy_password(password)
        return None
    if not security.verify_password(password, user.hashed_password):
        return None
    return user


def create_csrf_token() -> str:
    return secrets.token_urlsafe(32)


def to_session_user(user: User) -> SessionUser:
    return SessionUser(
        id=user.id,
        first_name=user.first_name,
        last_name=user.last_name,
        role=user.role,
        is_admin=user.role == UserRole.ADMIN.value,
    )


def _cookie_max_age(settings: Settings) -> int:
    return settings.access_token_expire_minutes * 60


def set_access_cookie(
    response: Response,
    access_token: str,
    settings: Settings,
) -> None:
    response.set_cookie(
        ACCESS_COOKIE_NAME,
        access_token,
        domain=COOKIE_DOMAIN,
        httponly=True,
        secure=settings.secure_cookies,
        samesite=COOKIE_SAMESITE,
        max_age=_cookie_max_age(settings),
        path=COOKIE_PATH,
    )


def set_csrf_cookie(
    response: Response,
    csrf_token: str,
    settings: Settings,
) -> None:
    response.set_cookie(
        CSRF_COOKIE_NAME,
        csrf_token,
        domain=COOKIE_DOMAIN,
        httponly=False,
        secure=settings.secure_cookies,
        samesite=COOKIE_SAMESITE,
        max_age=_cookie_max_age(settings),
        path=COOKIE_PATH,
    )


def set_session_cookies(
    response: Response,
    access_token: str,
    csrf_token: str,
    settings: Settings,
) -> None:
    set_access_cookie(response, access_token, settings)
    set_csrf_cookie(response, csrf_token, settings)


def delete_session_cookies(response: Response, settings: Settings) -> None:
    response.delete_cookie(
        ACCESS_COOKIE_NAME,
        domain=COOKIE_DOMAIN,
        path=COOKIE_PATH,
        secure=settings.secure_cookies,
        httponly=True,
        samesite=COOKIE_SAMESITE,
    )
    response.delete_cookie(
        CSRF_COOKIE_NAME,
        domain=COOKIE_DOMAIN,
        path=COOKIE_PATH,
        secure=settings.secure_cookies,
        httponly=False,
        samesite=COOKIE_SAMESITE,
    )


def revoke_session_token(session_token: str | None, security: SecurityService) -> None:
    if not session_token:
        return
    try:
        payload = security.decode_access_token(session_token)
    except ValueError:
        return
    revoked_tokens.revoke(payload.token_id, payload.expires_at)
