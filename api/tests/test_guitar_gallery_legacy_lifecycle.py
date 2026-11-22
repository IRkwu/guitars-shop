from __future__ import annotations

import copy
import unittest
from contextlib import ExitStack
from datetime import datetime, timezone
from types import SimpleNamespace
from unittest.mock import patch
from uuid import uuid4

from pydantic import ValidationError

from app.core.errors import ApplicationError
from app.modules.catalog_admin import gallery_service, publication_service, revision_service
from app.modules.catalog_admin.gallery_values import legacy_photo_id
from app.modules.catalog_admin.schemas import (
    DiscardRevision,
    GalleryWrite,
    RebaseRevision,
    RestoreRevision,
    SaveRevision,
)
from app.repositories import catalog_revision_repository, guitar_gallery_repository


class _FakeSession:
    def __init__(self) -> None:
        self.commit_count = 0
        self.rollback_count = 0

    def flush(self) -> None:
        pass

    def refresh(self, value: object, **_kwargs: object) -> None:
        value.updated_at = datetime.now(timezone.utc)  # type: ignore[attr-defined]

    def commit(self) -> None:
        self.commit_count += 1

    def rollback(self) -> None:
        self.rollback_count += 1


class GuitarGalleryLegacyLifecycleTests(unittest.TestCase):
    def setUp(self) -> None:
        self.code = "legacy-lifecycle-guitar"
        self.old_url = "https://catalog.example/legacy-original.webp"
        self.new_url = "https://catalog.example/legacy-replacement.webp"
        self.old_id = legacy_photo_id(self.code, self.old_url)
        self.new_id = legacy_photo_id(self.code, self.new_url)
        self.revision_id = uuid4()
        self.actor = SimpleNamespace(id=7)
        self.db = _FakeSession()
        self.live_data: dict[str, object] = {
            "code": self.code,
            "model": "Legacy Lifecycle",
            "brand": "Fender",
            "description": "Guitarra legacy para probar todo el ciclo.",
            "purchase_price": 100,
            "sale_price": 200,
            "liquidation_price": None,
            "purchase_date": None,
            "wood_type": "Arce",
            "image_link": self.old_url,
            "color": "Negro",
            "stock": 2,
            "is_custom": False,
            "is_active": True,
            "fret_count": 22,
        }
        self.canonical = SimpleNamespace(
            id=11,
            code=self.code,
            image_link=self.old_url,
            stock=2,
            is_custom=False,
            is_active=True,
            model="Legacy Lifecycle",
        )
        self.revision = SimpleNamespace(
            id=self.revision_id,
            resource_kind="guitar",
            code=self.code,
            guitar_id=self.canonical.id,
            body_id=None,
            component_id=None,
            payload=copy.deepcopy(self.live_data),
            baseline_data=copy.deepcopy(self.live_data),
            baseline_stock=2,
            version=3,
            status="open",
            primary_asset_id=None,
            created_by=7,
            updated_by=7,
            created_at=datetime(2026, 10, 10, tzinfo=timezone.utc),
            updated_at=datetime(2026, 10, 10, tzinfo=timezone.utc),
            publication_result=None,
        )
        original = {
            "photos": [
                {
                    "id": self.old_id,
                    "asset_id": None,
                    "legacy_url": self.old_url,
                    "alt_text": "Portada original",
                }
            ],
            "cover_id": self.old_id,
        }
        self.sidecar = SimpleNamespace(
            revision_id=self.revision_id,
            gallery=copy.deepcopy(original),
            baseline_gallery=copy.deepcopy(original),
        )
        self.live_gallery = copy.deepcopy(original)
        self.sidecar_writes: list[tuple[object, object]] = []
        self.events: list[dict[str, object]] = []

    def _read_revision(self, _db: object, revision_id: object, **_kwargs: object) -> object:
        return self.revision if revision_id == self.revision_id else None

    def _read_sidecar(
        self,
        _db: object,
        revision_id: object,
        *,
        for_update: bool = False,
    ) -> object | None:
        if revision_id != self.revision_id or self.sidecar.revision_id != self.revision_id:
            return None
        return self.sidecar

    def _write_sidecar(
        self,
        _db: object,
        revision_id: object,
        gallery: object,
        baseline: object,
    ) -> None:
        if revision_id != self.revision_id:
            raise AssertionError("write used a different revision id")
        self.sidecar_writes.append((copy.deepcopy(gallery), copy.deepcopy(baseline)))
        self.sidecar.gallery = copy.deepcopy(gallery)
        self.sidecar.baseline_gallery = copy.deepcopy(baseline)

    def _live_rows(self, _db: object, guitar_id: int, *, for_update: bool = False) -> list[SimpleNamespace]:
        if guitar_id != self.canonical.id:
            return []
        cover_id = self.live_gallery["cover_id"]
        return [
            SimpleNamespace(
                photo_id=photo["id"],
                position=index,
                asset_id=None,
                legacy_url=photo["legacy_url"],
                alt_text=photo["alt_text"],
                is_cover=photo["id"] == cover_id,
            )
            for index, photo in enumerate(self.live_gallery["photos"])
        ]

    def _replace_live_rows(self, _db: object, guitar_id: int, rows: list[dict[str, object]]) -> None:
        if guitar_id != self.canonical.id:
            raise AssertionError("publish used a different guitar id")
        photos = [
            {
                "id": row["photo_id"],
                "asset_id": None if row["asset_id"] is None else str(row["asset_id"]),
                "legacy_url": row["legacy_url"],
                "alt_text": row["alt_text"],
            }
            for row in rows
        ]
        cover = next((row["photo_id"] for row in rows if row["is_cover"] is True), None)
        self.live_gallery = {"photos": photos, "cover_id": cover}

    def _persist_catalog_record(self, _db: object, **kwargs: object) -> object:
        data = copy.deepcopy(kwargs["validated_data"])
        assert isinstance(data, dict)
        self.live_data = data
        self.canonical.image_link = data["image_link"]
        self.canonical.stock = data["stock"]
        return self.canonical

    def _rebase_request(self, image_link: str) -> RebaseRevision:
        live = gallery_service.live_comparison_snapshot(self.live_data, self.live_gallery)
        return RebaseRevision(
            expected_version=self.revision.version,
            reviewed_live_token=revision_service.reviewed_live_token(live),
            resolved_data={**self.revision.payload, "image_link": image_link},
        )

    def _patched_services(self) -> ExitStack:
        stack = ExitStack()
        stack.enter_context(patch.object(catalog_revision_repository, "get_revision", side_effect=self._read_revision))
        stack.enter_context(patch.object(catalog_revision_repository, "find_open_revision", return_value=None))
        stack.enter_context(
            patch.object(catalog_revision_repository, "find_open_revision_for_canonical", return_value=None)
        )
        stack.enter_context(
            patch.object(
                catalog_revision_repository,
                "append_revision_event",
                side_effect=lambda _db, event: self.events.append(dict(event)),
            )
        )
        stack.enter_context(patch.object(guitar_gallery_repository, "read_revision_gallery", side_effect=self._read_sidecar))
        stack.enter_context(patch.object(guitar_gallery_repository, "write_revision_gallery", side_effect=self._write_sidecar))
        stack.enter_context(patch.object(guitar_gallery_repository, "read_photos", side_effect=self._live_rows))
        stack.enter_context(patch.object(guitar_gallery_repository, "replace_photos", side_effect=self._replace_live_rows))
        stack.enter_context(patch.object(revision_service, "_canonical_by_code", return_value=None))
        stack.enter_context(patch.object(revision_service, "_canonical_by_id", return_value=self.canonical))
        stack.enter_context(
            patch.object(revision_service, "snapshot_catalog_record", side_effect=lambda *_a, **_k: copy.deepcopy(self.live_data))
        )
        stack.enter_context(patch.object(publication_service, "_load_canonical", return_value=self.canonical))
        stack.enter_context(patch.object(publication_service, "_ensure_code_available"))
        stack.enter_context(
            patch.object(
                publication_service,
                "lock_publication_inventory",
                return_value=SimpleNamespace(canonical=self.canonical),
            )
        )
        stack.enter_context(
            patch.object(
                publication_service,
                "snapshot_catalog_record",
                side_effect=lambda *_a, **_k: copy.deepcopy(self.live_data),
            )
        )
        stack.enter_context(patch.object(publication_service, "validate_publication_compatibility"))
        stack.enter_context(patch.object(publication_service, "persist_catalog_record", side_effect=self._persist_catalog_record))
        stack.enter_context(patch.object(publication_service, "_apply_binding_change"))
        return stack

    def _accept_legacy_replacement(self) -> None:
        saved = revision_service.save_revision(
            self.db,
            self.actor,
            self.revision_id,
            SaveRevision(expected_version=self.revision.version, data={"image_link": self.new_url}),
            include_gallery=True,
        )
        self.assertEqual(saved.version, 4)
        self.assertEqual(self.revision.baseline_data["image_link"], self.old_url)
        self.assertEqual(self.sidecar.baseline_gallery["photos"][0]["legacy_url"], self.old_url)
        self.assertEqual(self.sidecar.gallery["photos"][0]["id"], self.new_id)

    def test_replacement_survives_metadata_save_and_publication(self) -> None:
        with self._patched_services():
            self._accept_legacy_replacement()
            reread = revision_service.read_revision(self.db, self.revision_id, include_gallery=True)
            self.assertEqual(reread.gallery.photos[0].id, self.new_id)

            saved = revision_service.save_revision(
                self.db,
                self.actor,
                self.revision_id,
                SaveRevision(
                    expected_version=4,
                    data={"description": "Descripción actualizada tras reemplazar la portada."},
                ),
                include_gallery=True,
            )
            self.assertEqual(saved.version, 5)
            self.assertEqual(self.revision.payload["image_link"], self.new_url)
            self.assertEqual(self.sidecar.gallery["photos"][0]["id"], self.new_id)
            self.assertEqual(self.sidecar.baseline_gallery["photos"][0]["id"], self.old_id)

            publication_service.publish_revision(self.db, self.actor, self.revision_id, 5)

        self.assertEqual(self.revision.status, "published")
        self.assertEqual(self.revision.payload["image_link"], self.new_url)
        self.assertEqual(self.live_data["image_link"], self.new_url)
        self.assertEqual(self.canonical.image_link, self.new_url)
        self.assertEqual(self.live_gallery["cover_id"], self.new_id)
        self.assertEqual(self.live_gallery["photos"][0]["id"], self.new_id)
        self.assertEqual(self.live_gallery["photos"][0]["legacy_url"], self.new_url)
        self.assertEqual(self.sidecar.gallery, self.live_gallery)
        self.assertEqual(self.sidecar.baseline_gallery["photos"][0]["legacy_url"], self.old_url)

    def test_rebase_entry_then_save_and_publish_requires_review_token_and_version(self) -> None:
        with self.assertRaises(ValidationError):
            RebaseRevision(resolved_data=self.live_data, reviewed_live_token="token")
        with self.assertRaises(ValidationError):
            RebaseRevision(expected_version=3, resolved_data=self.live_data)

        with self._patched_services():
            rebased = revision_service.rebase_revision(
                self.db,
                self.actor,
                self.revision_id,
                self._rebase_request(self.new_url),
                include_gallery=True,
            )
            self.assertEqual(rebased.version, 4)
            self.assertEqual(self.revision.baseline_data["image_link"], self.old_url)
            self.assertEqual(self.sidecar.baseline_gallery["photos"][0]["legacy_url"], self.old_url)
            saved = revision_service.save_revision(
                self.db,
                self.actor,
                self.revision_id,
                SaveRevision(expected_version=4, data={"description": "Guardado después del rebase."}),
            )
            self.assertEqual(saved.version, 5)
            publication_service.publish_revision(self.db, self.actor, self.revision_id, 5)

        self.assertEqual(self.revision.status, "published")
        self.assertEqual(self.live_data["image_link"], self.new_url)
        self.assertEqual(self.live_gallery["cover_id"], self.new_id)
        self.assertEqual(self.sidecar.baseline_gallery["photos"][0]["id"], self.old_id)

    def test_restore_and_exact_saved_legacy_id_reuse_keep_the_draft_origin(self) -> None:
        with self._patched_services():
            self._accept_legacy_replacement()
            reread = revision_service.read_revision(
                self.db,
                self.revision_id,
                include_gallery=True,
            )
            self.assertEqual(reread.gallery.photos[0].id, self.new_id)
            revision_service.discard_revision(
                self.db,
                self.actor,
                self.revision_id,
                DiscardRevision(expected_version=4),
            )
            self.assertEqual(self.revision.status, "discarded")
            revision_service.read_revision(self.db, self.revision_id, include_gallery=True)
            restored = revision_service.restore_revision(
                self.db,
                self.actor,
                self.revision_id,
                RestoreRevision(expected_version=5),
                include_gallery=True,
            )
            self.assertEqual(restored.status, "open")
            self.assertEqual(restored.gallery.photos[0].id, self.new_id)
            self.assertEqual(self.sidecar.baseline_gallery["photos"][0]["id"], self.old_id)

            exact_reuse = revision_service.save_revision(
                self.db,
                self.actor,
                self.revision_id,
                SaveRevision(
                    expected_version=6,
                    data={},
                    gallery={
                        "photos": [{"id": self.new_id, "asset_id": None, "alt_text": "Portada aprobada"}],
                        "cover_id": self.new_id,
                    },
                ),
            )
            self.assertEqual(exact_reuse.data["image_link"], self.new_url)
            self.assertEqual(self.sidecar.gallery["photos"][0]["legacy_url"], self.new_url)

            writes_before_invalid = len(self.sidecar_writes)
            commits_before_invalid = self.db.commit_count
            invented_id = legacy_photo_id(self.code, "https://catalog.example/not-persisted.webp")
            with self.assertRaises(ApplicationError) as error:
                revision_service.save_revision(
                    self.db,
                    self.actor,
                    self.revision_id,
                    SaveRevision(
                        expected_version=7,
                        data={},
                        gallery={
                            "photos": [{"id": invented_id, "asset_id": None, "alt_text": "inventada"}],
                            "cover_id": invented_id,
                        },
                    ),
                )
            self.assertEqual(error.exception.status_code, 422)
            self.assertEqual(len(self.sidecar_writes), writes_before_invalid)
            self.assertEqual(self.db.commit_count, commits_before_invalid)

        with self.assertRaises(ValidationError):
            GalleryWrite(
                photos=[
                    {
                        "id": self.new_id,
                        "asset_id": None,
                        "legacy_url": self.new_url,
                        "alt_text": "URL no permitida en GalleryWrite",
                    }
                ],
                cover_id=self.new_id,
            )

    def test_foreign_draft_guitar_and_corrupt_persisted_hash_are_not_trusted(self) -> None:
        with self._patched_services():
            self._accept_legacy_replacement()
            original_sidecar_revision_id = self.sidecar.revision_id
            self.sidecar.revision_id = uuid4()
            writes_before = len(self.sidecar_writes)
            with self.assertRaises(ApplicationError):
                revision_service.save_revision(
                    self.db,
                    self.actor,
                    self.revision_id,
                    SaveRevision(expected_version=4, data={"description": "No aceptar otro borrador."}),
                )
            self.assertEqual(len(self.sidecar_writes), writes_before)
            self.sidecar.revision_id = original_sidecar_revision_id

            foreign_id = legacy_photo_id("another-guitar", self.new_url)
            self.sidecar.gallery = {
                "photos": [
                    {
                        "id": foreign_id,
                        "asset_id": None,
                        "legacy_url": self.new_url,
                        "alt_text": "origen de otra guitarra",
                    }
                ],
                "cover_id": foreign_id,
            }
            with self.assertRaises(ApplicationError):
                revision_service.save_revision(
                    self.db,
                    self.actor,
                    self.revision_id,
                    SaveRevision(expected_version=4, data={"description": "No aceptar otro código."}),
                )

            bad_hash_id = "legacy:" + "0" * 64
            self.sidecar.gallery = {
                "photos": [
                    {
                        "id": bad_hash_id,
                        "asset_id": None,
                        "legacy_url": self.new_url,
                        "alt_text": "hash corrupto",
                    }
                ],
                "cover_id": bad_hash_id,
            }
            with self.assertRaises(ApplicationError) as corrupt:
                revision_service.save_revision(
                    self.db,
                    self.actor,
                    self.revision_id,
                    SaveRevision(expected_version=4, data={"description": "No aceptar hash corrupto."}),
                )
            self.assertEqual(corrupt.exception.status_code, 422)
            self.assertEqual(len(self.sidecar_writes), writes_before)

            self.sidecar.gallery = {
                "photos": [
                    {
                        "id": self.new_id,
                        "asset_id": None,
                        "legacy_url": None,
                        "alt_text": "snapshot corrupto",
                    }
                ],
                "cover_id": self.new_id,
            }
            with self.assertRaises(ApplicationError) as malformed:
                revision_service.save_revision(
                    self.db,
                    self.actor,
                    self.revision_id,
                    SaveRevision(expected_version=4, data={"description": "No aceptar snapshot corrupto."}),
                )
            self.assertEqual(malformed.exception.status_code, 422)
            self.assertEqual(len(self.sidecar_writes), writes_before)

    def test_resolver_stays_strict_without_a_persisted_draft_context(self) -> None:
        proposal = GalleryWrite(
            photos=[{"id": self.new_id, "asset_id": None, "alt_text": "sin contexto"}],
            cover_id=self.new_id,
        )
        with self.assertRaises(ApplicationError) as error:
            gallery_service.resolve_gallery_write(
                self.db,
                self.revision,
                proposal,
                self.sidecar.baseline_gallery,
                self.live_gallery,
            )
        self.assertEqual(error.exception.status_code, 422)

    def test_baseline_legacy_reference_that_disappeared_from_live_stays_rejected(self) -> None:
        with self._patched_services():
            self._accept_legacy_replacement()
            self.live_gallery = {"photos": [], "cover_id": None}
            self.canonical.image_link = None
            writes_before = len(self.sidecar_writes)
            with self.assertRaises(ApplicationError) as error:
                revision_service.save_revision(
                    self.db,
                    self.actor,
                    self.revision_id,
                    SaveRevision(
                        expected_version=4,
                        data={},
                        gallery={
                            "photos": [{"id": self.old_id, "asset_id": None, "alt_text": "histórica"}],
                            "cover_id": self.old_id,
                        },
                    ),
                )
            self.assertEqual(error.exception.status_code, 422)
            self.assertEqual(len(self.sidecar_writes), writes_before)


if __name__ == "__main__":
    unittest.main()
