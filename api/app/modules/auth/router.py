from __future__ import annotations

from fastapi import APIRouter, Cookie, Depends, Request, Response, status
from sqlalchemy.orm import Session

from app.api.dependencies import (
    CSRF_TOKEN_PATTERN,
    get_current_user,
    get_security,
    require_csrf,
)
from app.core.config import Settings, get_settings
from app.core.email import normalize_email_identity
from app.core.errors import InvalidCredentialsError
from app.core.rate_limit import client_ip, login_attempts_by_ip, login_failures_by_email
from app.core.security import ACCESS_COOKIE_NAME, CSRF_COOKIE_NAME, SecurityService
from app.database.session import get_db
from app.models.user import User

from .schemas import SessionCreate, SessionRead
from .service import (
    authenticate,
    create_csrf_token,
    delete_session_cookies,
    revoke_session_token,
    set_csrf_cookie,
    set_session_cookies,
    to_session_user,
)

router = APIRouter(prefix="/auth", tags=["auth"])


@router.post("/session", response_model=SessionRead)
def create_session(
    credentials: SessionCreate,
    request: Request,
    response: Response,
    db: Session = Depends(get_db),
    security: SecurityService = Depends(get_security),
    settings: Settings = Depends(get_settings),
) -> SessionRead:
    login_attempts_by_ip.hit(client_ip(request))
    email_key = normalize_email_identity(credentials.email)
    login_failures_by_email.ensure_allowed(email_key)
    user = authenticate(
        db=db,
        email=credentials.email,
        password=credentials.password,
        security=security,
    )
    if user is None:
        login_failures_by_email.record(email_key)
        raise InvalidCredentialsError()
    login_failures_by_email.reset(email_key)

    access_token = security.create_access_token(user.id, user.hashed_password)
    csrf_token = create_csrf_token()
    set_session_cookies(
        response=response,
        access_token=access_token,
        csrf_token=csrf_token,
        settings=settings,
    )
    return SessionRead(user=to_session_user(user), csrf_token=csrf_token)


@router.get("/session", response_model=SessionRead)
def read_session(
    response: Response,
    user: User = Depends(get_current_user),
    csrf_token: str | None = Cookie(default=None, alias=CSRF_COOKIE_NAME),
    settings: Settings = Depends(get_settings),
) -> SessionRead:
    if csrf_token is None or CSRF_TOKEN_PATTERN.fullmatch(csrf_token) is None:
        csrf_token = create_csrf_token()
        set_csrf_cookie(response, csrf_token, settings)

    return SessionRead(user=to_session_user(user), csrf_token=csrf_token)


@router.delete(
    "/session",
    status_code=status.HTTP_204_NO_CONTENT,
    response_model=None,
)
def delete_session(
    response: Response,
    _user: User = Depends(get_current_user),
    _csrf: None = Depends(require_csrf),
    session_token: str | None = Cookie(default=None, alias=ACCESS_COOKIE_NAME),
    security: SecurityService = Depends(get_security),
    settings: Settings = Depends(get_settings),
) -> None:
    revoke_session_token(session_token, security)
    delete_session_cookies(response, settings)
