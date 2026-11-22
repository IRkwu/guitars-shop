from __future__ import annotations

import logging
from uuid import UUID

from sqlalchemy.orm import Session

from app.database.session import rollback_safely
from app.models.user import User
from app.modules.catalog_admin import publication_service, revision_service
from app.modules.catalog_admin.errors import CatalogPendingRevisionError
from app.modules.catalog_admin.inventory_service import read_resource_detail
from app.modules.catalog_admin.schemas import DiscardRevision, ResourceKind, SaveRevision

logger = logging.getLogger(__name__)


def _discard_quietly(db: Session, actor: User, revision_id: UUID, version: int) -> None:

    try:
        revision_service.discard_revision(
            db,
            actor,
            revision_id,
            DiscardRevision(expected_version=version),
        )
    except Exception:
        logger.warning("catalog_availability_discard_failed", exc_info=True)
        rollback_safely(db, preserve_active_error=False)


def set_availability(
    db: Session,
    actor: User,
    *,
    resource_kind: ResourceKind,
    code: str,
    is_active: bool,
) -> None:

    detail = read_resource_detail(db, resource_kind=resource_kind, code=code)
    if detail.open_revision is not None:
        raise CatalogPendingRevisionError({"resource": resource_kind, "code": code})
    if detail.live_data.get("is_active") is is_active:
        return

    outcome = revision_service._open_revision_with_outcome(db, actor, resource_kind, code)
    if not outcome.created:
        raise CatalogPendingRevisionError({"resource": resource_kind, "code": code})
    opened = outcome.revision
    current_version = opened.version
    try:
        saved = revision_service.save_revision(
            db,
            actor,
            opened.id,
            SaveRevision(expected_version=current_version, data={"is_active": is_active}),
        )
        current_version = saved.version
        publication_service.publish_revision(db, actor, saved.id, saved.version)
    except Exception:
        _discard_quietly(db, actor, opened.id, current_version)
        raise
