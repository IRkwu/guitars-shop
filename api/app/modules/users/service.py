from __future__ import annotations

from collections.abc import Callable
from datetime import date
from typing import TypeVar

from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session

from app.core.email import normalize_email_identity
from app.core.errors import (
    ConflictError,
    InvalidCurrentPasswordError,
    PermissionDeniedError,
    ResourceNotFoundError,
)
from app.core.rate_limit import current_password_failures_by_user
from app.core.roles import UserRole
from app.core.security import SecurityService
from app.database.session import rollback_safely
from app.models.user import User
from app.repositories import user_repo

from . import admin_access
from .schemas import (
    AdminUserCreate,
    AdminUserRead,
    AdminUserUpdate,
    UserCreate,
    UserPage,
    UserRead,
    UserUpdate,
)

WriteResult = TypeVar("WriteResult")


def _birth_date(value: date | str) -> date:
    if isinstance(value, date):
        return value
    return date.fromisoformat(value)


def _to_user_read(user: User) -> UserRead:
    return UserRead(
        id=user.id,
        first_name=user.first_name,
        last_name=user.last_name,
        email=user.email,
        phone=user.phone,
        birth_date=_birth_date(user.birth_date),
        rut=user.rut,
        role=user.role,
    )


def _to_admin_user_read(user: User) -> AdminUserRead:
    return AdminUserRead(
        **_to_user_read(user).dict(),
        is_admin=user.role == UserRole.ADMIN.value,
        is_active=bool(user.is_active),
    )


def _run_write(
    db: Session,
    operation: Callable[[], WriteResult],
    *,
    details: dict[str, str],
) -> WriteResult:
    committed = False
    try:
        result = operation()
        db.commit()
        committed = True
        return result
    except IntegrityError as error:
        raise ConflictError(details) from error
    finally:
        if not committed:
            rollback_safely(db)


def _ensure_unique_user_fields(
    db: Session,
    *,
    email: str,
    rut: str,
    user_id: int | None = None,
) -> None:
    existing_email = user_repo.get_user_by_email(db, email)
    if existing_email is not None and existing_email.id != user_id:
        raise ConflictError({"field": "email"})

    existing_rut = user_repo.get_user_by_rut(db, rut)
    if existing_rut is not None and existing_rut.id != user_id:
        raise ConflictError({"field": "rut"})


def read_current_user(db: Session, *, user_id: int) -> UserRead:
    user = user_repo.get_active_user_by_id(db, user_id)
    if user is None:
        raise ResourceNotFoundError("user")
    return _to_user_read(user)


def create_user(
    db: Session,
    *,
    user: UserCreate,
    security: SecurityService,
) -> UserRead:
    email = normalize_email_identity(user.email)
    _ensure_unique_user_fields(db, email=email, rut=user.rut)
    created_user = _run_write(
        db,
        lambda: user_repo.create_user(
            db=db,
            user=user,
            password_hash=security.hash_password(user.password),
        ),
        details={"resource": "user"},
    )
    return _to_user_read(created_user)


def _verify_current_password(
    user: User,
    current_password: str | None,
    security: SecurityService,
) -> None:
    limiter_key = str(user.id)
    current_password_failures_by_user.ensure_allowed(limiter_key)
    if (
        not current_password
        or "\x00" in current_password
        or not security.verify_password(current_password, user.hashed_password)
    ):
        current_password_failures_by_user.record(limiter_key)
        raise InvalidCurrentPasswordError()
    current_password_failures_by_user.reset(limiter_key)


def update_current_user(
    db: Session,
    *,
    user_id: int,
    user: UserUpdate,
    security: SecurityService,
) -> UserRead:
    values = user.dict(exclude_unset=True)
    if not values:
        raise ValueError("PATCH body must contain at least one field.")
    password = values.pop("password", None)
    current_password = values.pop("current_password", None)

    def operation() -> User:
        current_user = user_repo.get_active_user_by_id(db, user_id, for_update=True)
        if current_user is None:
            raise ResourceNotFoundError("user")

        _verify_current_password(current_user, current_password, security)
        if password is not None:
            values["hashed_password"] = security.hash_password(password)

        if values.get("email") is not None:
            values["email"] = normalize_email_identity(values["email"])
            existing_email = user_repo.get_user_by_email(db, values["email"])
            if existing_email is not None and existing_email.id != user_id:
                raise ConflictError({"field": "email"})

        updated_user = user_repo.update_user_fields(
            db,
            user_id=user_id,
            values=values,
        )
        if updated_user is None:
            raise ResourceNotFoundError("user")
        return updated_user

    return _to_user_read(_run_write(db, operation, details={"resource": "user"}))


def list_admin_users(
    db: Session,
    *,
    page: int,
    limit: int,
    search: str | None,
) -> UserPage:
    result = user_repo.list_users_paginated(
        db,
        page=page,
        limit=limit,
        search=search,
    )
    return UserPage(
        items=[_to_admin_user_read(user) for user in result.items],
        page=page,
        limit=limit,
        total=result.total,
    )


def create_admin_user(
    db: Session,
    user: AdminUserCreate,
    security: SecurityService,
    *,
    acting_admin_id: int,
) -> AdminUserRead:
    password_hash = security.hash_password(user.password)

    def operation() -> User:
        admin_access.lock_user_access(db)
        admin_access.require_active_admin(
            user_repo.get_user_by_id(db, acting_admin_id, populate_existing=True)
        )
        active_admin_count = user_repo.count_active_admins(db)
        if active_admin_count < 1:
            raise PermissionDeniedError()

        email = normalize_email_identity(user.email)
        _ensure_unique_user_fields(db, email=email, rut=user.rut)
        return user_repo.create_user_by_admin(
            db=db,
            user=user,
            password_hash=password_hash,
            role=user.role.value,
        )

    created_user = _run_write(
        db,
        operation,
        details={"resource": "user"},
    )
    return _to_admin_user_read(created_user)


def read_admin_user(db: Session, *, user_id: int) -> AdminUserRead:
    user = user_repo.get_user_by_id(db, user_id)
    if user is None:
        raise ResourceNotFoundError("user")
    return _to_admin_user_read(user)


def update_admin_user(
    db: Session,
    *,
    acting_admin_id: int,
    user_id: int,
    user: AdminUserUpdate,
    security: SecurityService,
) -> AdminUserRead:
    values = user.dict(exclude_unset=True)
    if not values:
        raise ValueError("PATCH body must contain at least one field.")
    password = values.pop("password", None)
    if password is not None:
        values["hashed_password"] = security.hash_password(password)
    if isinstance(values.get("role"), UserRole):
        values["role"] = values["role"].value
    if values.get("email") is not None:
        values["email"] = normalize_email_identity(values["email"])

    def operation() -> User:
        admin_access.lock_user_access(db)
        admin_access.require_active_admin(
            user_repo.get_user_by_id(db, acting_admin_id, populate_existing=True)
        )
        target = user_repo.get_user_by_id(db, user_id, populate_existing=True)
        if target is None:
            raise ResourceNotFoundError("user")
        if acting_admin_id == user_id:
            raise ConflictError({"field": "user_id", "reason": "self_modification"})

        active_admin_count = user_repo.count_active_admins(db)
        next_role = values.get("role", target.role)
        next_active = values.get("is_active", target.is_active)
        admin_access.ensure_admin_remains(
            target,
            str(next_role),
            bool(next_active),
            active_admin_count,
        )

        if values.get("email") is not None:
            existing_email = user_repo.get_user_by_email(db, values["email"])
            if existing_email is not None and existing_email.id != user_id:
                raise ConflictError({"field": "email"})
        if values.get("rut") is not None:
            existing_rut = user_repo.get_user_by_rut(db, values["rut"])
            if existing_rut is not None and existing_rut.id != user_id:
                raise ConflictError({"field": "rut"})

        updated = user_repo.update_user_fields(db, user_id=user_id, values=values)
        if updated is None:
            raise ResourceNotFoundError("user")
        return updated

    updated_user = _run_write(
        db,
        operation,
        details={"resource": "user"},
    )
    return _to_admin_user_read(updated_user)


def deactivate_admin_user(
    db: Session,
    *,
    acting_admin_id: int,
    user_id: int,
) -> None:
    def operation() -> User:
        admin_access.lock_user_access(db)
        admin_access.require_active_admin(
            user_repo.get_user_by_id(db, acting_admin_id, populate_existing=True)
        )
        target = user_repo.get_user_by_id(db, user_id, populate_existing=True)
        if target is None:
            raise ResourceNotFoundError("user")
        if acting_admin_id == user_id:
            raise ConflictError({"field": "user_id", "reason": "self_deletion"})

        active_admin_count = user_repo.count_active_admins(db)
        admin_access.ensure_admin_remains(
            target,
            target.role,
            False,
            active_admin_count,
        )
        deactivated = user_repo.update_user_fields(
            db,
            user_id=user_id,
            values={"is_active": False},
        )
        if deactivated is None:
            raise ResourceNotFoundError("user")
        return deactivated

    _run_write(
        db,
        operation,
        details={"resource": "user"},
    )
