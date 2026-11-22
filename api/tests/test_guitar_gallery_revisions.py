from __future__ import annotations

import copy
import inspect
import unittest
from contextlib import ExitStack
from datetime import datetime, timezone
from types import SimpleNamespace
from unittest.mock import patch
from uuid import uuid4

from pydantic import ValidationError

from app.core.errors import ApplicationError
from app.modules.catalog_admin import gallery_service, inventory_service, revision_service
from app.modules.catalog_admin.errors import (
    CatalogImageInvalidError,
    CatalogLiveConflictError,
    CatalogRevisionStaleError,
)
from app.modules.catalog_admin.gallery_values import asset_photo_id, legacy_photo_id
from app.modules.catalog_admin.inventory_query import _guitar_rows
from app.modules.catalog_admin.schemas import (
    AdminGalleryRead,
    DiscardRevision,
    GalleryRevisionRead,
    InventoryItem,
    RebaseRevision,
    RestoreRevision,
    RevisionRead,
    SaveRevision,
)
from app.repositories import catalog_revision_repository, guitar_gallery_repository


class _FakeSession:
    def __init__(self) -> None:
        self.flush_count = 0
        self.commit_count = 0
        self.rollback_count = 0

    def flush(self) -> None:
        self.flush_count += 1

    def refresh(self, value: object, **_kwargs: object) -> None:
        value.updated_at = datetime.now(timezone.utc)  # type: ignore[attr-defined]

    def commit(self) -> None:
        self.commit_count += 1

    def rollback(self) -> None:
        self.rollback_count += 1


class GuitarGalleryRevisionTests(unittest.TestCase):
    def setUp(self) -> None:
        self.db = _FakeSession()
        self.actor = SimpleNamespace(id=7)
        self.revision_id = uuid4()
        self.canonical = SimpleNamespace(
            id=12,
            code="guitar-12",
            image_link="https://catalog.example/cover.webp",
            stock=3,
            is_custom=False,
        )
        self.baseline_data = {
            "code": "guitar-12",
            "description": "Descripción anterior de guitarra",
            "image_link": "https://catalog.example/cover.webp",
            "is_custom": False,
            "stock": 3,
        }
        self.revision = SimpleNamespace(
            id=self.revision_id,
            resource_kind="guitar",
            code="guitar-12",
            guitar_id=12,
            body_id=None,
            component_id=None,
            payload=copy.deepcopy(self.baseline_data),
            baseline_data=copy.deepcopy(self.baseline_data),
            baseline_stock=3,
            version=3,
            status="open",
            primary_asset_id=None,
            created_by=7,
            updated_by=7,
            created_at=datetime(2026, 10, 10, tzinfo=timezone.utc),
            updated_at=datetime(2026, 10, 10, tzinfo=timezone.utc),
            publication_result=None,
        )
        self.first_id = legacy_photo_id("guitar-12", "https://catalog.example/cover.webp")
        self.second_id = legacy_photo_id("guitar-12", "https://catalog.example/detail.webp")
        self.gallery = {
            "photos": [
                {
                    "id": self.first_id,
                    "asset_id": None,
                    "legacy_url": "https://catalog.example/cover.webp",
                    "alt_text": "Portada",
                },
                {
                    "id": self.second_id,
                    "asset_id": None,
                    "legacy_url": "https://catalog.example/detail.webp",
                    "alt_text": "Detalle",
                },
            ],
            "cover_id": self.first_id,
        }
        self.sidecar = SimpleNamespace(
            revision_id=self.revision_id,
            gallery=copy.deepcopy(self.gallery),
            baseline_gallery=copy.deepcopy(self.gallery),
        )
        self.events: list[dict[str, object]] = []

    def _gallery_patches(self, stack: ExitStack) -> None:
        stack.enter_context(
            patch.object(
                guitar_gallery_repository,
                "read_revision_gallery",
                return_value=self.sidecar,
            )
        )
        stack.enter_context(
            patch.object(
                guitar_gallery_repository,
                "read_photos",
                return_value=[
                    SimpleNamespace(
                        photo_id=self.first_id,
                        position=0,
                        asset_id=None,
                        legacy_url="https://catalog.example/cover.webp",
                        alt_text="Portada",
                        is_cover=True,
                    ),
                    SimpleNamespace(
                        photo_id=self.second_id,
                        position=1,
                        asset_id=None,
                        legacy_url="https://catalog.example/detail.webp",
                        alt_text="Detalle",
                        is_cover=False,
                    ),
                ],
            )
        )

    def _persistence_patches(self, stack: ExitStack) -> None:
        stack.enter_context(
            patch.object(catalog_revision_repository, "get_revision", return_value=self.revision)
        )
        stack.enter_context(
            patch.object(
                catalog_revision_repository,
                "append_revision_event",
                side_effect=lambda _db, event: self.events.append(dict(event)),
            )
        )
        stack.enter_context(
            patch.object(catalog_revision_repository, "find_open_revision", return_value=None)
        )
        stack.enter_context(patch.object(revision_service, "_canonical_by_code", return_value=None))
        stack.enter_context(
            patch.object(revision_service, "_canonical_by_id", return_value=self.canonical)
        )

    def _rows_for_gallery(self, gallery: dict[str, object]) -> list[SimpleNamespace]:
        photos = gallery["photos"]
        cover_id = gallery["cover_id"]
        return [
            SimpleNamespace(
                photo_id=photo["id"],
                position=index,
                asset_id=None,
                legacy_url=photo["legacy_url"],
                alt_text=photo["alt_text"],
                is_cover=photo["id"] == cover_id,
            )
            for index, photo in enumerate(photos)
        ]

    def test_gallery_omission_and_clear_are_distinct(self) -> None:
        omitted = SaveRevision(expected_version=3, data={"description": "Nueva descripción"})
        cleared = SaveRevision(
            expected_version=3,
            data={},
            gallery={"photos": [], "cover_id": None},
        )

        self.assertNotIn("gallery", omitted.__fields_set__)
        self.assertIn("gallery", cleared.__fields_set__)
        self.assertEqual(cleared.gallery.photos, [])
        with self.assertRaises(ValidationError):
            SaveRevision(expected_version=3, data={}, gallery=None)

    def test_reopening_legacy_revision_initializes_sidecar_from_history(self) -> None:
        historical_image = "https://catalog.example/historical-cover.webp"
        self.revision.baseline_data["image_link"] = historical_image
        self.revision.payload["image_link"] = historical_image
        self.canonical.image_link = "https://catalog.example/current-live-cover.webp"
        lock_order: list[str] = []
        writes: list[tuple[dict[str, object], dict[str, object] | None]] = []

        def get_revision(_db: object, _revision_id: object, for_update: bool = False) -> object:
            if for_update:
                lock_order.append("revision")
            return self.revision

        def lock_canonical(_db: object, kind: str, canonical_id: int) -> object:
            self.assertEqual(kind, "guitar")
            self.assertEqual(canonical_id, self.canonical.id)
            lock_order.append("canonical")
            return self.canonical

        def read_sidecar(_db: object, _revision_id: object, for_update: bool = False) -> None:
            self.assertTrue(for_update)
            lock_order.append("sidecar")
            return None

        def write_sidecar(
            _db: object,
            _revision_id: object,
            gallery: dict[str, object],
            baseline: dict[str, object] | None,
        ) -> None:
            writes.append((copy.deepcopy(gallery), copy.deepcopy(baseline)))

        with ExitStack() as stack:
            stack.enter_context(
                patch.object(
                    catalog_revision_repository,
                    "find_open_revision_for_canonical_code",
                    return_value=self.revision,
                )
            )
            stack.enter_context(
                patch.object(catalog_revision_repository, "get_revision", side_effect=get_revision)
            )
            stack.enter_context(
                patch.object(revision_service, "_canonical_by_id", side_effect=lock_canonical)
            )
            stack.enter_context(
                patch.object(guitar_gallery_repository, "read_revision_gallery", side_effect=read_sidecar)
            )
            stack.enter_context(
                patch.object(guitar_gallery_repository, "write_revision_gallery", side_effect=write_sidecar)
            )
            read_live = stack.enter_context(patch.object(gallery_service, "read_live_gallery"))
            read_photos = stack.enter_context(patch.object(guitar_gallery_repository, "read_photos"))

            reopened = revision_service.open_revision(
                self.db,
                self.actor,
                "guitar",
                "guitar-12",
            )

        historical_id = legacy_photo_id("guitar-12", historical_image)
        expected_gallery = {
            "photos": [
                {
                    "id": historical_id,
                    "asset_id": None,
                    "legacy_url": historical_image,
                    "alt_text": "",
                }
            ],
            "cover_id": historical_id,
        }
        self.assertEqual(reopened.id, self.revision_id)
        self.assertEqual(reopened.version, 3)
        self.assertEqual(writes, [(expected_gallery, expected_gallery)])
        self.assertEqual(lock_order, ["revision", "canonical", "sidecar"])
        read_live.assert_not_called()
        read_photos.assert_not_called()
        self.assertEqual(self.events, [])

    def test_metadata_only_save_preserves_gallery_and_canonical_image(self) -> None:
        request = SaveRevision(
            expected_version=3,
            data={"description": "Nueva descripción suficientemente extensa"},
        )
        writes: list[tuple[object, object]] = []
        with ExitStack() as stack:
            self._persistence_patches(stack)
            self._gallery_patches(stack)
            stack.enter_context(
                patch.object(
                    guitar_gallery_repository,
                    "write_revision_gallery",
                    side_effect=lambda _db, _id, gallery, baseline: writes.append(
                        (copy.deepcopy(gallery), copy.deepcopy(baseline))
                    ),
                )
            )
            saved = revision_service.save_revision(self.db, self.actor, self.revision_id, request)

        self.assertEqual(self.revision.version, 4)
        self.assertEqual(self.revision.payload["description"], "Nueva descripción suficientemente extensa")
        self.assertEqual(self.revision.payload["image_link"], "https://catalog.example/cover.webp")
        self.assertEqual(self.canonical.image_link, "https://catalog.example/cover.webp")
        self.assertEqual(self.sidecar.gallery, self.gallery)
        self.assertEqual(writes, [])
        self.assertEqual([event["event_kind"] for event in self.events], ["saved"])
        self.assertEqual(saved.version, 4)
        self.assertEqual(saved.status, "open")

    def test_gallery_clear_updates_cover_and_keeps_open_revision_pending(self) -> None:
        request = SaveRevision(
            expected_version=3,
            data={},
            gallery={"photos": [], "cover_id": None},
        )
        writes: list[tuple[object, object]] = []

        def record_gallery_write(
            _db: object,
            _revision_id: object,
            gallery: object,
            baseline: object,
        ) -> None:
            writes.append((copy.deepcopy(gallery), copy.deepcopy(baseline)))
            self.sidecar.gallery = copy.deepcopy(gallery)
            self.sidecar.baseline_gallery = copy.deepcopy(baseline)

        with ExitStack() as stack:
            self._persistence_patches(stack)
            self._gallery_patches(stack)
            stack.enter_context(
                patch.object(
                    guitar_gallery_repository,
                    "write_revision_gallery",
                    side_effect=record_gallery_write,
                )
            )
            saved = revision_service.save_revision(self.db, self.actor, self.revision_id, request)

        self.assertIsNone(self.revision.payload["image_link"])
        self.assertIsNone(self.revision.primary_asset_id)
        self.assertEqual(writes[0][0], {"photos": [], "cover_id": None})
        self.assertEqual(writes[0][1], self.gallery)
        self.assertTrue(saved.gallery_available)
        self.assertEqual(saved.gallery.photos, [])
        self.assertEqual(saved.status, "open")

    def test_legacy_cover_change_or_clear_rejects_multi_photo_gallery_before_mutation(self) -> None:
        for image_link in (None, "https://catalog.example/replacement.webp"):
            with self.subTest(image_link=image_link):
                request = SaveRevision(expected_version=3, data={"image_link": image_link})
                writes: list[object] = []
                with ExitStack() as stack:
                    self._persistence_patches(stack)
                    self._gallery_patches(stack)
                    stack.enter_context(
                        patch.object(
                            guitar_gallery_repository,
                            "write_revision_gallery",
                            side_effect=lambda *_args, target=writes: target.append("write"),
                        )
                    )
                    with self.assertRaises(ApplicationError) as error:
                        revision_service.save_revision(self.db, self.actor, self.revision_id, request)

                self.assertEqual(error.exception.code, "catalog_gallery_upgrade_required")
                self.assertEqual(error.exception.status_code, 409)
                self.assertEqual(writes, [])
                self.assertEqual(self.revision.version, 3)
                self.assertEqual(self.revision.payload["image_link"], self.baseline_data["image_link"])
                self.assertEqual(self.sidecar.gallery, self.gallery)
                self.assertEqual(self.events, [])
                self.assertEqual(self.db.commit_count, 0)

    def test_legacy_noop_image_link_save_preserves_multi_photo_gallery(self) -> None:
        current_url = self.gallery["photos"][0]["legacy_url"]
        request = SaveRevision(expected_version=3, data={"image_link": current_url})
        writes: list[object] = []
        with ExitStack() as stack:
            self._persistence_patches(stack)
            self._gallery_patches(stack)
            stack.enter_context(
                patch.object(
                    guitar_gallery_repository,
                    "write_revision_gallery",
                    side_effect=lambda *_args: writes.append("write"),
                )
            )
            saved = revision_service.save_revision(self.db, self.actor, self.revision_id, request)

        self.assertEqual(saved.data["image_link"], current_url)
        self.assertEqual(self.revision.payload["image_link"], current_url)
        self.assertEqual(self.sidecar.gallery, self.gallery)
        self.assertEqual(writes, [])
        self.assertEqual(self.db.commit_count, 1)

    def test_legacy_single_image_change_replaces_cover_without_appending(self) -> None:
        original_url = "https://catalog.example/cover.webp"
        replacement_url = "https://catalog.example/replacement.webp"
        single_gallery = {
            "photos": [copy.deepcopy(self.gallery["photos"][0])],
            "cover_id": self.first_id,
        }
        self.sidecar.gallery = copy.deepcopy(single_gallery)
        self.sidecar.baseline_gallery = copy.deepcopy(single_gallery)
        request = SaveRevision(expected_version=3, data={"image_link": replacement_url})

        with ExitStack() as stack:
            self._persistence_patches(stack)
            self._gallery_patches(stack)
            stack.enter_context(
                patch.object(
                    guitar_gallery_repository,
                    "read_photos",
                    return_value=self._rows_for_gallery(single_gallery),
                )
            )
            stack.enter_context(
                patch.object(
                    guitar_gallery_repository,
                    "write_revision_gallery",
                    side_effect=lambda _db, _id, gallery, baseline: (
                        setattr(self.sidecar, "gallery", copy.deepcopy(gallery)),
                        setattr(self.sidecar, "baseline_gallery", copy.deepcopy(baseline)),
                    ),
                )
            )
            saved = revision_service.save_revision(self.db, self.actor, self.revision_id, request)

        self.assertEqual(self.revision.payload["image_link"], replacement_url)
        self.assertEqual(self.revision.baseline_data["image_link"], original_url)
        self.assertEqual(len(self.sidecar.gallery["photos"]), 1)
        self.assertEqual(self.sidecar.gallery["cover_id"], legacy_photo_id("guitar-12", replacement_url))
        self.assertEqual(self.sidecar.gallery["photos"][0]["legacy_url"], replacement_url)
        self.assertEqual(saved.data["image_link"], replacement_url)

    def test_rebase_legacy_single_image_change_replaces_cover_without_appending(self) -> None:
        old_url = self.gallery["photos"][0]["legacy_url"]
        replacement_url = "https://catalog.example/rebased.webp"
        single_gallery = {
            "photos": [copy.deepcopy(self.gallery["photos"][0])],
            "cover_id": self.first_id,
        }
        self.sidecar.gallery = copy.deepcopy(single_gallery)
        self.sidecar.baseline_gallery = copy.deepcopy(single_gallery)
        fresh = copy.deepcopy(self.baseline_data)
        fresh["image_link"] = old_url
        token = revision_service.reviewed_live_token(
            gallery_service.live_comparison_snapshot(fresh, single_gallery)
        )
        request = RebaseRevision(
            expected_version=3,
            reviewed_live_token=token,
            resolved_data={
                "code": "guitar-12",
                "description": "Descripción conservada",
                "image_link": replacement_url,
                "is_custom": False,
                "stock": 3,
            },
        )

        with ExitStack() as stack:
            self._persistence_patches(stack)
            self._gallery_patches(stack)
            stack.enter_context(patch.object(revision_service, "snapshot_catalog_record", return_value=fresh))
            stack.enter_context(
                patch.object(
                    guitar_gallery_repository,
                    "read_photos",
                    return_value=self._rows_for_gallery(single_gallery),
                )
            )
            stack.enter_context(
                patch.object(catalog_revision_repository, "find_open_revision_for_canonical", return_value=None)
            )
            stack.enter_context(
                patch.object(
                    guitar_gallery_repository,
                    "write_revision_gallery",
                    side_effect=lambda _db, _id, gallery, baseline: (
                        setattr(self.sidecar, "gallery", copy.deepcopy(gallery)),
                        setattr(self.sidecar, "baseline_gallery", copy.deepcopy(baseline)),
                    ),
                )
            )
            rebased = revision_service.rebase_revision(self.db, self.actor, self.revision_id, request)

        self.assertEqual(rebased.data["image_link"], replacement_url)
        self.assertEqual(self.revision.payload["image_link"], replacement_url)
        self.assertEqual(len(self.sidecar.gallery["photos"]), 1)
        self.assertEqual(self.sidecar.gallery["photos"][0]["legacy_url"], replacement_url)
        self.assertEqual(self.sidecar.baseline_gallery, single_gallery)

    def test_rebase_legacy_cover_change_or_clear_rejects_multi_photo_gallery_before_mutation(self) -> None:
        fresh = copy.deepcopy(self.baseline_data)
        token = revision_service.reviewed_live_token(
            gallery_service.live_comparison_snapshot(fresh, self.gallery)
        )
        for image_link in (None, "https://catalog.example/rebased.webp"):
            with self.subTest(image_link=image_link):
                request = RebaseRevision(
                    expected_version=3,
                    reviewed_live_token=token,
                    resolved_data={
                        "code": "guitar-12",
                        "description": "Descripción conservada",
                        "image_link": image_link,
                        "is_custom": False,
                        "stock": 3,
                    },
                )
                writes: list[str] = []
                with ExitStack() as stack:
                    self._persistence_patches(stack)
                    self._gallery_patches(stack)
                    stack.enter_context(
                        patch.object(revision_service, "snapshot_catalog_record", return_value=fresh)
                    )
                    stack.enter_context(
                        patch.object(
                            catalog_revision_repository,
                            "find_open_revision_for_canonical",
                            return_value=None,
                        )
                    )
                    stack.enter_context(
                        patch.object(
                            guitar_gallery_repository,
                            "write_revision_gallery",
                            side_effect=lambda *_args, target=writes: target.append("write"),
                        )
                    )
                    with self.assertRaises(ApplicationError) as error:
                        revision_service.rebase_revision(self.db, self.actor, self.revision_id, request)

                self.assertEqual(error.exception.code, "catalog_gallery_upgrade_required")
                self.assertEqual(error.exception.status_code, 409)
                self.assertEqual(writes, [])
                self.assertEqual(self.revision.version, 3)
                self.assertEqual(self.revision.payload["image_link"], self.baseline_data["image_link"])
                self.assertEqual(self.sidecar.gallery, self.gallery)
                self.assertEqual(self.events, [])
                self.assertEqual(self.db.commit_count, 0)

    def test_rebase_legacy_noop_image_link_preserves_multi_photo_gallery(self) -> None:
        fresh = copy.deepcopy(self.baseline_data)
        current_url = fresh["image_link"]
        token = revision_service.reviewed_live_token(
            gallery_service.live_comparison_snapshot(fresh, self.gallery)
        )
        request = RebaseRevision(
            expected_version=3,
            reviewed_live_token=token,
            resolved_data={
                "code": "guitar-12",
                "description": "Descripción conservada",
                "image_link": current_url,
                "is_custom": False,
                "stock": 3,
            },
        )
        writes: list[tuple[object, object]] = []

        def record_gallery_write(
            _db: object,
            _revision_id: object,
            gallery: object,
            baseline: object,
        ) -> None:
            writes.append((copy.deepcopy(gallery), copy.deepcopy(baseline)))
            self.sidecar.gallery = copy.deepcopy(gallery)
            self.sidecar.baseline_gallery = copy.deepcopy(baseline)

        with ExitStack() as stack:
            self._persistence_patches(stack)
            self._gallery_patches(stack)
            stack.enter_context(patch.object(revision_service, "snapshot_catalog_record", return_value=fresh))
            stack.enter_context(
                patch.object(
                    catalog_revision_repository,
                    "find_open_revision_for_canonical",
                    return_value=None,
                )
            )
            stack.enter_context(
                patch.object(
                    guitar_gallery_repository,
                    "write_revision_gallery",
                    side_effect=record_gallery_write,
                )
            )
            rebased = revision_service.rebase_revision(self.db, self.actor, self.revision_id, request)

        self.assertEqual(rebased.data["image_link"], current_url)
        self.assertEqual([photo["id"] for photo in self.sidecar.gallery["photos"]], [
            self.first_id,
            self.second_id,
        ])
        self.assertEqual(self.sidecar.gallery["cover_id"], self.first_id)
        self.assertEqual(writes, [(self.gallery, self.gallery)])
        self.assertEqual(self.revision.version, 4)

    def test_historical_guitar_cover_is_only_projected_by_opt_in_read(self) -> None:
        old_url = "https://catalog.example/original.webp"
        historical_url = "https://media.example/api/v1/catalog/media/"
        asset_id = uuid4()
        historical_url += str(asset_id)
        self.revision.primary_asset_id = asset_id
        self.revision.payload["image_link"] = historical_url
        self.revision.baseline_data["image_link"] = old_url
        self.revision.baseline_data["stock"] = 3
        historical_photo_id = asset_photo_id(asset_id)
        historical_photo = {
            "id": historical_photo_id,
            "asset_id": str(asset_id),
            "legacy_url": None,
            "alt_text": "Portada alternativa",
        }
        original_photo = copy.deepcopy(self.gallery["photos"][0])
        self.sidecar.gallery = {
            "photos": [original_photo, historical_photo],
            "cover_id": historical_photo_id,
        }
        self.sidecar.baseline_gallery = {
            "photos": [copy.deepcopy(original_photo), copy.deepcopy(historical_photo)],
            "cover_id": original_photo["id"],
        }
        asset = SimpleNamespace(
            id=asset_id,
            revision_id=uuid4(),
            ready=True,
            mime_type="image/webp",
            byte_size=1024,
            width=1200,
            height=800,
        )

        with ExitStack() as stack:
            self._persistence_patches(stack)
            stack.enter_context(
                patch.object(
                    guitar_gallery_repository,
                    "read_revision_gallery",
                    return_value=self.sidecar,
                )
            )
            stack.enter_context(
                patch.object(revision_service.catalog_media_repository, "get_asset", return_value=asset)
            )
            old_read = revision_service.read_revision(self.db, self.revision_id)
            opt_in_read = revision_service.read_revision(
                self.db,
                self.revision_id,
                include_gallery=True,
            )

        self.assertIsInstance(old_read, RevisionRead)
        self.assertIsNone(old_read.primary_asset)
        self.assertEqual(old_read.data["image_link"], historical_url)
        self.assertIsInstance(opt_in_read, GalleryRevisionRead)
        self.assertEqual(opt_in_read.primary_asset.id, asset_id)
        self.assertEqual(opt_in_read.data["image_link"], historical_url)
        self.assertEqual(opt_in_read.gallery.cover_id, historical_photo_id)

    def test_historical_body_and_component_assets_keep_legacy_baseline_restriction(self) -> None:
        asset_id = uuid4()
        historical_revision_id = uuid4()
        for resource_kind, code, name in (
            ("body", "body-1", "Body One"),
            ("component", "component-1", "Component One"),
        ):
            with self.subTest(resource_kind=resource_kind), self.assertRaises(ValidationError):
                RevisionRead.parse_obj(
                    {
                        "id": uuid4(),
                        "resource_kind": resource_kind,
                        "code": code,
                        "status": "open",
                        "version": 1,
                        "data": {
                            "code": code,
                            "name": name,
                            "image_link": "https://catalog.example/alternate.webp",
                        },
                        "baseline_data": {
                            "code": code,
                            "name": name,
                            "image_link": "https://catalog.example/original.webp",
                        },
                        "baseline_stock": 1,
                        "primary_asset": {
                            "id": asset_id,
                            "revision_id": historical_revision_id,
                            "mime_type": "image/webp",
                            "byte_size": 1024,
                            "width": 1200,
                            "height": 800,
                            "preview_path": f"/api/v1/admin/catalog/media/{asset_id}",
                        },
                        "created_at": datetime(2026, 10, 10, tzinfo=timezone.utc),
                        "updated_at": datetime(2026, 10, 10, tzinfo=timezone.utc),
                        "publication_result": None,
                    }
                )

    def test_save_can_select_historical_alternative_cover_only_from_owned_gallery(self) -> None:
        old_url = self.gallery["photos"][0]["legacy_url"]
        asset_id = uuid4()
        historical_url = f"https://media.example/api/v1/catalog/media/{asset_id}"
        historical_photo_id = asset_photo_id(asset_id)
        historical_photo = {
            "id": historical_photo_id,
            "asset_id": str(asset_id),
            "legacy_url": None,
            "alt_text": "Lado",
        }
        original_photo = copy.deepcopy(self.gallery["photos"][0])
        baseline_gallery = {
            "photos": [original_photo, historical_photo],
            "cover_id": original_photo["id"],
        }
        self.sidecar.gallery = copy.deepcopy(baseline_gallery)
        self.sidecar.baseline_gallery = copy.deepcopy(baseline_gallery)
        self.revision.baseline_data["image_link"] = old_url
        self.revision.payload["image_link"] = old_url
        asset = SimpleNamespace(
            id=asset_id,
            revision_id=uuid4(),
            ready=True,
            mime_type="image/webp",
            byte_size=1024,
            width=1200,
            height=800,
        )
        request = SaveRevision(
            expected_version=3,
            data={"image_link": historical_url},
            gallery={
                "photos": [
                    {"id": original_photo["id"], "asset_id": None, "alt_text": "Portada"},
                    {"id": historical_photo_id, "asset_id": str(asset_id), "alt_text": "Lado"},
                ],
                "cover_id": historical_photo_id,
            },
        )
        live_rows = [
            SimpleNamespace(
                photo_id=original_photo["id"],
                position=0,
                asset_id=None,
                legacy_url=old_url,
                alt_text="Portada",
                is_cover=True,
            ),
            SimpleNamespace(
                photo_id=historical_photo_id,
                position=1,
                asset_id=asset_id,
                legacy_url=None,
                alt_text="Lado",
                is_cover=False,
            ),
        ]

        with ExitStack() as stack:
            self._persistence_patches(stack)
            self._gallery_patches(stack)
            stack.enter_context(patch.object(gallery_service.publication_service, "_public_media_url", return_value=historical_url))
            stack.enter_context(patch.object(revision_service.catalog_media_repository, "get_asset", return_value=asset))
            stack.enter_context(patch.object(guitar_gallery_repository, "read_photos", return_value=live_rows))
            stack.enter_context(
                patch.object(
                    guitar_gallery_repository,
                    "write_revision_gallery",
                    side_effect=lambda _db, _id, gallery, baseline: (
                        setattr(self.sidecar, "gallery", copy.deepcopy(gallery)),
                        setattr(self.sidecar, "baseline_gallery", copy.deepcopy(baseline)),
                    ),
                )
            )
            saved = revision_service.save_revision(self.db, self.actor, self.revision_id, request)

        self.assertIsInstance(saved, GalleryRevisionRead)
        self.assertEqual(saved.primary_asset.id, asset_id)
        self.assertEqual(saved.data["image_link"], historical_url)
        self.assertEqual(saved.gallery.cover_id, historical_photo_id)
        self.assertEqual(self.revision.primary_asset_id, asset_id)

    def test_gallery_only_change_stays_pending_without_changing_inventory_shape(self) -> None:
        reordered = {
            "photos": [
                {
                    "id": self.second_id,
                    "asset_id": None,
                    "alt_text": "Detalle revisado",
                },
                {"id": self.first_id, "asset_id": None, "alt_text": "Portada"},
            ],
            "cover_id": self.second_id,
        }
        request = SaveRevision(expected_version=3, data={}, gallery=reordered)
        with ExitStack() as stack:
            self._persistence_patches(stack)
            self._gallery_patches(stack)
            stack.enter_context(
                patch.object(
                    guitar_gallery_repository,
                    "write_revision_gallery",
                    side_effect=lambda _db, _id, gallery, baseline: setattr(
                        self.sidecar,
                        "gallery",
                        copy.deepcopy(gallery),
                    ),
                )
            )
            saved = revision_service.save_revision(self.db, self.actor, self.revision_id, request)

        self.assertIsInstance(saved, GalleryRevisionRead)
        self.assertEqual(saved.status, "open")
        self.assertEqual(saved.gallery.cover_id, self.second_id)
        self.assertEqual(self.revision.payload["image_link"], "https://catalog.example/detail.webp")
        self.assertNotIn("gallery", InventoryItem.__fields__)
        query_source = inspect.getsource(_guitar_rows)
        self.assertIn('CatalogRevision.id.is_not(None).label("has_pending_changes")', query_source)
        self.assertIn('CatalogRevision.status == "open"', query_source)

    def test_explicit_legacy_image_link_must_match_explicit_gallery_cover(self) -> None:
        request = SaveRevision(
            expected_version=3,
            data={"image_link": "https://catalog.example/cover.webp"},
            gallery={
                "photos": [
                    {"id": self.first_id, "asset_id": None, "alt_text": "Portada"},
                    {"id": self.second_id, "asset_id": None, "alt_text": "Detalle"},
                ],
                "cover_id": self.second_id,
            },
        )
        with ExitStack() as stack:
            self._persistence_patches(stack)
            self._gallery_patches(stack)
            with self.assertRaises(CatalogImageInvalidError):
                revision_service.save_revision(self.db, self.actor, self.revision_id, request)

        self.assertEqual(self.revision.version, 3)
        self.assertEqual(self.events, [])
        self.assertEqual(self.db.commit_count, 0)

    def test_foreign_asset_reference_is_rejected_before_writes(self) -> None:
        asset_id = uuid4()
        request = SaveRevision(
            expected_version=3,
            data={},
            gallery={
                "photos": [
                    {"id": f"asset:{asset_id}", "asset_id": str(asset_id), "alt_text": "Ajena"}
                ],
                "cover_id": f"asset:{asset_id}",
            },
        )
        with ExitStack() as stack:
            self._persistence_patches(stack)
            self._gallery_patches(stack)
            stack.enter_context(
                patch.object(
                    revision_service.catalog_media_repository,
                    "get_asset",
                    return_value=SimpleNamespace(id=asset_id, revision_id=uuid4(), ready=True),
                )
            )
            with self.assertRaises(CatalogImageInvalidError):
                revision_service.save_revision(self.db, self.actor, self.revision_id, request)

        self.assertEqual(self.revision.version, 3)
        self.assertEqual(self.events, [])
        self.assertEqual(self.db.commit_count, 0)

    def test_stale_version_is_rejected_before_gallery_mutation(self) -> None:
        request = SaveRevision(
            expected_version=2,
            data={},
            gallery={"photos": [], "cover_id": None},
        )
        writes: list[object] = []
        with ExitStack() as stack:
            self._persistence_patches(stack)
            self._gallery_patches(stack)
            read_sidecar = stack.enter_context(
                patch.object(
                    guitar_gallery_repository,
                    "read_revision_gallery",
                    return_value=self.sidecar,
                )
            )
            stack.enter_context(
                patch.object(
                    guitar_gallery_repository,
                    "write_revision_gallery",
                    side_effect=lambda *_args: writes.append("write"),
                )
            )
            with self.assertRaises(CatalogRevisionStaleError):
                revision_service.save_revision(self.db, self.actor, self.revision_id, request)

        self.assertEqual(writes, [])
        read_sidecar.assert_not_called()
        self.assertEqual(self.revision.version, 3)
        self.assertEqual(self.events, [])

    def test_old_revision_dto_has_no_gallery_fields(self) -> None:
        with ExitStack() as stack:
            self._persistence_patches(stack)
            self._gallery_patches(stack)
            read = revision_service.read_revision(self.db, self.revision_id)

        self.assertIsInstance(read, RevisionRead)
        self.assertNotIn("gallery", read.__fields__)
        self.assertNotIn("gallery_available", read.__fields__)
        self.assertNotIn("gallery", InventoryItem.__fields__)

    def test_gallery_detail_token_covers_live_gallery_and_stock(self) -> None:
        live_data = {
            "code": "guitar-12",
            "model": "Modelo 12",
            "brand": "Marca",
            "sale_price": 100_000,
            "stock": 3,
            "image_link": "https://catalog.example/cover.webp",
            "is_custom": False,
        }
        live_gallery = AdminGalleryRead.parse_obj(
            {
                "photos": [
                    {
                        "id": self.first_id,
                        "asset": None,
                        "image_link": "https://catalog.example/cover.webp",
                        "alt_text": "Portada",
                    }
                ],
                "cover_id": self.first_id,
            }
        )
        canonical = SimpleNamespace(id=12, code="guitar-12", is_custom=False)
        with ExitStack() as stack:
            stack.enter_context(
                patch.object(
                    inventory_service.guitar_repo,
                    "get_guitar_by_code",
                    return_value=canonical,
                )
            )
            stack.enter_context(
                patch.object(
                    inventory_service,
                    "snapshot_catalog_record",
                    return_value=live_data,
                )
            )
            stack.enter_context(
                patch.object(
                    catalog_revision_repository,
                    "find_open_revision_for_canonical",
                    return_value=None,
                )
            )
            stack.enter_context(
                patch.object(gallery_service, "read_live_gallery", return_value=live_gallery)
            )
            detail = inventory_service.read_resource_detail(
                self.db,
                resource_kind="guitar",
                code="guitar-12",
                include_gallery=True,
            )

        expected_token = revision_service.reviewed_live_token(
            gallery_service.live_comparison_snapshot(live_data, live_gallery)
        )
        self.assertEqual(detail.current_live_token, expected_token)
        self.assertNotEqual(detail.current_live_token, revision_service.reviewed_live_token(live_data))

    def test_gallery_write_on_non_guitar_revision_is_rejected(self) -> None:
        self.revision.resource_kind = "body"
        request = SaveRevision(
            expected_version=3,
            data={},
            gallery={"photos": [], "cover_id": None},
        )
        with ExitStack() as stack:
            self._persistence_patches(stack)
            read_sidecar = stack.enter_context(
                patch.object(guitar_gallery_repository, "read_revision_gallery")
            )
            with self.assertRaises(CatalogImageInvalidError):
                revision_service.save_revision(self.db, self.actor, self.revision_id, request)

        read_sidecar.assert_not_called()
        self.assertEqual(self.revision.version, 3)
        self.assertEqual(self.events, [])

    def test_legacy_revision_conflicts_instead_of_adopting_changed_live_gallery(self) -> None:
        request = SaveRevision(
            expected_version=3,
            data={"description": "Descripción guardada sin cambiar fotos"},
        )
        with ExitStack() as stack:
            self._persistence_patches(stack)
            self._gallery_patches(stack)
            stack.enter_context(
                patch.object(
                    guitar_gallery_repository,
                    "read_revision_gallery",
                    return_value=None,
                )
            )
            stack.enter_context(
                patch.object(
                    guitar_gallery_repository,
                    "read_photos",
                    return_value=self._rows_for_gallery(self.gallery),
                )
            )
            write_sidecar = stack.enter_context(
                patch.object(guitar_gallery_repository, "write_revision_gallery")
            )
            with self.assertRaises(CatalogLiveConflictError) as conflict:
                revision_service.save_revision(self.db, self.actor, self.revision_id, request)

        self.assertEqual(conflict.exception.details["changed_fields"], ["gallery"])
        self.assertEqual(self.revision.version, 3)
        self.assertEqual(self.events, [])
        write_sidecar.assert_not_called()

    def test_rebase_preserves_draft_metadata_and_updates_reviewed_stock_baseline(self) -> None:
        fresh = copy.deepcopy(self.baseline_data)
        fresh["description"] = "Descripción actualizada por otro editor"
        fresh["stock"] = 5
        token = revision_service.reviewed_live_token(
            gallery_service.live_comparison_snapshot(fresh, self.gallery)
        )
        request = RebaseRevision(
            expected_version=3,
            reviewed_live_token=token,
            resolved_data={
                "code": "guitar-12",
                "description": "Propuesta conservada de esta revisión",
                "image_link": "https://catalog.example/cover.webp",
                "is_custom": False,
                "stock": 5,
            },
        )
        with ExitStack() as stack:
            self._persistence_patches(stack)
            self._gallery_patches(stack)
            stack.enter_context(
                patch.object(
                    revision_service,
                    "snapshot_catalog_record",
                    return_value=fresh,
                )
            )
            stack.enter_context(
                patch.object(
                    catalog_revision_repository,
                    "find_open_revision_for_canonical",
                    return_value=None,
                )
            )
            stack.enter_context(
                patch.object(
                    guitar_gallery_repository,
                    "write_revision_gallery",
                    side_effect=lambda _db, _id, gallery, baseline: setattr(
                        self.sidecar,
                        "baseline_gallery",
                        copy.deepcopy(baseline),
                    ),
                )
            )
            rebased = revision_service.rebase_revision(
                self.db,
                self.actor,
                self.revision_id,
                request,
            )

        self.assertEqual(self.revision.payload["description"], "Propuesta conservada de esta revisión")
        self.assertEqual(self.revision.payload["stock"], 5)
        self.assertEqual(self.revision.baseline_data, fresh)
        self.assertEqual(self.revision.baseline_stock, 5)
        self.assertEqual(self.sidecar.baseline_gallery, self.gallery)
        self.assertEqual(rebased.version, 4)
        self.assertEqual([event["event_kind"] for event in self.events], ["rebased"])

    def test_rebase_rejects_legacy_cover_that_contradicts_explicit_gallery_cover(self) -> None:
        fresh = copy.deepcopy(self.baseline_data)
        token = revision_service.reviewed_live_token(
            gallery_service.live_comparison_snapshot(fresh, self.gallery)
        )
        request = RebaseRevision(
            expected_version=3,
            reviewed_live_token=token,
            resolved_data={
                "code": "guitar-12",
                "description": "Descripción conservada",
                "image_link": "https://catalog.example/cover.webp",
                "is_custom": False,
                "stock": 3,
            },
            gallery={
                "photos": [
                    {"id": self.first_id, "asset_id": None, "alt_text": "Portada"},
                    {"id": self.second_id, "asset_id": None, "alt_text": "Detalle"},
                ],
                "cover_id": self.second_id,
            },
        )
        with ExitStack() as stack:
            self._persistence_patches(stack)
            self._gallery_patches(stack)
            stack.enter_context(patch.object(revision_service, "snapshot_catalog_record", return_value=fresh))
            stack.enter_context(
                patch.object(
                    catalog_revision_repository,
                    "find_open_revision_for_canonical",
                    return_value=None,
                )
            )
            stack.enter_context(
                patch.object(
                    guitar_gallery_repository,
                    "write_revision_gallery",
                    side_effect=lambda _db, _id, gallery, baseline: (
                        setattr(self.sidecar, "gallery", copy.deepcopy(gallery)),
                        setattr(self.sidecar, "baseline_gallery", copy.deepcopy(baseline)),
                    ),
                )
            )
            with self.assertRaises(CatalogImageInvalidError):
                revision_service.rebase_revision(self.db, self.actor, self.revision_id, request)

        self.assertEqual(self.revision.version, 3)
        self.assertEqual(self.events, [])
        self.assertEqual(self.db.commit_count, 0)

    def test_rebase_requires_explicit_gallery_resolution_when_live_gallery_changed(self) -> None:
        live_gallery = copy.deepcopy(self.gallery)
        live_gallery["photos"][0]["alt_text"] = "Portada actualizada"
        fresh = copy.deepcopy(self.baseline_data)
        token = revision_service.reviewed_live_token(
            gallery_service.live_comparison_snapshot(fresh, live_gallery)
        )
        request = RebaseRevision(
            expected_version=3,
            reviewed_live_token=token,
            resolved_data={
                "code": "guitar-12",
                "description": "Propuesta conservada de esta revisión",
                "image_link": "https://catalog.example/cover.webp",
                "is_custom": False,
            },
        )
        with ExitStack() as stack:
            self._persistence_patches(stack)
            self._gallery_patches(stack)
            stack.enter_context(
                patch.object(
                    guitar_gallery_repository,
                    "read_photos",
                    return_value=self._rows_for_gallery(live_gallery),
                )
            )
            stack.enter_context(
                patch.object(
                    revision_service,
                    "snapshot_catalog_record",
                    return_value=fresh,
                )
            )
            with self.assertRaises(CatalogLiveConflictError) as conflict:
                revision_service.rebase_revision(
                    self.db,
                    self.actor,
                    self.revision_id,
                    request,
                )

        self.assertEqual(conflict.exception.details["changed_fields"], ["gallery"])
        self.assertEqual(self.revision.version, 3)
        self.assertEqual(self.events, [])

    def test_rebase_can_review_new_live_gallery_into_new_baseline(self) -> None:
        live_gallery = copy.deepcopy(self.gallery)
        live_gallery["photos"][0]["alt_text"] = "Portada actualizada"
        fresh = copy.deepcopy(self.baseline_data)
        token = revision_service.reviewed_live_token(
            gallery_service.live_comparison_snapshot(fresh, live_gallery)
        )
        request = RebaseRevision(
            expected_version=3,
            reviewed_live_token=token,
            resolved_data={
                "code": "guitar-12",
                "description": "Propuesta conservada de esta revisión",
                "image_link": "https://catalog.example/cover.webp",
                "is_custom": False,
            },
            gallery={
                "photos": [
                    {
                        "id": photo["id"],
                        "asset_id": None,
                        "alt_text": photo["alt_text"],
                    }
                    for photo in live_gallery["photos"]
                ],
                "cover_id": live_gallery["cover_id"],
            },
        )
        with ExitStack() as stack:
            self._persistence_patches(stack)
            self._gallery_patches(stack)
            stack.enter_context(
                patch.object(
                    guitar_gallery_repository,
                    "read_photos",
                    return_value=self._rows_for_gallery(live_gallery),
                )
            )
            stack.enter_context(
                patch.object(
                    revision_service,
                    "snapshot_catalog_record",
                    return_value=fresh,
                )
            )
            stack.enter_context(
                patch.object(
                    catalog_revision_repository,
                    "find_open_revision_for_canonical",
                    return_value=None,
                )
            )
            stack.enter_context(
                patch.object(
                    guitar_gallery_repository,
                    "write_revision_gallery",
                    side_effect=lambda _db, _id, gallery, baseline: (
                        setattr(self.sidecar, "gallery", copy.deepcopy(gallery)),
                        setattr(self.sidecar, "baseline_gallery", copy.deepcopy(baseline)),
                    ),
                )
            )
            revision_service.rebase_revision(self.db, self.actor, self.revision_id, request)

        self.assertEqual(self.sidecar.gallery, live_gallery)
        self.assertEqual(self.sidecar.baseline_gallery, live_gallery)
        self.assertEqual([event["event_kind"] for event in self.events], ["rebased"])

    def test_discard_and_restore_keep_gallery_snapshot_private_and_unchanged(self) -> None:
        sidecar_before = copy.deepcopy(self.sidecar.gallery)
        with ExitStack() as stack:
            self._persistence_patches(stack)
            self._gallery_patches(stack)
            write_sidecar = stack.enter_context(
                patch.object(guitar_gallery_repository, "write_revision_gallery")
            )
            discarded = revision_service.discard_revision(
                self.db,
                self.actor,
                self.revision_id,
                DiscardRevision(expected_version=3),
                include_gallery=True,
            )

        self.assertEqual(discarded.status, "discarded")
        self.assertTrue(discarded.gallery_available)
        self.assertEqual(self.sidecar.gallery, sidecar_before)
        write_sidecar.assert_not_called()

        self.revision.status = "discarded"
        self.revision.version = 4
        with ExitStack() as stack:
            self._persistence_patches(stack)
            self._gallery_patches(stack)
            stack.enter_context(
                patch.object(
                    catalog_revision_repository,
                    "find_open_revision_for_canonical",
                    return_value=None,
                )
            )
            write_sidecar = stack.enter_context(
                patch.object(guitar_gallery_repository, "write_revision_gallery")
            )
            restored = revision_service.restore_revision(
                self.db,
                self.actor,
                self.revision_id,
                RestoreRevision(expected_version=4),
                include_gallery=True,
            )

        self.assertEqual(restored.status, "open")
        self.assertEqual(restored.gallery.photos[0].id, self.first_id)
        self.assertEqual(self.sidecar.gallery, sidecar_before)
        write_sidecar.assert_not_called()


if __name__ == "__main__":
    unittest.main()
