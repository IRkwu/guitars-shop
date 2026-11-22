from __future__ import annotations

import unittest
from types import SimpleNamespace
from unittest.mock import patch

from fastapi import FastAPI, Response
from fastapi.routing import APIRoute
from starlette.requests import Request

from app.api.dependencies import (
    get_current_user,
    require_admin,
    require_catalog_manager,
    require_csrf,
)
from app.core.errors import PermissionDeniedError
from app.core.roles import UserRole
from app.database.session import get_db
from app.modules.catalog.router import admin_router as catalog_admin_router
from app.modules.catalog.router import router as public_catalog_router
from app.modules.catalog_admin import router as catalog_admin_routes
from app.modules.catalog_admin.media_service import get_media_capabilities
from app.modules.orders.router import admin_router as admin_orders_router
from app.modules.shipments.router import admin_router as admin_shipments_router
from app.modules.users.router import admin_router as admin_users_router
from app.modules.users.router import router as customer_users_router


class _FakeUser:
    def __init__(self, role: str, *, is_active: bool = True) -> None:
        self.id = 1
        self.rut = "12345678-5"
        self.first_name = "Ada"
        self.last_name = "Lovelace"
        self.email = "ada@example.com"
        self.hashed_password = "stored-hash"
        self.phone = "123456789"
        self.birth_date = "1990-01-01"
        self.role = role
        self.is_active = is_active

    @property
    def is_admin(self) -> bool:
        return self.role == UserRole.ADMIN.value


def _user(role: str, *, is_active: bool = True) -> _FakeUser:
    return _FakeUser(role, is_active=is_active)


def _test_app() -> FastAPI:
    app = FastAPI()
    app.include_router(public_catalog_router)
    app.include_router(catalog_admin_router)
    app.include_router(customer_users_router)
    app.include_router(admin_users_router)
    app.include_router(admin_orders_router)
    app.include_router(admin_shipments_router)
    app.dependency_overrides[get_current_user] = lambda: _user(UserRole.ADMIN.value)
    app.dependency_overrides[get_db] = lambda: object()
    return app


def _dependency_calls(route: APIRoute) -> set[object]:
    calls: set[object] = set()

    def visit(dependant: object) -> None:
        for dependency in getattr(dependant, "dependencies", []):
            calls.add(dependency.call)
            visit(dependency)

    visit(route.dependant)
    return calls


class RoleDependencyTests(unittest.TestCase):
    def test_administrator_and_catalog_role_matrix(self) -> None:
        for role in (UserRole.ADMIN.value, UserRole.CATALOG_MANAGER.value, UserRole.USER.value, "owner"):
            with self.subTest(role=role):
                user = _user(role)
                if role == UserRole.ADMIN.value:
                    self.assertIs(require_admin(user), user)
                else:
                    with self.assertRaises(PermissionDeniedError):
                        require_admin(user)

                if role in (UserRole.ADMIN.value, UserRole.CATALOG_MANAGER.value):
                    self.assertIs(require_catalog_manager(user), user)
                else:
                    with self.assertRaises(PermissionDeniedError):
                        require_catalog_manager(user)

    def test_inactive_account_is_denied_by_both_role_dependencies(self) -> None:
        inactive_admin = _user(UserRole.ADMIN.value, is_active=False)
        inactive_manager = _user(UserRole.CATALOG_MANAGER.value, is_active=False)
        for dependency, user in (
            (require_admin, inactive_admin),
            (require_catalog_manager, inactive_manager),
        ):
            with self.subTest(dependency=dependency.__name__):
                with self.assertRaises(PermissionDeniedError):
                    dependency(user)

    def test_csrf_requires_matching_cookie_and_header(self) -> None:
        token = "a" * 43
        self.assertIsNone(require_csrf(csrf_cookie=token, csrf_header=token))
        for cookie, header in ((None, token), (token, None), (token, "b" * 43)):
            with self.subTest(cookie=cookie, header=header):
                with self.assertRaises(PermissionDeniedError):
                    require_csrf(csrf_cookie=cookie, csrf_header=header)


class AdminRoutePolicyTests(unittest.TestCase):
    def setUp(self) -> None:
        self.app = _test_app()
        self.routes = {
            route.path: route
            for route in self.app.routes
            if isinstance(route, APIRoute)
        }

    def test_catalog_admin_routes_use_manager_guard_not_admin_guard(self) -> None:
        catalog_routes = [
            route for route in self.routes.values() if route.path.startswith("/admin/catalog/")
        ]
        self.assertGreater(len(catalog_routes), 0)
        for route in catalog_routes:
            with self.subTest(path=route.path):
                dependencies = _dependency_calls(route)
                self.assertIn(require_catalog_manager, dependencies)
                self.assertNotIn(require_admin, dependencies)

    def test_users_orders_and_shipments_stay_admin_only(self) -> None:
        for prefix in ("/admin/users", "/admin/orders", "/admin/shipments"):
            protected = [route for route in self.routes.values() if route.path.startswith(prefix)]
            self.assertGreater(len(protected), 0)
            for route in protected:
                with self.subTest(path=route.path):
                    dependencies = _dependency_calls(route)
                    self.assertIn(require_admin, dependencies)
                    self.assertNotIn(require_catalog_manager, dependencies)

    def test_customer_registration_and_public_catalog_routes_remain_unprotected(self) -> None:
        public_routes = [
            route
            for route in self.routes.values()
            if route.path.startswith("/catalog/") and not route.path.startswith("/admin/")
        ]
        self.assertGreater(len(public_routes), 0)
        for route in public_routes:
            dependencies = _dependency_calls(route)
            self.assertNotIn(require_admin, dependencies)
            self.assertNotIn(require_catalog_manager, dependencies)
        for path in ("/users", "/users/me"):
            self.assertNotIn(require_admin, _dependency_calls(self.routes[path]))
            self.assertNotIn(require_catalog_manager, _dependency_calls(self.routes[path]))

    def test_csrf_and_delete_204_contracts_remain_on_admin_writes(self) -> None:
        protected_writes = [
            route
            for route in self.routes.values()
            if route.path.startswith(("/admin/catalog/", "/admin/users"))
            and route.methods.intersection({"POST", "PUT", "PATCH", "DELETE"})
        ]
        self.assertGreater(len(protected_writes), 0)
        for route in protected_writes:
            with self.subTest(path=route.path):
                self.assertIn(require_csrf, _dependency_calls(route))
        delete_user_route = self.routes["/admin/users/{user_id}"]
        self.assertEqual(delete_user_route.status_code, 204)

    def test_catalog_inventory_keeps_no_store_read(self) -> None:
        inventory_route = self.routes["/admin/catalog/inventory"]
        request = Request(
            {
                "type": "http",
                "http_version": "1.1",
                "method": "GET",
                "scheme": "http",
                "path": "/admin/catalog/inventory",
                "raw_path": b"/admin/catalog/inventory",
                "query_string": b"section=guitars",
                "headers": [],
                "server": ("test", 80),
                "client": ("test", 1),
            }
        )
        response = Response()
        with patch.object(catalog_admin_routes, "list_inventory", return_value=None):
            inventory_route.endpoint(
                request,
                response,
                _admin=_user(UserRole.CATALOG_MANAGER.value),
                db=object(),
            )
        self.assertEqual(response.headers["Cache-Control"], "no-store")

    def test_admin_user_routes_are_registered_on_isolated_fastapi_app(self) -> None:
        self.assertIn(get_current_user, self.app.dependency_overrides)
        self.assertIn(get_db, self.app.dependency_overrides)
        self.assertIn("/admin/users/{user_id}", self.routes)

    def test_disabled_media_provider_reports_capabilities_without_cloud_io(self) -> None:
        with patch(
            "app.core.config.get_settings",
            return_value=SimpleNamespace(catalog_media_provider="disabled"),
        ):
            capabilities = get_media_capabilities()

        self.assertEqual(capabilities.provider, "disabled")
        self.assertFalse(capabilities.available)
        self.assertEqual(capabilities.reason, "disabled")


if __name__ == "__main__":
    unittest.main()
