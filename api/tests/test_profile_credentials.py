from __future__ import annotations

import unittest
from unittest.mock import Mock, patch

from pydantic import ValidationError
from starlette.responses import Response

from app.core.config import Settings
from app.core.errors import InvalidCurrentPasswordError, TooManyRequestsError
from app.core.rate_limit import ALL_LIMITERS
from app.core.roles import UserRole
from app.core.security import ACCESS_COOKIE_NAME, CSRF_COOKIE_NAME
from app.modules.users import router as users_router
from app.modules.users import service
from app.modules.users.schemas import UserUpdate

CURRENT_CSRF_TOKEN = "a" * 43


class _FakeUser:
    def __init__(self, hashed_password: str = "stored-hash") -> None:
        self.id = 5
        self.rut = "12345678-5"
        self.first_name = "Ada"
        self.last_name = "Lovelace"
        self.email = "ada@example.com"
        self.hashed_password = hashed_password
        self.phone = "123456789"
        self.birth_date = "1990-01-01"
        self.role = UserRole.USER.value
        self.is_active = True

    @property
    def is_admin(self) -> bool:
        return False


def _security() -> Mock:
    security = Mock()
    security.verify_password.side_effect = lambda password, _hash: password == "correct-password"
    security.hash_password.return_value = "new-hash"
    return security


class UserUpdateSchemaTests(unittest.TestCase):
    def test_email_change_requires_current_password(self) -> None:
        with self.assertRaises(ValidationError):
            UserUpdate(email="new@example.com")
        UserUpdate(email="new@example.com", current_password="correct-password")

    def test_password_change_requires_current_password(self) -> None:
        with self.assertRaises(ValidationError):
            UserUpdate(password="new-password-123")
        UserUpdate(password="new-password-123", current_password="correct-password")

    def test_current_password_alone_is_rejected(self) -> None:
        with self.assertRaises(ValidationError):
            UserUpdate(current_password="correct-password")

    def test_every_change_requires_current_password(self) -> None:
        for fields in ({"first_name": "Ada"}, {"phone": "912345678"}, {"last_name": "Byron"}):
            with self.subTest(fields=fields), self.assertRaises(ValidationError):
                UserUpdate(**fields)
        UserUpdate(first_name="Ada", current_password="correct-password")

    def test_birth_date_is_not_editable(self) -> None:
        with self.assertRaises(ValidationError):
            UserUpdate(birth_date="1990-01-01", current_password="correct-password")


class UpdateCurrentUserServiceTests(unittest.TestCase):
    def setUp(self) -> None:
        for limiter in ALL_LIMITERS:
            limiter.clear()
            self.addCleanup(limiter.clear)
        self.stored_user = _FakeUser()
        self.update_fields = Mock(return_value=_FakeUser())
        patches = (
            patch.object(service.user_repo, "get_active_user_by_id", return_value=self.stored_user),
            patch.object(service.user_repo, "get_user_by_email", return_value=None),
            patch.object(service.user_repo, "update_user_fields", self.update_fields),
        )
        for patcher in patches:
            patcher.start()
            self.addCleanup(patcher.stop)

    def _update(self, **fields):
        return service.update_current_user(
            Mock(), user_id=5, user=UserUpdate(**fields), security=_security()
        )

    def test_email_change_with_wrong_password_is_rejected(self) -> None:
        with self.assertRaises(InvalidCurrentPasswordError):
            self._update(email="new@example.com", current_password="wrong-password")
        self.update_fields.assert_not_called()

    def test_name_change_with_wrong_password_is_rejected(self) -> None:
        with self.assertRaises(InvalidCurrentPasswordError):
            self._update(first_name="Grace", current_password="wrong-password")
        self.update_fields.assert_not_called()

    def test_email_change_with_correct_password_is_saved(self) -> None:
        self._update(email="New@Example.com", current_password="correct-password")
        values = self.update_fields.call_args.kwargs["values"]
        self.assertEqual(values["email"], "new@example.com")
        self.assertNotIn("hashed_password", values)

    def test_five_wrong_passwords_then_429(self) -> None:
        for _ in range(5):
            with self.assertRaises(InvalidCurrentPasswordError):
                self._update(email="new@example.com", current_password="wrong-password")
        with self.assertRaises(TooManyRequestsError):
            self._update(email="new@example.com", current_password="correct-password")

    def test_password_change_hashes_new_password(self) -> None:
        self._update(password="new-password-123", current_password="correct-password")
        values = self.update_fields.call_args.kwargs["values"]
        self.assertEqual(values["hashed_password"], "new-hash")


class UpdateCurrentUserRouteTests(unittest.TestCase):
    def _call(self, body: UserUpdate, csrf_cookie: str | None = CURRENT_CSRF_TOKEN) -> Response:
        response = Response()
        security = Mock()
        security.create_access_token.return_value = "fresh-token"
        with (
            patch.object(users_router.service, "update_current_user", return_value="updated"),
            patch.object(
                users_router.user_repo,
                "get_active_user_by_id",
                return_value=_FakeUser("new-hash"),
            ),
        ):
            result = users_router.update_current_user(
                user=body,
                response=response,
                current_user=_FakeUser(),
                _csrf=None,
                csrf_cookie=csrf_cookie,
                db=object(),
                security=security,
                settings=Settings(
                    app_env="test",
                    database_url=None,
                    jwt_secret="fictional-jwt-secret",
                    jwt_algorithm="HS256",
                    access_token_expire_minutes=30,
                    cors_allowed_origins=("http://localhost:5173",),
                ),
            )
        self.assertEqual(result, "updated")
        self.security = security
        return response

    def test_password_change_reissues_session_and_csrf_cookies(self) -> None:
        response = self._call(UserUpdate(password="new-password-123", current_password="correct-password"))
        cookies = response.headers.getlist("set-cookie")
        self.assertEqual(len(cookies), 2)
        self.assertTrue(cookies[0].startswith(f"{ACCESS_COOKIE_NAME}=fresh-token"))
        self.assertTrue(cookies[1].startswith(f"{CSRF_COOKIE_NAME}={CURRENT_CSRF_TOKEN};"))
        self.security.create_access_token.assert_called_once_with(5, "new-hash")

    def test_password_change_without_valid_csrf_cookie_keeps_it_untouched(self) -> None:
        for csrf_cookie in (None, "not-a-valid-token"):
            response = self._call(
                UserUpdate(password="new-password-123", current_password="correct-password"),
                csrf_cookie=csrf_cookie,
            )
            cookies = response.headers.getlist("set-cookie")
            self.assertEqual(len(cookies), 1)
            self.assertTrue(cookies[0].startswith(f"{ACCESS_COOKIE_NAME}=fresh-token"))

    def test_other_changes_keep_current_cookie(self) -> None:
        response = self._call(UserUpdate(first_name="Ada", current_password="correct-password"))
        self.assertEqual(response.headers.getlist("set-cookie"), [])


if __name__ == "__main__":
    unittest.main()
