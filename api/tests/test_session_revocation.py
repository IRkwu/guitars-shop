from __future__ import annotations

import unittest
from contextlib import nullcontext
from datetime import datetime, timedelta, timezone
from types import SimpleNamespace
from unittest.mock import patch

from jose import jwt
from starlette.requests import Request
from starlette.responses import Response

from app.api import dependencies
from app.core.config import Settings
from app.core.errors import AuthenticationRequiredError
from app.core.security import SecurityService
from app.core.session_revocation import RevokedTokenStore, revoked_tokens
from app.modules.auth import router as auth_router

_SECRET = "fictional-jwt-secret"


def _settings() -> Settings:
    return Settings(
        app_env="test",
        database_url="postgresql://localhost/fictional",
        jwt_secret=_SECRET,
        jwt_algorithm="HS256",
        access_token_expire_minutes=30,
        cors_allowed_origins=("http://localhost:5173",),
    )


def _request() -> Request:
    return Request({"type": "http", "method": "GET", "path": "/", "headers": [], "query_string": b""})


def _user(password_hash: str = "stored-hash-v1") -> SimpleNamespace:
    return SimpleNamespace(id=7, hashed_password=password_hash, is_active=True)


class PasswordFingerprintTests(unittest.TestCase):
    def setUp(self) -> None:
        self.security = SecurityService(_settings())

    def test_token_carries_fingerprint(self) -> None:
        token = self.security.create_access_token(7, "stored-hash-v1")
        payload = self.security.decode_access_token(token)
        self.assertEqual(payload.user_id, 7)
        self.assertRegex(payload.password_fingerprint, r"^[0-9a-f]{32}$")
        self.assertEqual(
            payload.password_fingerprint,
            self.security.password_fingerprint("stored-hash-v1"),
        )
        self.assertNotEqual(
            payload.password_fingerprint,
            self.security.password_fingerprint("stored-hash-v2"),
        )

    def test_token_without_fingerprint_is_rejected(self) -> None:
        now = datetime.now(timezone.utc)
        legacy = jwt.encode(
            {"sub": "7", "jti": "legacy", "iat": now, "exp": now + timedelta(minutes=5)},
            _SECRET,
            algorithm="HS256",
        )
        with self.assertRaises(ValueError):
            self.security.decode_access_token(legacy)


class CurrentUserTests(unittest.TestCase):
    def setUp(self) -> None:
        self.security = SecurityService(_settings())
        revoked_tokens.clear()
        self.addCleanup(revoked_tokens.clear)
        scope_patch = patch.object(dependencies, "session_scope", lambda request: nullcontext(object()))
        scope_patch.start()
        self.addCleanup(scope_patch.stop)

    def _current_user(self, token: str, stored_user: SimpleNamespace):
        with patch.object(dependencies, "get_active_user_by_id", return_value=stored_user):
            return dependencies.get_current_user(_request(), session_token=token, security=self.security)

    def test_valid_token_is_accepted(self) -> None:
        user = _user()
        token = self.security.create_access_token(user.id, user.hashed_password)
        self.assertIs(self._current_user(token, user), user)

    def test_password_change_invalidates_existing_tokens(self) -> None:
        token = self.security.create_access_token(7, "stored-hash-v1")
        with self.assertRaises(AuthenticationRequiredError):
            self._current_user(token, _user("stored-hash-v2"))

    def test_revoked_token_is_rejected(self) -> None:
        user = _user()
        token = self.security.create_access_token(user.id, user.hashed_password)
        payload = self.security.decode_access_token(token)
        revoked_tokens.revoke(payload.token_id, payload.expires_at)
        with self.assertRaises(AuthenticationRequiredError):
            self._current_user(token, user)


class LogoutTests(unittest.TestCase):
    def setUp(self) -> None:
        self.security = SecurityService(_settings())
        revoked_tokens.clear()
        self.addCleanup(revoked_tokens.clear)

    def test_logout_revokes_current_token_and_clears_cookies(self) -> None:
        token = self.security.create_access_token(7, "stored-hash-v1")
        response = Response()
        auth_router.delete_session(
            response=response,
            _user=_user(),
            _csrf=None,
            session_token=token,
            security=self.security,
            settings=_settings(),
        )
        payload = self.security.decode_access_token(token)
        self.assertTrue(revoked_tokens.is_revoked(payload.token_id))
        self.assertEqual(len(response.headers.getlist("set-cookie")), 2)


class RevokedTokenStoreTests(unittest.TestCase):
    def test_entries_expire_and_are_purged(self) -> None:
        now = datetime(2026, 11, 20, 12, 0, tzinfo=timezone.utc)
        clock = SimpleNamespace(now=now)
        store = RevokedTokenStore(clock=lambda: clock.now)
        store.revoke("a", now + timedelta(minutes=30))
        store.revoke("already-expired", now - timedelta(seconds=1))
        self.assertTrue(store.is_revoked("a"))
        self.assertFalse(store.is_revoked("already-expired"))
        clock.now = now + timedelta(minutes=31)
        self.assertFalse(store.is_revoked("a"))
        self.assertEqual(len(store), 0)

    def test_capacity_drops_earliest_expiring_entry(self) -> None:
        now = datetime(2026, 11, 20, 12, 0, tzinfo=timezone.utc)
        store = RevokedTokenStore(clock=lambda: now, max_entries=2)
        store.revoke("soon", now + timedelta(minutes=1))
        store.revoke("later", now + timedelta(minutes=20))
        store.revoke("latest", now + timedelta(minutes=30))
        self.assertFalse(store.is_revoked("soon"))
        self.assertTrue(store.is_revoked("later"))
        self.assertTrue(store.is_revoked("latest"))


if __name__ == "__main__":
    unittest.main()
