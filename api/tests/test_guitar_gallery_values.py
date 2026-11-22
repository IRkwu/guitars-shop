import unittest
from datetime import datetime, timezone
from uuid import UUID

from pydantic import ValidationError

from app.modules.catalog_admin.gallery_schemas import GalleryWrite
from app.modules.catalog_admin.gallery_values import asset_photo_id, legacy_photo_id
from app.modules.catalog_admin.schemas import (
    AdminGalleryRead,
    GalleryRevisionRead,
    PublicGalleryRead,
    RebaseRevision,
    ResourceDetail,
    ResourceGalleryDetail,
    RevisionRead,
    SaveRevision,
)


def photo(n: int, *, alt_text: str = "") -> dict[str, object]:
    asset = f"00000000-0000-4000-8000-{n:012d}"
    return {"id": f"asset:{asset}", "asset_id": asset, "alt_text": alt_text}


class GalleryValuesTests(unittest.TestCase):
    def test_limit_and_cover(self):
        photos = [photo(n) for n in range(1, 9)]
        gallery = GalleryWrite(photos=photos, cover_id=photos[2]["id"])
        self.assertEqual(len(gallery.photos), 8)
        with self.assertRaises(ValidationError):
            GalleryWrite(photos=photos + [photo(9)], cover_id=photos[0]["id"])
        with self.assertRaises(ValidationError):
            GalleryWrite(photos=[photo(1), photo(1)], cover_id=photo(1)["id"])
        with self.assertRaises(ValidationError):
            GalleryWrite(photos=[], cover_id=photo(1)["id"])
        with self.assertRaises(ValidationError):
            GalleryWrite(photos=[photo(1)], cover_id=None)

    def test_asset_photo_id_is_canonical_and_matches_its_asset(self):
        asset = UUID("00000000-0000-4000-8000-000000000001")
        self.assertEqual(asset_photo_id(asset), "asset:00000000-0000-4000-8000-000000000001")
        with self.assertRaises(ValidationError):
            GalleryWrite(
                photos=[{"id": "asset:00000000-0000-4000-8000-000000000002", "asset_id": str(asset)}],
                cover_id="asset:00000000-0000-4000-8000-000000000002",
            )

    def test_asset_uuid_field_normalizes_uppercase_but_photo_id_stays_canonical(self):
        canonical = "abcdefab-cdef-4abc-8def-abcdefabcdef"
        gallery = GalleryWrite(
            photos=[{"id": f"asset:{canonical}", "asset_id": canonical.upper(), "alt_text": ""}],
            cover_id=f"asset:{canonical}",
        )

        self.assertEqual(gallery.photos[0].asset_id, UUID(canonical))
        self.assertEqual(gallery.photos[0].id, f"asset:{canonical}")
        with self.assertRaises(ValidationError):
            GalleryWrite(
                photos=[{"id": f"asset:{canonical.upper()}", "asset_id": canonical, "alt_text": ""}],
                cover_id=f"asset:{canonical.upper()}",
            )

    def test_legacy_photo_id_has_server_issued_shape(self):
        image_link = "https://images.example.test/guitar.jpg"
        legacy_id = legacy_photo_id("demo-guitar", image_link)
        self.assertRegex(legacy_id, r"^legacy:[0-9a-f]{64}$")
        gallery = GalleryWrite(
            photos=[{"id": legacy_id, "asset_id": None, "alt_text": "Front"}],
            cover_id=legacy_id,
        )
        self.assertEqual(gallery.photos[0].id, legacy_id)
        with self.assertRaises(ValidationError):
            GalleryWrite(
                photos=[{"id": "legacy:invented", "asset_id": None}],
                cover_id="legacy:invented",
            )
        with self.assertRaises(ValidationError):
            GalleryWrite(
                photos=[{"id": "local:00000000-0000-4000-8000-000000000001", "asset_id": None}],
                cover_id="local:00000000-0000-4000-8000-000000000001",
            )

    def test_strict_json_types_and_forbidden_fields(self):
        with self.assertRaises(ValidationError):
            GalleryWrite(photos=False, cover_id=None)
        with self.assertRaises(ValidationError):
            GalleryWrite(photos={"id": "photo"}, cover_id="photo")
        with self.assertRaises(ValidationError):
            GalleryWrite(photos=[True], cover_id="photo")
        with self.assertRaises(ValidationError):
            GalleryWrite(photos=[{"id": True, "asset_id": None}], cover_id="true")
        with self.assertRaises(ValidationError):
            GalleryWrite(photos=[{"id": "legacy:" + "a" * 64, "asset_id": False}], cover_id="legacy:" + "a" * 64)
        with self.assertRaises(ValidationError):
            GalleryWrite(photos=[{"id": "legacy:" + "a" * 64, "asset_id": None, "alt_text": True}], cover_id="legacy:" + "a" * 64)
        with self.assertRaises(ValidationError):
            GalleryWrite(photos=[], cover_id=None, image_link="https://example.test/photo.jpg")
        with self.assertRaises(ValidationError):
            GalleryWrite(
                photos=[{"id": "legacy:" + "a" * 64, "asset_id": None, "object_key": "private/key"}],
                cover_id="legacy:" + "a" * 64,
            )

    def test_alt_text_is_bounded_to_two_hundred_characters(self):
        legacy_id = "legacy:" + "a" * 64
        accepted = GalleryWrite(
            photos=[{"id": legacy_id, "asset_id": None, "alt_text": "x" * 200}],
            cover_id=legacy_id,
        )
        self.assertEqual(len(accepted.photos[0].alt_text), 200)
        with self.assertRaises(ValidationError):
            GalleryWrite(
                photos=[{"id": legacy_id, "asset_id": None, "alt_text": "x" * 201}],
                cover_id=legacy_id,
            )

    def test_gallery_is_omittable_but_explicit_null_is_rejected(self):
        save = SaveRevision(expected_version=1, data={})
        self.assertNotIn("gallery", save.__fields_set__)
        requested = SaveRevision(
            expected_version=1,
            data={},
            gallery={"photos": [], "cover_id": None},
        )
        self.assertIn("gallery", requested.__fields_set__)
        with self.assertRaises(ValidationError):
            SaveRevision(expected_version=1, data={}, gallery=None)

        rebase = RebaseRevision(
            expected_version=1,
            reviewed_live_token="token",
            resolved_data={},
        )
        self.assertNotIn("gallery", rebase.__fields_set__)
        with self.assertRaises(ValidationError):
            RebaseRevision(
                expected_version=1,
                reviewed_live_token="token",
                resolved_data={},
                gallery=None,
            )

    def test_admin_gallery_read_requires_one_origin_and_no_private_keys(self):
        revision_id = UUID("10000000-0000-4000-8000-000000000001")
        asset_id = UUID("20000000-0000-4000-8000-000000000001")
        asset = {
            "id": asset_id,
            "revision_id": revision_id,
            "mime_type": "image/webp",
            "byte_size": 10,
            "width": 10,
            "height": 10,
            "preview_path": "/api/v1/admin/catalog/media/20000000-0000-4000-8000-000000000001",
        }
        gallery = AdminGalleryRead(
            photos=[
                {
                    "id": asset_photo_id(asset_id),
                    "asset": asset,
                    "image_link": None,
                    "alt_text": "Managed",
                }
            ],
            cover_id=asset_photo_id(asset_id),
        )
        self.assertEqual(gallery.photos[0].asset.id, asset_id)
        with self.assertRaises(ValidationError):
            AdminGalleryRead(
                photos=[
                    {
                        "id": asset_photo_id(asset_id),
                        "asset": asset,
                        "image_link": "https://example.test/old.jpg",
                        "alt_text": "Both origins",
                    }
                ],
                cover_id=asset_photo_id(asset_id),
            )
        with self.assertRaises(ValidationError):
            AdminGalleryRead(
                photos=[
                    {
                        "id": asset_photo_id(asset_id),
                        "asset": None,
                        "image_link": None,
                        "alt_text": "No origin",
                    }
                ],
                cover_id=asset_photo_id(asset_id),
            )
        with self.assertRaises(ValidationError):
            AdminGalleryRead(
                photos=[
                    {
                        "id": asset_photo_id(asset_id),
                        "asset": asset,
                        "image_link": None,
                        "alt_text": "Managed",
                        "object_key": "private/key",
                    }
                ],
                cover_id=asset_photo_id(asset_id),
            )

    def test_public_gallery_read_uses_server_urls(self):
        photo_id = "asset:00000000-0000-4000-8000-000000000001"
        gallery = PublicGalleryRead(
            photos=[{"id": photo_id, "url": "/api/v1/catalog/media/photo", "alt_text": "Front"}],
            cover_id=photo_id,
        )
        self.assertEqual(gallery.photos[0].url, "/api/v1/catalog/media/photo")
        with self.assertRaises(ValidationError):
            PublicGalleryRead(photos=[], cover_id=photo_id)

    def test_gallery_opt_in_dtos_do_not_change_legacy_read_shapes(self):
        legacy_revision = RevisionRead(
            id=UUID("30000000-0000-4000-8000-000000000001"),
            resource_kind="guitar",
            status="open",
            version=1,
            data={},
            created_at=datetime.now(timezone.utc),
            updated_at=datetime.now(timezone.utc),
        )
        self.assertEqual(
            set(legacy_revision.dict()),
            {
                "id",
                "resource_kind",
                "code",
                "status",
                "version",
                "data",
                "baseline_data",
                "baseline_stock",
                "primary_asset",
                "created_at",
                "updated_at",
                "publication_result",
            },
        )
        self.assertNotIn("gallery", RevisionRead.__fields__)
        self.assertNotIn("gallery_available", ResourceDetail.__fields__)
        self.assertIs(
            ResourceGalleryDetail.__fields__["open_revision"].type_,
            GalleryRevisionRead,
        )
        self.assertIn("live_gallery", ResourceGalleryDetail.__fields__)

        opt_in = GalleryRevisionRead(
            id=UUID("30000000-0000-4000-8000-000000000002"),
            resource_kind="guitar",
            status="open",
            version=1,
            data={},
            created_at=datetime.now(timezone.utc),
            updated_at=datetime.now(timezone.utc),
            gallery_available=True,
            gallery={"photos": [], "cover_id": None},
            baseline_gallery=None,
        )
        self.assertEqual(opt_in.gallery.photos, [])

    def test_admin_gallery_read_shape_rejects_duplicate_assets_and_foreign_cover(self):
        revision_id = UUID("40000000-0000-4000-8000-000000000001")
        asset_id = UUID("50000000-0000-4000-8000-000000000001")
        asset = {
            "id": asset_id,
            "revision_id": revision_id,
            "mime_type": "image/jpeg",
            "byte_size": 10,
            "width": 10,
            "height": 10,
            "preview_path": "/preview",
        }
        with self.assertRaises(ValidationError):
            AdminGalleryRead(
                photos=[
                    {"id": asset_photo_id(asset_id), "asset": asset, "image_link": None, "alt_text": "A"},
                    {"id": asset_photo_id(asset_id), "asset": asset, "image_link": None, "alt_text": "B"},
                ],
                cover_id=asset_photo_id(asset_id),
            )
        with self.assertRaises(ValidationError):
            AdminGalleryRead(photos=[], cover_id="legacy:" + "a" * 64)


if __name__ == "__main__":
    unittest.main()
