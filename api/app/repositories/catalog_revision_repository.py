from __future__ import annotations

from collections.abc import Mapping
from typing import Any
from uuid import UUID

from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session

from app.core.integrity import is_expected_unique_violation
from app.models.body import Body
from app.models.catalog_revision import CatalogRevision
from app.models.catalog_revision_event import CatalogRevisionEvent
from app.models.component import Component
from app.models.guitar import Guitar
from app.modules.catalog_admin.errors import CatalogIdentityConflictError

REVISION_UNIQUENESS = (
    ("pk_catalog_revisions", ("id",)),
    ("uq_catalog_revisions_open_guitar", ("guitar_id",)),
    ("uq_catalog_revisions_open_body", ("body_id",)),
    ("uq_catalog_revisions_open_component", ("component_id",)),
    ("uq_catalog_revisions_open_kind_code", ("resource_kind", "code")),
)


def _matches_unique_violation(
    error: IntegrityError,
    *,
    table_name: str,
    constraints: tuple[tuple[str, tuple[str, ...]], ...],
) -> bool:
    return any(
        is_expected_unique_violation(
            error,
            constraint_name=constraint_name,
            table_name=table_name,
            sqlite_columns=columns,
        )
        for constraint_name, columns in constraints
    )


def is_revision_identity_violation(error: IntegrityError) -> bool:

    return _matches_unique_violation(
        error,
        table_name="catalog_revisions",
        constraints=REVISION_UNIQUENESS,
    )


def _identity_conflict(error: IntegrityError, *, details: dict[str, Any]) -> None:
    raise CatalogIdentityConflictError(details) from error


def get_revision(
    db: Session,
    revision_id: UUID,
    for_update: bool = False,
) -> CatalogRevision | None:
    query = db.query(CatalogRevision).filter(CatalogRevision.id == revision_id).populate_existing()
    if for_update:
        query = query.with_for_update()
    return query.first()


def find_open_revision(
    db: Session,
    kind: str,
    code: str | None,
    for_update: bool = False,
) -> CatalogRevision | None:
    if code is None:
        return None
    query = (
        db.query(CatalogRevision)
        .filter(
            CatalogRevision.resource_kind == kind,
            CatalogRevision.code == code,
            CatalogRevision.status == "open",
        )
        .populate_existing()
    )
    if for_update:
        query = query.with_for_update()
    return query.first()


def find_open_revision_for_canonical(
    db: Session,
    kind: str,
    canonical_id: int,
) -> CatalogRevision | None:

    id_column_name = {
        "guitar": "guitar_id",
        "body": "body_id",
        "component": "component_id",
    }.get(kind)
    if id_column_name is None:
        raise ValueError("kind must be guitar, body, or component.")
    id_column = getattr(CatalogRevision, id_column_name)
    return (
        db.query(CatalogRevision)
        .filter(
            CatalogRevision.resource_kind == kind,
            CatalogRevision.status == "open",
            id_column == canonical_id,
        )
        .populate_existing()
        .first()
    )


def find_open_revision_for_canonical_code(
    db: Session,
    kind: str,
    code: str,
) -> CatalogRevision | None:

    model_and_column = {
        "guitar": (Guitar, CatalogRevision.guitar_id),
        "body": (Body, CatalogRevision.body_id),
        "component": (Component, CatalogRevision.component_id),
    }.get(kind)
    if model_and_column is None:
        raise ValueError("kind must be guitar, body, or component.")
    model, revision_id_column = model_and_column
    return (
        db.query(CatalogRevision)
        .join(model, revision_id_column == model.id)
        .filter(
            CatalogRevision.resource_kind == kind,
            CatalogRevision.status == "open",
            model.code == code,
        )
        .populate_existing()
        .first()
    )


def insert_revision(
    db: Session,
    values: Mapping[str, object],
) -> CatalogRevision:
    revision = CatalogRevision(**dict(values))
    db.add(revision)
    try:
        db.flush()
    except IntegrityError as error:
        if _matches_unique_violation(
            error,
            table_name="catalog_revisions",
            constraints=REVISION_UNIQUENESS,
        ):
            _identity_conflict(error, details={"resource": "catalog_revision"})
        raise
    return revision


def append_revision_event(
    db: Session,
    values: Mapping[str, object],
) -> CatalogRevisionEvent:
    event = CatalogRevisionEvent(**dict(values))
    db.add(event)
    db.flush()
    return event
