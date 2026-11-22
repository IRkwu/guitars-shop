from __future__ import annotations

import copy
import unittest
from datetime import datetime, timezone
from types import SimpleNamespace
from unittest.mock import call, patch
from uuid import uuid4

from app.models.guitar import Guitar
from app.models.guitar_gallery_photo import GuitarGalleryPhoto
from app.modules.catalog.persistence import metadata_token
from app.modules.catalog_admin import gallery_service, publication_service
from app.modules.catalog_admin.errors import CatalogImageInvalidError
from app.modules.catalog_admin.gallery_values import asset_photo_id, legacy_photo_id
from app.modules.catalog_admin.schemas import AdminGalleryRead
from app.repositories import catalog_media_repository, catalog_revision_repository


class _TransactionSession:
    def __init__(self, revision: SimpleNamespace) -> None:
        self.revision = revision
        self.revision_before = {
            name: copy.deepcopy(getattr(revision, name))
            for name in (
                "payload",
                "version",
                "status",
                "updated_by",
                "updated_at",
                "publication_result",
                "guitar_id",
                "body_id",
                "component_id",
            )
        }
        self.events: list[dict[str, object]] = []
        self.mutations: list[object] = []
        self.commit_count = 0
        self.rollback_count = 0

    def commit(self) -> None:
        self.commit_count += 1

    def rollback(self) -> None:
        self.rollback_count += 1
        for name, value in self.revision_before.items():
            setattr(self.revision, name, copy.deepcopy(value))
        self.events.clear()
        self.mutations.clear()


class _PublishedGalleryAclQuery:
    def __init__(self, session: "_PublishedGalleryAclSession") -> None:
        self.session = session
        self.joined: list[object] = []
        self.join_pairs: list[tuple[object, tuple[object, ...]]] = []
        self.filters: list[object] = []

    def join(self, model: object, *_args: object, **_kwargs: object) -> "_PublishedGalleryAclQuery":
        self.joined.append(model)
        self.join_pairs.append((model, _args))
        return self

    def outerjoin(self, model: object, *_args: object, **_kwargs: object) -> "_PublishedGalleryAclQuery":
        self.joined.append(model)
        return self

    def filter(self, *_criteria: object) -> "_PublishedGalleryAclQuery":
        self.filters.extend(_criteria)
        return self

    def populate_existing(self) -> "_PublishedGalleryAclQuery":
        return self

    def first(self) -> object | None:
        if GuitarGalleryPhoto not in self.joined:
            return None
        if Guitar not in self.joined or self.session.asset.ready is not True:
            return None
        filters = " ".join(str(item) for item in self.filters).lower()
        if (
            "guitar_gallery_photos.asset_id =" not in filters
            or "guitars.is_active is true" not in filters
            or "guitars.is_custom is false" not in filters
        ):
            return None
        if self.session.is_active is not True or self.session.is_custom is not False:
            return None
        if any(row["asset_id"] == self.session.asset.id for row in self.session.memberships):
            return self.session.asset
        return None


class _PublishedGalleryAclSession:
    def __init__(
        self,
        asset: object,
        memberships: list[dict[str, object]],
        *,
        is_active: bool = True,
        is_custom: bool = False,
    ) -> None:
        self.asset = asset
        self.memberships = memberships
        self.is_active = is_active
        self.is_custom = is_custom
        self.queries: list[_PublishedGalleryAclQuery] = []

    def query(self, _model: object) -> _PublishedGalleryAclQuery:
        query = _PublishedGalleryAclQuery(self)
        self.queries.append(query)
        return query


def _gallery(*photos: dict[str, object], cover_id: str | None = None) -> dict[str, object]:
    return {"photos": list(photos), "cover_id": cover_id}


class GuitarGalleryPublicationTests(unittest.TestCase):
    def test_gallery_conflict_is_not_only_image_link(self) -> None:
        from app.modules.catalog.persistence import metadata_token
        from app.modules.catalog_admin.gallery_service import comparison_snapshot

        data = {"code": "aurora-s", "image_link": None, "stock": 2}
        first = {"photos": [self._photo(1), self._photo(2)], "cover_id": self._photo(1)["id"]}
        second = {"photos": [self._photo(2), self._photo(1)], "cover_id": self._photo(1)["id"]}
        self.assertNotEqual(
            metadata_token(comparison_snapshot(data, first)),
            metadata_token(comparison_snapshot(data, second)),
        )

    def test_resolving_historical_non_cover_asset_locks_its_ownership_row(self) -> None:
        db = object()
        revision_id = uuid4()
        asset_id = uuid4()
        historical_id = asset_photo_id(asset_id)
        baseline = _gallery(
            {"id": "legacy:" + "a" * 64, "asset_id": None, "legacy_url": "https://catalog.example/cover.webp", "alt_text": ""},
            {"id": historical_id, "asset_id": str(asset_id), "legacy_url": None, "alt_text": "lado"},
            cover_id="legacy:" + "a" * 64,
        )
        proposal = gallery_service.proposal_from_snapshot(baseline)
        asset = SimpleNamespace(id=asset_id, revision_id=uuid4(), ready=True)

        with (
            patch.object(catalog_media_repository, "get_asset", return_value=asset) as get_asset,
        ):
            resolved = gallery_service.resolve_gallery_write(
                db,
                SimpleNamespace(id=revision_id),
                proposal,
                baseline,
                baseline,
            )

        self.assertEqual(resolved["cover_id"], baseline["cover_id"])
        get_asset.assert_called_once_with(db, asset_id, for_update=True)

    @staticmethod
    def _photo(number: int) -> dict[str, object]:
        return {
            "id": "legacy:" + str(number) * 64,
            "asset_id": None,
            "legacy_url": f"https://catalog.example/image-{number}.webp",
            "alt_text": "",
        }

    def test_gallery_change_conflicts_with_composed_live_snapshot(self) -> None:
        baseline = {"code": "aurora-s", "image_link": None, "stock": 2}
        live = dict(baseline)
        baseline_gallery = _gallery()
        current_gallery = _gallery(self._photo(1), cover_id=self._photo(1)["id"])

        self.assertNotEqual(
            metadata_token(gallery_service.comparison_snapshot(baseline, baseline_gallery)),
            metadata_token(gallery_service.comparison_snapshot(live, current_gallery)),
        )

    def test_sidecar_failure_after_publish_event_rolls_back_owner_transaction(self) -> None:
        revision_id = uuid4()
        baseline_data = {
            "code": "aurora-s",
            "model": "Aurora",
            "brand": "Fender",
            "description": "Guitarra de prueba para publicación.",
            "purchase_price": 100,
            "sale_price": 200,
            "liquidation_price": None,
            "purchase_date": None,
            "wood_type": "Arce",
            "image_link": None,
            "color": "Negro",
            "stock": 2,
            "is_custom": False,
            "is_active": True,
            "fret_count": 22,
        }
        revision = SimpleNamespace(
            id=revision_id,
            resource_kind="guitar",
            code="aurora-s",
            guitar_id=11,
            body_id=None,
            component_id=None,
            payload={},
            baseline_data=copy.deepcopy(baseline_data),
            baseline_stock=2,
            version=4,
            status="open",
            primary_asset_id=None,
            updated_by=7,
            updated_at=datetime(2026, 10, 10, tzinfo=timezone.utc),
            publication_result=None,
        )
        db = _TransactionSession(revision)
        canonical = SimpleNamespace(id=11, code="aurora-s", is_custom=False)
        empty = _gallery()
        gallery_state = SimpleNamespace(
            gallery_snapshot=copy.deepcopy(empty),
            baseline_snapshot=copy.deepcopy(empty),
            sidecar_exists=False,
        )

        def append_event(_db: _TransactionSession, event: dict[str, object]) -> None:
            _db.events.append(dict(event))

        def fail_last_sidecar_write(*_args: object, **_kwargs: object) -> None:
            db.mutations.append("sidecar-attempted")
            raise RuntimeError("simulated last gallery row failure")

        with (
            patch.object(catalog_revision_repository, "get_revision", return_value=revision),
            patch.object(catalog_revision_repository, "find_open_revision", return_value=None),
            patch.object(catalog_revision_repository, "append_revision_event", side_effect=append_event),
            patch.object(publication_service, "_load_canonical", return_value=canonical),
            patch.object(publication_service, "_ensure_code_available"),
            patch.object(
                publication_service,
                "lock_publication_inventory",
                return_value=SimpleNamespace(canonical=canonical),
            ),
            patch.object(
                publication_service,
                "snapshot_catalog_record",
                return_value=copy.deepcopy(baseline_data),
            ),
            patch.object(publication_service, "validate_publication_compatibility"),
            patch.object(publication_service, "persist_catalog_record", return_value=canonical),
            patch.object(publication_service, "_resolve_publication_image", return_value=("keep", None, None)),
            patch.object(publication_service, "_apply_binding_change"),
            patch.object(gallery_service, "read_live_gallery", return_value=AdminGalleryRead(photos=[], cover_id=None)),
            patch.object(gallery_service, "read_draft_gallery", return_value=gallery_state),
            patch.object(gallery_service, "resolve_gallery_write", return_value=copy.deepcopy(empty)),
            patch.object(gallery_service, "cover_projection", return_value={"image_link": None}),
            patch("app.repositories.guitar_gallery_repository.replace_photos", side_effect=lambda *_a, **_k: db.mutations.append("photos")),
            patch("app.repositories.guitar_gallery_repository.write_revision_gallery", side_effect=fail_last_sidecar_write),
        ):
            with self.assertRaisesRegex(RuntimeError, "simulated last gallery row failure"):
                publication_service.publish_revision(db, SimpleNamespace(id=7), revision_id, 4)

        self.assertEqual(db.rollback_count, 1)
        self.assertEqual(db.commit_count, 0)
        self.assertEqual(db.events, [])
        self.assertEqual(db.mutations, [])
        self.assertEqual((revision.status, revision.version, revision.publication_result), ("open", 4, None))

    def test_managed_gallery_publication_writes_cover_membership_and_sidecar(self) -> None:
        revision_id = uuid4()
        asset_id = uuid4()
        detail_asset_id = uuid4()
        photo_id = asset_photo_id(asset_id)
        detail_photo_id = asset_photo_id(detail_asset_id)
        original_url = "https://catalog.example/original.webp"
        original_photo_id = legacy_photo_id("aurora-s", original_url)
        public_url = f"https://api.example/api/v1/catalog/media/{asset_id}"
        baseline_data = {
            "code": "aurora-s",
            "model": "Aurora",
            "brand": "Fender",
            "description": "Guitarra de prueba para publicación.",
            "purchase_price": 100,
            "sale_price": 200,
            "liquidation_price": None,
            "purchase_date": None,
            "wood_type": "Arce",
            "image_link": original_url,
            "color": "Negro",
            "stock": 2,
            "is_custom": False,
            "is_active": True,
            "fret_count": 22,
        }
        revision = SimpleNamespace(
            id=revision_id,
            resource_kind="guitar",
            code="aurora-s",
            guitar_id=11,
            body_id=None,
            component_id=None,
            payload={"image_link": public_url},
            baseline_data=copy.deepcopy(baseline_data),
            baseline_stock=2,
            version=4,
            status="open",
            primary_asset_id=asset_id,
            updated_by=7,
            updated_at=datetime(2026, 10, 10, tzinfo=timezone.utc),
            publication_result=None,
        )
        db = _TransactionSession(revision)
        canonical = SimpleNamespace(id=11, code="aurora-s", is_custom=False)
        baseline_gallery = {
            "photos": [
                {
                    "id": original_photo_id,
                    "asset_id": None,
                    "legacy_url": original_url,
                    "alt_text": "Original",
                },
                {
                    "id": photo_id,
                    "asset_id": str(asset_id),
                    "legacy_url": None,
                    "alt_text": "Frente",
                },
                {
                    "id": detail_photo_id,
                    "asset_id": str(detail_asset_id),
                    "legacy_url": None,
                    "alt_text": "Dorso",
                },
            ],
            "cover_id": original_photo_id,
        }
        proposed_gallery = {
            "photos": [
                {
                    "id": original_photo_id,
                    "asset_id": None,
                    "legacy_url": original_url,
                    "alt_text": "Original",
                },
                {
                    "id": photo_id,
                    "asset_id": str(asset_id),
                    "legacy_url": None,
                    "alt_text": "Frente",
                },
                {
                    "id": detail_photo_id,
                    "asset_id": str(detail_asset_id),
                    "legacy_url": None,
                    "alt_text": "Dorso",
                },
            ],
            "cover_id": photo_id,
        }
        gallery_state = SimpleNamespace(
            gallery_snapshot=copy.deepcopy(proposed_gallery),
            baseline_snapshot=copy.deepcopy(baseline_gallery),
            sidecar_exists=True,
        )
        asset = SimpleNamespace(
            id=asset_id,
            revision_id=uuid4(),
            ready=True,
            mime_type="image/webp",
            byte_size=1024,
            width=1200,
            height=800,
        )
        detail_asset = SimpleNamespace(
            id=detail_asset_id,
            revision_id=uuid4(),
            ready=True,
            mime_type="image/webp",
            byte_size=1024,
            width=1200,
            height=800,
        )
        live_gallery = AdminGalleryRead.parse_obj(
            {
                "photos": [
                    {
                        "id": original_photo_id,
                        "asset": None,
                        "image_link": original_url,
                        "alt_text": "Original",
                    },
                    {
                        "id": photo_id,
                        "asset": {
                            "id": asset_id,
                            "revision_id": asset.revision_id,
                            "mime_type": asset.mime_type,
                            "byte_size": asset.byte_size,
                            "width": asset.width,
                            "height": asset.height,
                            "preview_path": f"/api/v1/admin/catalog/media/{asset_id}",
                        },
                        "image_link": None,
                        "alt_text": "Frente",
                    },
                    {
                        "id": detail_photo_id,
                        "asset": {
                            "id": detail_asset_id,
                            "revision_id": detail_asset.revision_id,
                            "mime_type": detail_asset.mime_type,
                            "byte_size": detail_asset.byte_size,
                            "width": detail_asset.width,
                            "height": detail_asset.height,
                            "preview_path": f"/api/v1/admin/catalog/media/{detail_asset_id}",
                        },
                        "image_link": None,
                        "alt_text": "Dorso",
                    },
                ],
                "cover_id": original_photo_id,
            }
        )
        assets = {asset_id: asset, detail_asset_id: detail_asset}
        inserted_rows: list[dict[str, object]] = []
        sidecars: list[tuple[dict[str, object], dict[str, object] | None]] = []
        bindings: list[tuple[object, ...]] = []
        persisted_values: list[dict[str, object]] = []
        acl_session = _PublishedGalleryAclSession(detail_asset, inserted_rows)
        self.assertIsNone(catalog_media_repository.get_public_ready_asset(acl_session, detail_asset_id))

        with (
            patch.object(catalog_revision_repository, "get_revision", return_value=revision),
            patch.object(catalog_revision_repository, "find_open_revision", return_value=None),
            patch.object(
                catalog_revision_repository,
                "append_revision_event",
                side_effect=lambda _db, event: db.events.append(dict(event)),
            ),
            patch.object(publication_service, "_load_canonical", return_value=canonical),
            patch.object(publication_service, "_ensure_code_available"),
            patch.object(
                publication_service,
                "lock_publication_inventory",
                return_value=SimpleNamespace(canonical=canonical),
            ),
            patch.object(
                publication_service,
                "snapshot_catalog_record",
                return_value=copy.deepcopy(baseline_data),
            ),
            patch.object(publication_service, "validate_publication_compatibility"),
            patch.object(
                publication_service,
                "persist_catalog_record",
                side_effect=lambda _db, **kwargs: (persisted_values.append(dict(kwargs["validated_data"])) or canonical),
            ),
            patch.object(
                publication_service,
                "_resolve_publication_image",
                side_effect=AssertionError("gallery publication must use gallery resolution"),
            ),
            patch.object(
                publication_service,
                "_apply_binding_change",
                side_effect=lambda _db, **kwargs: bindings.append(
                    (kwargs["action"], kwargs["asset_id"], kwargs["public_url"])
                ),
            ),
            patch.object(gallery_service, "read_live_gallery", return_value=live_gallery),
            patch.object(gallery_service, "read_draft_gallery", return_value=gallery_state),
            patch.object(
                catalog_media_repository,
                "get_asset",
                side_effect=lambda _db, requested_id, **_kwargs: assets[requested_id],
            ) as get_asset,
            patch.object(publication_service, "_public_media_url", return_value=public_url),
            patch(
                "app.repositories.guitar_gallery_repository.replace_photos",
                side_effect=lambda _db, _guitar_id, rows: inserted_rows.extend(dict(row) for row in rows),
            ),
            patch(
                "app.repositories.guitar_gallery_repository.write_revision_gallery",
                side_effect=lambda _db, _revision_id, gallery, baseline: sidecars.append(
                    (copy.deepcopy(gallery), copy.deepcopy(baseline))
                ),
            ),
            patch.object(
                gallery_service.media_service,
                "_media_storage",
                side_effect=AssertionError("publication must not contact the provider"),
            ) as provider,
        ):
            result = publication_service.publish_revision(db, SimpleNamespace(id=7), revision_id, 4)

        self.assertEqual(result.publication_state, "published")
        self.assertEqual(revision.status, "published")
        self.assertEqual(revision.version, 5)
        self.assertEqual(db.commit_count, 1)
        self.assertEqual(db.rollback_count, 0)
        self.assertEqual(len(inserted_rows), 3)
        self.assertEqual(
            inserted_rows,
            [
                {
                    "photo_id": original_photo_id,
                    "position": 0,
                    "asset_id": None,
                    "legacy_url": original_url,
                    "alt_text": "Original",
                    "is_cover": False,
                },
                {
                    "photo_id": photo_id,
                    "position": 1,
                    "asset_id": asset_id,
                    "legacy_url": None,
                    "alt_text": "Frente",
                    "is_cover": True,
                },
                {
                    "photo_id": detail_photo_id,
                    "position": 2,
                    "asset_id": detail_asset_id,
                    "legacy_url": None,
                    "alt_text": "Dorso",
                    "is_cover": False,
                },
            ],
        )
        self.assertEqual(
            inserted_rows[1],
            {
                "photo_id": photo_id,
                "position": 1,
                "asset_id": asset_id,
                "legacy_url": None,
                "alt_text": "Frente",
                "is_cover": True,
            },
        )
        self.assertEqual(persisted_values[0]["image_link"], public_url)
        self.assertEqual(bindings, [("upsert", asset_id, public_url)])
        self.assertEqual(sidecars, [(proposed_gallery, baseline_gallery)])
        self.assertEqual([event["event_kind"] for event in db.events], ["published"])
        self.assertEqual(
            get_asset.call_args_list,
            [call(db, asset_id, for_update=True), call(db, detail_asset_id, for_update=True)],
        )
        acl_query = acl_session.queries[-1]
        self.assertIn(GuitarGalleryPhoto, acl_query.joined)
        self.assertIn(Guitar, acl_query.joined)
        self.assertTrue(
            any(
                model is Guitar
                and args
                and "guitars.id = guitar_gallery_photos.guitar_id" in str(args[0]).lower()
                for model, args in acl_query.join_pairs
            )
        )
        acl_filters = " ".join(str(item) for item in acl_query.filters).lower()
        self.assertIn("guitar_gallery_photos.asset_id =", acl_filters)
        self.assertIn("guitars.is_active is true", acl_filters)
        self.assertIn("guitars.is_custom is false", acl_filters)
        self.assertIs(
            catalog_media_repository.get_public_ready_asset(acl_session, detail_asset_id),
            detail_asset,
        )
        provider.assert_not_called()

    def test_private_membership_on_custom_guitar_does_not_grant_public_asset(self) -> None:
        asset = SimpleNamespace(id=uuid4(), ready=True)
        acl_session = _PublishedGalleryAclSession(
            asset,
            [{"asset_id": asset.id}],
            is_active=True,
            is_custom=True,
        )
        result = catalog_media_repository.get_public_ready_asset(acl_session, asset.id)

        self.assertIsNone(result)

    def test_publish_rejects_historical_asset_outside_the_guitars_gallery(self) -> None:
        revision_id = uuid4()
        asset_id = uuid4()
        historical_photo_id = asset_photo_id(asset_id)
        original_url = "https://catalog.example/original.webp"
        historical_url = f"https://api.example/api/v1/catalog/media/{asset_id}"
        original_photo_id = "legacy:" + "a" * 64
        baseline_data = {
            "code": "aurora-s",
            "model": "Aurora",
            "brand": "Fender",
            "description": "Guitarra de prueba para publicación.",
            "purchase_price": 100,
            "sale_price": 200,
            "liquidation_price": None,
            "purchase_date": None,
            "wood_type": "Arce",
            "image_link": original_url,
            "color": "Negro",
            "stock": 2,
            "is_custom": False,
            "is_active": True,
            "fret_count": 22,
        }
        revision = SimpleNamespace(
            id=revision_id,
            resource_kind="guitar",
            code="aurora-s",
            guitar_id=11,
            body_id=None,
            component_id=None,
            payload={"image_link": historical_url},
            baseline_data=copy.deepcopy(baseline_data),
            baseline_stock=2,
            version=4,
            status="open",
            primary_asset_id=asset_id,
            updated_by=7,
            updated_at=datetime(2026, 10, 10, tzinfo=timezone.utc),
            publication_result=None,
        )
        db = _TransactionSession(revision)
        canonical = SimpleNamespace(id=11, code="aurora-s", is_custom=False)
        baseline_gallery = {
            "photos": [
                {
                    "id": original_photo_id,
                    "asset_id": None,
                    "legacy_url": original_url,
                    "alt_text": "Original",
                }
            ],
            "cover_id": original_photo_id,
        }
        draft_gallery = {
            "photos": [
                {
                    "id": historical_photo_id,
                    "asset_id": str(asset_id),
                    "legacy_url": None,
                    "alt_text": "No autorizada",
                }
            ],
            "cover_id": historical_photo_id,
        }
        live_gallery = AdminGalleryRead.parse_obj(
            {
                "photos": [
                    {
                        "id": original_photo_id,
                        "asset": None,
                        "image_link": original_url,
                        "alt_text": "Original",
                    }
                ],
                "cover_id": original_photo_id,
            }
        )
        state = SimpleNamespace(
            gallery_snapshot=draft_gallery,
            baseline_snapshot=baseline_gallery,
            sidecar_exists=True,
        )
        asset = SimpleNamespace(id=asset_id, revision_id=uuid4(), ready=True)

        with (
            patch.object(catalog_revision_repository, "get_revision", return_value=revision),
            patch.object(catalog_revision_repository, "find_open_revision", return_value=None),
            patch.object(publication_service, "_load_canonical", return_value=canonical),
            patch.object(publication_service, "_ensure_code_available"),
            patch.object(publication_service, "lock_publication_inventory", return_value=SimpleNamespace(canonical=canonical)),
            patch.object(publication_service, "snapshot_catalog_record", return_value=copy.deepcopy(baseline_data)),
            patch.object(publication_service, "validate_publication_compatibility"),
            patch.object(publication_service, "persist_catalog_record") as persist,
            patch.object(publication_service, "_apply_binding_change"),
            patch.object(gallery_service, "read_live_gallery", return_value=live_gallery),
            patch.object(gallery_service, "read_draft_gallery", return_value=state),
            patch.object(catalog_media_repository, "get_asset", return_value=asset),
            patch.object(publication_service, "_public_media_url", return_value=historical_url),
            patch("app.repositories.guitar_gallery_repository.replace_photos") as replace_photos,
            patch("app.repositories.guitar_gallery_repository.write_revision_gallery") as write_gallery,
        ):
            with self.assertRaises(CatalogImageInvalidError) as error:
                publication_service.publish_revision(db, SimpleNamespace(id=7), revision_id, 4)

        self.assertEqual(getattr(error.exception, "details", {}).get("reason"), "historical_photo_not_current_for_guitar")
        self.assertEqual(revision.status, "open")
        self.assertEqual(db.commit_count, 0)
        self.assertEqual(db.rollback_count, 1)
        persist.assert_not_called()
        replace_photos.assert_not_called()
        write_gallery.assert_not_called()

if __name__ == "__main__":
    unittest.main()
