from __future__ import annotations

import asyncio
import unittest
from types import SimpleNamespace
from unittest.mock import AsyncMock, MagicMock, patch
from uuid import uuid4

from fastapi.routing import APIRoute
from pydantic import ValidationError

from app.api.dependencies import require_admin, require_catalog_manager, require_csrf
from app.modules.catalog_admin import availability_service
from app.modules.catalog_admin import router as catalog_admin_routes
from app.modules.catalog_admin.errors import (
    CatalogPayloadInvalidError,
    CatalogPendingRevisionError,
)
from app.modules.catalog_admin.schemas import AvailabilityRequest

GUITAR_CODE = "guitar-12"


def _detail(*, is_active: bool = True, open_revision: object | None = None) -> SimpleNamespace:
    return SimpleNamespace(live_data={"is_active": is_active}, open_revision=open_revision)


class AvailabilityRequestTests(unittest.TestCase):
    def test_accepts_only_strict_booleans_without_extra_fields(self) -> None:
        self.assertIs(AvailabilityRequest.parse_obj({"is_active": False}).is_active, False)
        self.assertIs(AvailabilityRequest.parse_obj({"is_active": True}).is_active, True)
        for payload in (
            {"is_active": "false"},
            {"is_active": 0},
            {},
            {"is_active": True, "code": GUITAR_CODE},
        ):
            with self.subTest(payload=payload), self.assertRaises(ValidationError):
                AvailabilityRequest.parse_obj(payload)


class SetAvailabilityTests(unittest.TestCase):
    def setUp(self) -> None:
        self.db = MagicMock()
        self.actor = SimpleNamespace(id=7)
        self.opened = SimpleNamespace(id=uuid4(), version=1)
        self.saved = SimpleNamespace(id=self.opened.id, version=2)
        self.outcome = SimpleNamespace(revision=self.opened, created=True)

    def _run(self, *, is_active: bool) -> None:
        availability_service.set_availability(
            self.db,
            self.actor,
            resource_kind="guitar",
            code=GUITAR_CODE,
            is_active=is_active,
        )

    def test_no_change_when_resource_already_has_requested_state(self) -> None:
        with (
            patch.object(
                availability_service, "read_resource_detail", return_value=_detail(is_active=False)
            ),
            patch.object(
                availability_service.revision_service, "_open_revision_with_outcome"
            ) as open_revision,
        ):
            self._run(is_active=False)
        open_revision.assert_not_called()

    def test_open_draft_blocks_the_change(self) -> None:
        with (
            patch.object(
                availability_service,
                "read_resource_detail",
                return_value=_detail(open_revision=object()),
            ),
            patch.object(
                availability_service.revision_service, "_open_revision_with_outcome"
            ) as open_revision,
        ):
            with self.assertRaises(CatalogPendingRevisionError) as raised:
                self._run(is_active=False)
        self.assertEqual(raised.exception.error_code, "catalog_pending_revision")
        self.assertEqual(raised.exception.error_status_code, 409)
        open_revision.assert_not_called()

    def test_concurrent_foreign_draft_is_not_touched(self) -> None:
        foreign = SimpleNamespace(revision=self.opened, created=False)
        with (
            patch.object(
                availability_service, "read_resource_detail", return_value=_detail(is_active=True)
            ),
            patch.object(
                availability_service.revision_service,
                "_open_revision_with_outcome",
                return_value=foreign,
            ) as open_revision,
            patch.object(availability_service.revision_service, "save_revision") as save_revision,
            patch.object(availability_service.publication_service, "publish_revision") as publish,
            patch.object(availability_service.revision_service, "discard_revision") as discard,
        ):
            with self.assertRaises(CatalogPendingRevisionError) as raised:
                self._run(is_active=False)
        self.assertEqual(raised.exception.error_code, "catalog_pending_revision")
        open_revision.assert_called_once_with(self.db, self.actor, "guitar", GUITAR_CODE)
        save_revision.assert_not_called()
        publish.assert_not_called()
        discard.assert_not_called()

    def test_opens_saves_only_availability_and_publishes_with_versions(self) -> None:
        with (
            patch.object(
                availability_service, "read_resource_detail", return_value=_detail(is_active=True)
            ) as read_detail,
            patch.object(
                availability_service.revision_service,
                "_open_revision_with_outcome",
                return_value=self.outcome,
            ) as open_revision,
            patch.object(
                availability_service.revision_service, "save_revision", return_value=self.saved
            ) as save_revision,
            patch.object(availability_service.publication_service, "publish_revision") as publish,
            patch.object(availability_service.revision_service, "discard_revision") as discard,
        ):
            self._run(is_active=False)

        read_detail.assert_called_once_with(self.db, resource_kind="guitar", code=GUITAR_CODE)
        open_revision.assert_called_once_with(self.db, self.actor, "guitar", GUITAR_CODE)
        save_args = save_revision.call_args.args
        self.assertEqual(save_args[:3], (self.db, self.actor, self.opened.id))
        self.assertEqual(save_args[3].expected_version, 1)
        self.assertEqual(save_args[3].data, {"is_active": False})
        self.assertEqual(save_args[3].__fields_set__, {"expected_version", "data"})
        publish.assert_called_once_with(self.db, self.actor, self.opened.id, 2)
        discard.assert_not_called()

    def test_publish_failure_discards_saved_revision_and_reraises(self) -> None:
        failure = CatalogPayloadInvalidError({"reason": "invalid_payload"})
        with (
            patch.object(
                availability_service, "read_resource_detail", return_value=_detail(is_active=False)
            ),
            patch.object(
                availability_service.revision_service,
                "_open_revision_with_outcome",
                return_value=self.outcome,
            ),
            patch.object(
                availability_service.revision_service, "save_revision", return_value=self.saved
            ),
            patch.object(
                availability_service.publication_service, "publish_revision", side_effect=failure
            ),
            patch.object(availability_service.revision_service, "discard_revision") as discard,
        ):
            with self.assertRaises(CatalogPayloadInvalidError) as raised:
                self._run(is_active=True)
        self.assertIs(raised.exception, failure)
        discard_args = discard.call_args.args
        self.assertEqual(discard_args[:3], (self.db, self.actor, self.opened.id))
        self.assertEqual(discard_args[3].expected_version, 2)

    def test_save_failure_discards_opened_revision_version(self) -> None:
        failure = CatalogPayloadInvalidError({"reason": "invalid_payload"})
        with (
            patch.object(
                availability_service, "read_resource_detail", return_value=_detail(is_active=True)
            ),
            patch.object(
                availability_service.revision_service,
                "_open_revision_with_outcome",
                return_value=self.outcome,
            ),
            patch.object(
                availability_service.revision_service, "save_revision", side_effect=failure
            ),
            patch.object(availability_service.publication_service, "publish_revision") as publish,
            patch.object(availability_service.revision_service, "discard_revision") as discard,
        ):
            with self.assertRaises(CatalogPayloadInvalidError):
                self._run(is_active=False)
        publish.assert_not_called()
        self.assertEqual(discard.call_args.args[3].expected_version, 1)

    def test_discard_failure_rolls_back_and_keeps_original_error(self) -> None:
        failure = CatalogPayloadInvalidError({"reason": "invalid_payload"})
        with (
            patch.object(
                availability_service, "read_resource_detail", return_value=_detail(is_active=True)
            ),
            patch.object(
                availability_service.revision_service,
                "_open_revision_with_outcome",
                return_value=self.outcome,
            ),
            patch.object(
                availability_service.revision_service, "save_revision", return_value=self.saved
            ),
            patch.object(
                availability_service.publication_service, "publish_revision", side_effect=failure
            ),
            patch.object(
                availability_service.revision_service,
                "discard_revision",
                side_effect=RuntimeError("discard failed"),
            ),
            patch.object(availability_service, "rollback_safely") as rollback,
            self.assertLogs(availability_service.logger, level="WARNING") as logs,
        ):
            with self.assertRaises(CatalogPayloadInvalidError) as raised:
                self._run(is_active=False)
        self.assertIs(raised.exception, failure)
        rollback.assert_called_once_with(self.db, preserve_active_error=False)
        self.assertEqual(len(logs.records), 1)
        self.assertEqual(logs.records[0].getMessage(), "catalog_availability_discard_failed")
        self.assertIsNotNone(logs.records[0].exc_info)


AVAILABILITY_PATH = "/inventory/{resource_kind}/{code}/availability"


def _dependencies(route: APIRoute) -> set[object]:
    calls: set[object] = set()

    def visit(dependant: object) -> None:
        for dependency in getattr(dependant, "dependencies", []):
            calls.add(dependency.call)
            visit(dependency)

    visit(route.dependant)
    return calls


class AvailabilityRouteTests(unittest.TestCase):
    def setUp(self) -> None:
        matches = [
            route
            for route in catalog_admin_routes.router.routes
            if isinstance(route, APIRoute) and route.path == AVAILABILITY_PATH
        ]
        self.assertEqual(len(matches), 1)
        self.route = matches[0]

    def test_route_is_a_guarded_put_returning_204(self) -> None:
        self.assertEqual(self.route.methods, {"PUT"})
        self.assertEqual(self.route.status_code, 204)
        dependencies = _dependencies(self.route)
        for dependency in (require_catalog_manager, require_csrf):
            with self.subTest(dependency=dependency.__name__):
                self.assertIn(dependency, dependencies)
        self.assertNotIn(require_admin, dependencies)

    def test_endpoint_forwards_parsed_request_to_service(self) -> None:
        db = object()
        admin = SimpleNamespace(id=7)
        reader = AsyncMock(return_value=AvailabilityRequest(is_active=False))
        with (
            patch.object(catalog_admin_routes, "read_json_model", new=reader),
            patch.object(availability_service, "set_availability") as set_availability,
        ):
            response = asyncio.run(
                self.route.endpoint(
                    "guitar",
                    GUITAR_CODE,
                    request=object(),
                    _admin=admin,
                    _csrf=None,
                    db=db,
                )
            )
        self.assertEqual(response.status_code, 204)
        reader.assert_awaited_once()
        self.assertIs(reader.await_args.args[1], AvailabilityRequest)
        set_availability.assert_called_once_with(
            db,
            admin,
            resource_kind="guitar",
            code=GUITAR_CODE,
            is_active=False,
        )

    def test_endpoint_rejects_unknown_resource_kind_before_service(self) -> None:
        reader = AsyncMock(return_value=AvailabilityRequest(is_active=True))
        with (
            patch.object(catalog_admin_routes, "read_json_model", new=reader),
            patch.object(availability_service, "set_availability") as set_availability,
        ):
            with self.assertRaises(CatalogPayloadInvalidError):
                asyncio.run(
                    self.route.endpoint(
                        "pedal",
                        GUITAR_CODE,
                        request=object(),
                        _admin=SimpleNamespace(id=7),
                        _csrf=None,
                        db=object(),
                    )
                )
        set_availability.assert_not_called()


if __name__ == "__main__":
    unittest.main()
