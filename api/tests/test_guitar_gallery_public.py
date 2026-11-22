from __future__ import annotations

import unittest
from types import SimpleNamespace
from unittest.mock import patch
from uuid import uuid4

from app.core.errors import ApplicationError
from app.models.guitar import Guitar
from app.models.guitar_gallery_photo import GuitarGalleryPhoto
from app.modules.catalog import schemas as catalog_schemas
from app.modules.catalog import service as catalog_service
from app.modules.catalog.schemas import GuitarPatch
from app.modules.catalog_admin import gallery_service, media_router
from app.modules.catalog_admin.errors import CatalogImageInvalidError
from app.modules.catalog_admin.gallery_values import legacy_photo_id
from app.modules.catalog_admin.schemas import AdminGalleryRead, PublicGalleryRead
from app.repositories import catalog_media_repository, guitar_repo


class _Query:
    def __init__(self, db: "_QuerySession", response: object) -> None:
        self.db = db
        self.response = response
        self.joined: list[object] = []
        self.filters: list[object] = []

    def join(self, target: object, *_args: object, **_kwargs: object) -> "_Query":
        self.joined.append(target)
        return self

    def outerjoin(self, target: object, *_args: object, **_kwargs: object) -> "_Query":
        self.joined.append(target)
        return self

    def filter(self, *criteria: object) -> "_Query":
        self.filters.extend(criteria)
        return self

    def populate_existing(self) -> "_Query":
        return self

    def first(self) -> object:
        return self.response


class _QuerySession:
    def __init__(self, responses: list[object]) -> None:
        self.responses = list(responses)
        self.queries: list[_Query] = []

    def query(self, _model: object) -> _Query:
        query = _Query(self, self.responses.pop(0))
        self.queries.append(query)
        return query


class _WriteSession:
    def __init__(self) -> None:
        self.commit_count = 0
        self.rollback_count = 0

    def commit(self) -> None:
        self.commit_count += 1

    def rollback(self) -> None:
        self.rollback_count += 1


def _guitar(*, image_link: str | None = "https://catalog.example/front.webp") -> SimpleNamespace:
    return SimpleNamespace(
        code="aurora-s",
        model="Aurora S",
        brand="Fender",
        description="Guitarra para la prueba de lectura pública.",
        sale_price=200,
        liquidation_price=None,
        wood_type="Arce",
        image_link=image_link,
        color="Negro",
        stock=2,
        fret_count=22,
    )


class GuitarGalleryPublicTests(unittest.TestCase):
    def test_detail_dto_adds_only_gallery_to_the_legacy_public_guitar_shape(self) -> None:
        detail_schema = getattr(catalog_schemas, "PublicGuitarDetailRead", None)
        self.assertIsNotNone(detail_schema)
        self.assertTrue(issubclass(detail_schema, catalog_schemas.PublicGuitarRead))
        self.assertEqual(
            set(detail_schema.__fields__),
            set(catalog_schemas.PublicGuitarRead.__fields__) | {"gallery"},
        )
        self.assertEqual(set(PublicGalleryRead.__fields__), {"photos", "cover_id"})
        self.assertEqual(
            set(PublicGalleryRead.__fields__["photos"].type_.__fields__),
            {"id", "url", "alt_text"},
        )

    def test_detail_projects_only_public_fields_from_available_gallery(self) -> None:
        guitar = _guitar(image_link="https://catalog.example/front.webp")
        front_id = legacy_photo_id(guitar.code, guitar.image_link)
        detail_id = legacy_photo_id(guitar.code, "https://catalog.example/back.webp")
        admin_gallery = AdminGalleryRead(
            photos=[
                {"id": front_id, "asset": None, "image_link": guitar.image_link, "alt_text": ""},
                {"id": detail_id, "asset": None, "image_link": "https://catalog.example/back.webp", "alt_text": "Dorso"},
            ],
            cover_id=front_id,
        )
        with (
            patch.object(guitar_repo, "get_public_guitar_by_code", return_value=guitar),
            patch.object(gallery_service, "read_live_gallery", return_value=admin_gallery),
        ):
            detail = catalog_service.read_guitar(object(), guitar_code="aurora-s")

        self.assertEqual(
            detail.gallery.dict(),
            {
                "photos": [
                    {"id": front_id, "url": guitar.image_link, "alt_text": "Aurora S, foto 1"},
                    {"id": detail_id, "url": "https://catalog.example/back.webp", "alt_text": "Dorso"},
                ],
                "cover_id": front_id,
            },
        )
        self.assertEqual(set(detail.gallery.photos[0].dict()), {"id", "url", "alt_text"})

    def test_corrupt_legacy_image_link_is_rejected(self) -> None:
        guitar = _guitar(image_link="")
        guitar.id = 12
        with (
            patch("app.repositories.guitar_gallery_repository.read_photos", return_value=[]),
        ):
            with self.assertRaises(CatalogImageInvalidError):
                gallery_service.public_gallery_read(object(), guitar)

    def test_non_cover_asset_is_public_only_through_live_gallery_membership(self) -> None:
        asset = SimpleNamespace(id=uuid4(), ready=True)
        db = _QuerySession([None, asset])
        result = catalog_media_repository.get_public_ready_asset(db, asset.id)

        self.assertIs(result, asset)
        self.assertEqual(len(db.queries), 2)
        fallback = db.queries[1]
        self.assertIn(GuitarGalleryPhoto, fallback.joined)
        self.assertIn(Guitar, fallback.joined)
        compiled_filters = " ".join(str(item) for item in fallback.filters).lower()
        self.assertIn("is_active is true", compiled_filters)
        self.assertIn("is_custom is false", compiled_filters)

    def test_ready_draft_asset_without_live_membership_is_not_public(self) -> None:
        asset = SimpleNamespace(id=uuid4(), ready=True)
        db = _QuerySession([None, None])
        result = catalog_media_repository.get_public_ready_asset(db, asset.id)
        self.assertIsNone(result)

    def test_legacy_image_change_rejects_multi_photo_gallery_before_catalog_write(self) -> None:
        db = _WriteSession()
        current = SimpleNamespace(id=12, code="aurora-s", is_custom=False, image_link="https://catalog.example/front.webp")
        rows = [SimpleNamespace(alt_text="Frente"), SimpleNamespace(alt_text="Dorso")]
        with (
            patch.object(guitar_repo, "get_guitar_by_code", return_value=current),
            patch.object(catalog_service, "_patch_values", return_value={"image_link": "https://catalog.example/new.webp"}),
            patch("app.repositories.guitar_gallery_repository.read_photos", return_value=rows),
            patch.object(catalog_service, "persist_catalog_record") as persist,
        ):
            with self.assertRaises(ApplicationError) as error:
                catalog_service.update_guitar(
                    db,
                    guitar_code="aurora-s",
                    guitar=GuitarPatch(image_link="https://catalog.example/new.webp"),
                )

        self.assertEqual(error.exception.status_code, 409)
        self.assertEqual(error.exception.code, "catalog_gallery_upgrade_required")
        persist.assert_not_called()
        self.assertEqual(db.commit_count, 0)
        self.assertEqual(db.rollback_count, 1)

    def test_legacy_noop_image_patch_does_not_read_or_collapse_multi_photo_gallery(self) -> None:
        db = _WriteSession()
        current_url = "https://catalog.example/front.webp"
        current = SimpleNamespace(id=12, code="aurora-s", is_custom=False, image_link=current_url)
        updated = SimpleNamespace(id=12, code="aurora-s", is_custom=False, image_link=current_url)
        with (
            patch.object(guitar_repo, "get_guitar_by_code", return_value=current),
            patch.object(catalog_service, "_patch_values", return_value={"image_link": current_url}),
            patch("app.repositories.guitar_gallery_repository.read_photos") as read_photos,
            patch("app.repositories.guitar_gallery_repository.replace_photos") as replace_photos,
            patch.object(catalog_service, "persist_catalog_record", return_value=updated),
            patch.object(catalog_service, "_admin_guitar_read", return_value="admin-read"),
        ):
            result = catalog_service.update_guitar(
                db,
                guitar_code="aurora-s",
                guitar=GuitarPatch(image_link=current_url),
            )

        self.assertEqual(result, "admin-read")
        read_photos.assert_not_called()
        replace_photos.assert_not_called()
        self.assertEqual(db.commit_count, 1)
        self.assertEqual(db.rollback_count, 0)

    def test_legacy_single_image_change_synchronizes_cover_and_gallery_row(self) -> None:
        db = _WriteSession()
        old_url = "https://catalog.example/front.webp"
        new_url = "https://catalog.example/new.webp"
        current = SimpleNamespace(id=12, code="aurora-s", is_custom=False, image_link=old_url)
        updated = SimpleNamespace(id=12, code="aurora-s", is_custom=False, image_link=new_url)
        old_row = SimpleNamespace(alt_text="Frente", photo_id=legacy_photo_id("aurora-s", old_url))
        replaced: list[dict[str, object]] = []
        with (
            patch.object(guitar_repo, "get_guitar_by_code", return_value=current),
            patch.object(catalog_service, "_patch_values", return_value={"image_link": new_url}),
            patch("app.repositories.guitar_gallery_repository.read_photos", return_value=[old_row]),
            patch.object(catalog_media_repository, "get_binding", return_value=None),
            patch.object(catalog_media_repository, "remove_binding") as remove_binding,
            patch(
                "app.repositories.guitar_gallery_repository.replace_photos",
                side_effect=lambda _db, _guitar_id, rows: replaced.extend(dict(row) for row in rows),
            ),
            patch.object(catalog_service, "persist_catalog_record", return_value=updated),
            patch.object(catalog_service, "_admin_guitar_read", return_value="admin-read"),
        ):
            result = catalog_service.update_guitar(
                db,
                guitar_code="aurora-s",
                guitar=GuitarPatch(image_link=new_url),
            )

        self.assertEqual(result, "admin-read")
        self.assertEqual(db.commit_count, 1)
        self.assertEqual(len(replaced), 1)
        self.assertEqual(
            replaced[0],
            {
                "photo_id": legacy_photo_id("aurora-s", new_url),
                "position": 0,
                "asset_id": None,
                "legacy_url": new_url,
                "alt_text": "Frente",
                "is_cover": True,
            },
        )
        remove_binding.assert_called_once_with(db, "guitar", 12)

    def test_legacy_metadata_patch_does_not_touch_gallery_rows(self) -> None:
        db = _WriteSession()
        current = SimpleNamespace(id=12, code="aurora-s", is_custom=False, image_link="https://catalog.example/front.webp")
        updated = SimpleNamespace(id=12, code="aurora-s", is_custom=False, image_link=current.image_link)
        with (
            patch.object(guitar_repo, "get_guitar_by_code", return_value=current),
            patch.object(catalog_service, "_patch_values", return_value={"description": "A new description"}),
            patch("app.repositories.guitar_gallery_repository.read_photos") as read_photos,
            patch("app.repositories.guitar_gallery_repository.replace_photos") as replace_photos,
            patch.object(catalog_service, "persist_catalog_record", return_value=updated),
            patch.object(catalog_service, "_admin_guitar_read", return_value="admin-read"),
        ):
            catalog_service.update_guitar(
                db,
                guitar_code="aurora-s",
                guitar=GuitarPatch(description="A new description"),
            )

        read_photos.assert_not_called()
        replace_photos.assert_not_called()

    def test_binary_catalog_media_remains_no_store(self) -> None:
        response = media_router._binary_response(b"image", "image/png")
        self.assertEqual(response.headers["cache-control"], "no-store")


if __name__ == "__main__":
    unittest.main()
