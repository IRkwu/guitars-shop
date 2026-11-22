from __future__ import annotations

from sqlalchemy import text
from sqlalchemy.orm import Session

from app.core.errors import ConflictError, PermissionDeniedError
from app.core.roles import UserRole
from app.models.user import User

USER_ACCESS_LOCK_CLASS = 20261009
USER_ACCESS_LOCK_OBJECT = 1


def lock_user_access(db: Session) -> None:

    db.execute(
        text("SELECT pg_advisory_xact_lock(:class_id, :object_id)"),
        {"class_id": USER_ACCESS_LOCK_CLASS, "object_id": USER_ACCESS_LOCK_OBJECT},
    )


def require_active_admin(actor: User | None) -> User:
    if (
        actor is None
        or not actor.is_active
        or actor.role != UserRole.ADMIN.value
    ):
        raise PermissionDeniedError()
    return actor


def ensure_admin_remains(
    target: User,
    next_role: str,
    next_active: bool,
    active_admin_count: int,
) -> None:
    removing_active_admin = target.role == UserRole.ADMIN.value and target.is_active and (
        next_role != UserRole.ADMIN.value or not next_active
    )
    if removing_active_admin and active_admin_count <= 1:
        raise ConflictError({"field": "role", "reason": "last_active_admin"})
