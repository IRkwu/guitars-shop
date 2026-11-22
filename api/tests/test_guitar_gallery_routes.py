from __future__ import annotations

import unittest
from datetime import datetime, timezone
from types import SimpleNamespace
from unittest.mock import patch
from uuid import uuid4

from fastapi import Response
from fastapi.routing import APIRoute

from app.api.dependencies import require_catalog_manager, require_csrf
from app.modules.catalog_admin import revision_service
from app.modules.catalog_admin.router import router
from app.modules.catalog_admin.schemas import (
    GalleryRevisionRead,
    ResourceDetail,
    ResourceGalleryDetail,
    RevisionRead,
)


def _dependencies(route: APIRoute) -> set[object]:
    calls: set[object] = set()

    def visit(dependant: object) -> None:
        for dependency in getattr(dependant, "dependencies", []):
            calls.add(dependency.call)
            visit(dependency)

    visit(route.dependant)
    return calls


def _revision() -> RevisionRead:
    now = datetime(2026, 10, 10, tzinfo=timezone.utc)
    return RevisionRead(
        id=uuid4(),
        resource_kind="guitar",
        code="guitar-12",
        status="open",
        version=3,
        data={"code": "guitar-12", "is_custom": False},
        baseline_data={"code": "guitar-12", "is_custom": False},
        baseline_stock=3,
        primary_asset=None,
        created_at=now,
        updated_at=now,
        publication_result=None,
    )


class GuitarGalleryRouteTests(unittest.TestCase):
    def setUp(self) -> None:
        self.routes = {
            (route.path, method): route
            for route in router.routes
            if isinstance(route, APIRoute)
            for method in route.methods
        }

    def test_opt_in_revision_query_is_forwarded_and_write_guards_remain(self) -> None:
        revision_id = uuid4()
        revision_route = self.routes[("/revisions/{revision_id}", "GET")]
        result = _revision()
        db = object()
        with patch.object(revision_service, "read_revision", return_value=result) as read:
            response = revision_route.endpoint(
                str(revision_id),
                Response(),
                include_gallery=True,
                _admin=SimpleNamespace(id=7),
                db=db,
            )

        self.assertEqual(response["id"], result.id)
        read.assert_called_once_with(db, revision_id, include_gallery=True)
        patch_route = self.routes[("/revisions/{revision_id}", "PATCH")]
        self.assertIn(require_catalog_manager, _dependencies(patch_route))

        save_route = patch_route
        self.assertIn(require_csrf, _dependencies(save_route))

    def test_detail_query_is_forwarded_without_changing_manager_guard(self) -> None:
        detail_route = self.routes[("/inventory/{resource_kind}/{code}", "GET")]
        expected = ResourceGalleryDetail(
            resource_kind="guitar",
            code="guitar-12",
            live_data={
                "code": "guitar-12",
                "model": "Modelo 12",
                "brand": "Marca",
                "sale_price": 100_000,
                "stock": 3,
                "is_custom": False,
            },
            open_revision=None,
            current_live_token="token",
            gallery_available=False,
            live_gallery=None,
        )
        with patch(
            "app.modules.catalog_admin.router.read_resource_detail",
            return_value=expected,
        ) as read:
            response = detail_route.endpoint(
                "guitar",
                "guitar-12",
                Response(),
                include_gallery=True,
                _admin=SimpleNamespace(id=7),
                db=object(),
            )

        self.assertEqual(response["resource_kind"], expected.resource_kind)
        self.assertFalse(response["gallery_available"])
        self.assertTrue(read.call_args.kwargs["include_gallery"])
        self.assertIn(require_catalog_manager, _dependencies(detail_route))
        self.assertTrue(detail_route.response_model_exclude_unset)

    def test_legacy_response_models_exclude_unset_gallery_fields(self) -> None:
        revision = _revision()
        legacy_revision_response = GalleryRevisionRead.parse_obj(revision.dict())
        self.assertNotIn("gallery", legacy_revision_response.dict(exclude_unset=True))
        self.assertNotIn(
            "gallery_available",
            legacy_revision_response.dict(exclude_unset=True),
        )

        detail = ResourceDetail(
            resource_kind="guitar",
            code="guitar-12",
            live_data={
                "code": "guitar-12",
                "model": "Modelo 12",
                "brand": "Marca",
                "sale_price": 100_000,
                "stock": 3,
                "is_custom": False,
            },
            open_revision=revision,
            current_live_token="token",
        )
        projected_detail = ResourceGalleryDetail.parse_obj(detail.dict())
        response = projected_detail.dict(exclude_unset=True)
        self.assertNotIn("gallery_available", response)
        self.assertNotIn("live_gallery", response)
        self.assertNotIn("gallery", response["open_revision"])
        self.assertNotIn("gallery_available", response["open_revision"])

    def test_revision_write_routes_keep_csrf_and_exclude_unset_defaults(self) -> None:
        write_paths = (
            ("/revisions", "POST"),
            ("/inventory/{resource_kind}/{code}/revision", "POST"),
            ("/revisions/{revision_id}", "PATCH"),
            ("/revisions/{revision_id}/discard", "POST"),
            ("/revisions/{revision_id}/restore", "POST"),
            ("/revisions/{revision_id}/rebase", "POST"),
        )
        for key in write_paths:
            route = self.routes[key]
            with self.subTest(path=key[0]):
                self.assertIn(require_catalog_manager, _dependencies(route))
                self.assertIn(require_csrf, _dependencies(route))
                self.assertTrue(route.response_model_exclude_unset)


if __name__ == "__main__":
    unittest.main()
