from __future__ import annotations

import unittest
from types import SimpleNamespace
from unittest.mock import Mock, patch

from starlette.requests import Request
from starlette.responses import Response

from app.core.config import Settings
from app.core.errors import InvalidCredentialsError, TooManyRequestsError
from app.core.rate_limit import ALL_LIMITERS, login_failures_by_email
from app.modules.auth import router as auth_router
from app.modules.auth import service as auth_service
from app.modules.auth.schemas import SessionCreate
from app.modules.users import router as users_router


def _settings() -> Settings:
    return Settings(
        app_env="test",
        database_url="postgresql://localhost/fictional",
        jwt_secret="fictional-jwt-secret",
        jwt_algorithm="HS256",
        access_token_expire_minutes=30,
        cors_allowed_origins=("http://localhost:5173",),
    )


def _request(ip: str = "203.0.113.9") -> Request:
    return Request(
        {
            "type": "http",
            "method": "POST",
            "path": "/",
            "headers": [],
            "query_string": b"",
            "client": (ip, 5000),
        }
    )


def _user() -> SimpleNamespace:
    return SimpleNamespace(
        id=3,
        first_name="Ada",
        last_name="Lovelace",
        role="user",
        hashed_password="stored-hash",
        is_active=True,
    )


class _LimiterIsolation(unittest.TestCase):
    def setUp(self) -> None:
        for limiter in ALL_LIMITERS:
            limiter.clear()
            self.addCleanup(limiter.clear)


class LoginRateLimitTests(_LimiterIsolation):
    def _login(self, *, email: str = "ada@example.com", ip: str = "203.0.113.9", user=None):
        security = Mock()
        security.create_access_token.return_value = "fictional-token"
        with patch.object(auth_router, "authenticate", return_value=user):
            return auth_router.create_session(
                credentials=SessionCreate(email=email, password="password-123"),
                request=_request(ip),
                response=Response(),
                db=object(),
                security=security,
                settings=_settings(),
            )

    def test_five_failures_per_email_then_429(self) -> None:
        for _ in range(5):
            with self.assertRaises(InvalidCredentialsError):
                self._login()
        with self.assertRaises(TooManyRequestsError) as raised:
            self._login()
        self.assertGreater(raised.exception.details["retry_after_seconds"], 0)

    def test_email_key_is_normalized(self) -> None:
        for _ in range(5):
            with self.assertRaises(InvalidCredentialsError):
                self._login(email="Ada@Example.com")
        with self.assertRaises(TooManyRequestsError):
            self._login(email="ada@example.com")

    def test_success_resets_email_failures(self) -> None:
        for _ in range(4):
            with self.assertRaises(InvalidCredentialsError):
                self._login()
        self._login(user=_user())
        for _ in range(5):
            with self.assertRaises(InvalidCredentialsError):
                self._login()

    def test_thirty_attempts_per_ip_then_429(self) -> None:
        for index in range(30):
            with self.assertRaises(InvalidCredentialsError):
                self._login(email=f"user{index}@example.com")
        with self.assertRaises(TooManyRequestsError):
            self._login(email="other@example.com")
        login_failures_by_email.clear()


class RegistrationRateLimitTests(_LimiterIsolation):
    def test_ten_registrations_per_ip_per_hour_then_429(self) -> None:
        with patch.object(users_router.service, "create_user", return_value="created"):
            for _ in range(10):
                users_router.register_user(
                    user=object(), request=_request(), db=object(), security=object()
                )
            with self.assertRaises(TooManyRequestsError):
                users_router.register_user(
                    user=object(), request=_request(), db=object(), security=object()
                )
            users_router.register_user(
                user=object(), request=_request("198.51.100.1"), db=object(), security=object()
            )


class TimingEqualisationTests(unittest.TestCase):
    def test_unknown_email_runs_dummy_bcrypt(self) -> None:
        security = Mock()
        with patch.object(auth_service, "get_active_user_by_email", return_value=None):
            result = auth_service.authenticate(
                db=object(), email="nobody@example.com", password="password-123", security=security
            )
        self.assertIsNone(result)
        security.verify_dummy_password.assert_called_once_with("password-123")
        security.verify_password.assert_not_called()

    def test_known_email_verifies_real_hash(self) -> None:
        security = Mock()
        security.verify_password.return_value = True
        user = _user()
        with patch.object(auth_service, "get_active_user_by_email", return_value=user):
            result = auth_service.authenticate(
                db=object(), email="ada@example.com", password="password-123", security=security
            )
        self.assertIs(result, user)
        security.verify_dummy_password.assert_not_called()


if __name__ == "__main__":
    unittest.main()
