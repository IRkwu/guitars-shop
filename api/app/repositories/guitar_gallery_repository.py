from __future__ import annotations

from collections.abc import Mapping, Sequence
from typing import Any
from uuid import UUID

from sqlalchemy.orm import Session

from app.models.guitar_gallery_photo import GuitarGalleryPhoto
from app.models.guitar_gallery_revision import GuitarGalleryRevision


def read_photos(
    db: Session,
    guitar_id: int,
    for_update: bool = False,
) -> list[GuitarGalleryPhoto]:
    query = (
        db.query(GuitarGalleryPhoto)
        .filter(GuitarGalleryPhoto.guitar_id == guitar_id)
        .order_by(GuitarGalleryPhoto.position, GuitarGalleryPhoto.photo_id)
        .populate_existing()
    )
    if for_update:
        query = query.with_for_update()
    return query.all()


def read_revision_gallery(
    db: Session,
    revision_id: UUID,
    for_update: bool = False,
) -> GuitarGalleryRevision | None:
    query = (
        db.query(GuitarGalleryRevision)
        .filter(GuitarGalleryRevision.revision_id == revision_id)
        .populate_existing()
    )
    if for_update:
        query = query.with_for_update()
    return query.first()


def write_revision_gallery(
    db: Session,
    revision_id: UUID,
    gallery: dict[str, Any],
    baseline_gallery: dict[str, Any] | None,
) -> GuitarGalleryRevision:
    row = read_revision_gallery(db, revision_id, for_update=True)
    if row is None:
        row = GuitarGalleryRevision(
            revision_id=revision_id,
            gallery=gallery,
            baseline_gallery=baseline_gallery,
        )
        db.add(row)
    else:
        row.gallery = gallery
        row.baseline_gallery = baseline_gallery
    db.flush()
    return row


def replace_photos(
    db: Session,
    guitar_id: int,
    rows: Sequence[Mapping[str, Any]],
) -> list[GuitarGalleryPhoto]:

    db.query(GuitarGalleryPhoto).filter(GuitarGalleryPhoto.guitar_id == guitar_id).delete(
        synchronize_session=False
    )
    db.flush()

    replacements = []
    for row in rows:
        values = dict(row)
        values["guitar_id"] = guitar_id
        replacements.append(GuitarGalleryPhoto(**values))
    db.add_all(replacements)
    db.flush()
    return replacements
