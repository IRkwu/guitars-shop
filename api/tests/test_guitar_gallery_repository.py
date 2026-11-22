from __future__ import annotations

import unittest
from types import SimpleNamespace
from unittest.mock import patch
from uuid import uuid4

from app.models.guitar_gallery_photo import GuitarGalleryPhoto
from app.models.guitar_gallery_revision import GuitarGalleryRevision
from app.repositories import guitar_gallery_repository


class _Query:
    def __init__(self, session: "_Session", model: type[object]) -> None:
        self.session = session
        self.model = model
        self.locked = False

    def filter(self, *_criteria: object) -> "_Query":
        return self

    def order_by(self, *_columns: object) -> "_Query":
        return self

    def populate_existing(self) -> "_Query":
        return self

    def with_for_update(self) -> "_Query":
        self.locked = True
        self.session.events.append("lock")
        return self

    def all(self) -> list[object]:
        return list(self.session.photos)

    def first(self) -> object | None:
        return self.session.sidecar

    def delete(self, *, synchronize_session: bool) -> int:
        self.session.events.append(("delete", synchronize_session))
        return len(self.session.photos)


class _Session:
    def __init__(self) -> None:
        self.photos: list[object] = []
        self.sidecar: object | None = None
        self.events: list[object] = []
        self.queries: list[_Query] = []
        self.commits = 0

    def query(self, model: type[object]) -> _Query:
        query = _Query(self, model)
        self.queries.append(query)
        return query

    def add(self, row: object) -> None:
        self.events.append(("add", row))
        self.sidecar = row

    def add_all(self, rows: list[object]) -> None:
        self.events.append(("add_all", rows))
        self.photos.extend(rows)

    def flush(self) -> None:
        self.events.append("flush")

    def commit(self) -> None:
        self.commits += 1


class _Column:
    def __eq__(self, _other: object) -> object:
        return object()


class _PhotoRow:
    guitar_id = _Column()

    def __init__(self, **values: object) -> None:
        self.__dict__.update(values)


class GuitarGalleryRepositoryTests(unittest.TestCase):
    def test_reads_lock_gallery_rows_only_when_requested(self) -> None:
        db = _Session()
        db.photos = [SimpleNamespace(photo_id="asset:photo")]

        photos = guitar_gallery_repository.read_photos(db, 7)
        self.assertEqual(photos, db.photos)
        self.assertIs(db.queries[-1].model, GuitarGalleryPhoto)
        self.assertFalse(db.queries[-1].locked)

        photos = guitar_gallery_repository.read_photos(db, 7, for_update=True)
        self.assertEqual(photos, db.photos)
        self.assertIs(db.queries[-1].model, GuitarGalleryPhoto)
        self.assertTrue(db.queries[-1].locked)

        sidecar = SimpleNamespace(revision_id=uuid4())
        db.sidecar = sidecar
        self.assertIs(
            guitar_gallery_repository.read_revision_gallery(db, sidecar.revision_id),
            sidecar,
        )
        self.assertIs(db.queries[-1].model, GuitarGalleryRevision)
        self.assertFalse(db.queries[-1].locked)

        self.assertIs(
            guitar_gallery_repository.read_revision_gallery(db, sidecar.revision_id, for_update=True),
            sidecar,
        )
        self.assertIs(db.queries[-1].model, GuitarGalleryRevision)
        self.assertTrue(db.queries[-1].locked)

    def test_write_revision_gallery_locks_updates_and_flushes_without_commit(self) -> None:
        db = _Session()
        revision_id = uuid4()
        existing = SimpleNamespace(revision_id=revision_id, gallery={"photos": []}, baseline_gallery=None)
        db.sidecar = existing

        result = guitar_gallery_repository.write_revision_gallery(
            db,
            revision_id,
            {"photos": ["current"]},
            {"photos": ["baseline"]},
        )

        self.assertIs(result, existing)
        self.assertEqual(existing.gallery, {"photos": ["current"]})
        self.assertEqual(existing.baseline_gallery, {"photos": ["baseline"]})
        self.assertTrue(db.queries[-1].locked)
        self.assertEqual(db.events, ["lock", "flush"])
        self.assertEqual(db.commits, 0)

    def test_replace_photos_flushes_delete_before_ordered_insert_and_never_commits(self) -> None:
        db = _Session()
        rows = [
            {"photo_id": "asset:first", "position": 0, "asset_id": uuid4(), "is_cover": True},
            {"photo_id": "asset:second", "position": 1, "asset_id": uuid4(), "is_cover": False},
        ]

        with patch.object(guitar_gallery_repository, "GuitarGalleryPhoto", _PhotoRow):
            replacements = guitar_gallery_repository.replace_photos(db, 11, rows)

        self.assertEqual(
            [event if isinstance(event, str) else event[0] for event in db.events],
            ["delete", "flush", "add_all", "flush"],
        )
        self.assertEqual(db.events[0], ("delete", False))
        self.assertEqual([row.photo_id for row in replacements], ["asset:first", "asset:second"])
        self.assertEqual([row.position for row in replacements], [0, 1])
        self.assertIs(db.events[2][1], replacements)
        self.assertEqual(db.commits, 0)


if __name__ == "__main__":
    unittest.main()
