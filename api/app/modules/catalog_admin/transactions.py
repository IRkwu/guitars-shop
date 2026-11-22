from __future__ import annotations

from collections.abc import Callable
from typing import TypeVar

from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session

from app.database.session import rollback_safely
from app.modules.catalog_admin.errors import CatalogIdentityConflictError
from app.repositories.catalog_revision_repository import is_revision_identity_violation

RevisionResult = TypeVar("RevisionResult")


def run_revision_transaction(
    db: Session,
    operation: Callable[[], RevisionResult],
    *,
    identity_conflict_recovery: Callable[[], RevisionResult | None] | None = None,
) -> RevisionResult:

    committed = False
    try:
        try:
            result = operation()
        except CatalogIdentityConflictError as error:
            if identity_conflict_recovery is None:
                raise
            db.rollback()
            recovered = identity_conflict_recovery()
            if recovered is None:
                raise error
            result = recovered
        except IntegrityError as error:
            if not is_revision_identity_violation(error):
                raise
            identity_error = CatalogIdentityConflictError({"resource": "catalog_revision"})
            if identity_conflict_recovery is None:
                raise identity_error from error
            db.rollback()
            recovered = identity_conflict_recovery()
            if recovered is None:
                raise identity_error from error
            result = recovered

        db.commit()
        committed = True
        return result
    finally:
        if not committed:
            rollback_safely(db)
