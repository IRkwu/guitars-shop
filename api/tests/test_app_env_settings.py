from __future__ import annotations

import os
import re
import unittest
from unittest.mock import patch

from starlette.responses import Response

from app.core import config
from app.core.config import Settings
from app.modules.auth.service import delete_session_cookies, set_session_cookies

_SECURE_ATTRIBUTE = re.compile(r";\s*secure(;|$)", re.IGNORECASE)


def _settings(app_env: str) -> Settings:
    return Settings(
        app_env=app_env,
        database_url=None,
        jwt_secret="fictional-jwt-secret",
        jwt_algorithm="HS256",
        access_token_expire_minutes=30,
        cors_allowed_origins=("http://localhost:5173",),
    )


class AppEnvSettingsTests(unittest.TestCase):
    def setUp(self) -> None:
        dotenv_patch = patch.object(config, "load_dotenv", return_value=False)
        dotenv_patch.start()
        self.addCleanup(dotenv_patch.stop)
        config.get_settings.cache_clear()
        self.addCleanup(config.get_settings.cache_clear)

    def _load(self, app_env: str | None) -> Settings:
        environment = {
            "JWT_SECRET": "fictional-jwt-secret",
            "CORS_ALLOWED_ORIGINS": "http://localhost:5173",
        }
        if app_env is not None:
            environment["APP_ENV"] = app_env
        with patch.dict(os.environ, environment, clear=True):
            config.get_settings.cache_clear()
            return config.get_settings()

    def test_missing_app_env_stops_startup(self) -> None:
        with self.assertRaisesRegex(ValueError, "APP_ENV"):
            self._load(None)
        with self.assertRaisesRegex(ValueError, "APP_ENV"):
            self._load("   ")

    def test_unknown_app_env_stops_startup(self) -> None:
        with self.assertRaisesRegex(ValueError, "APP_ENV"):
            self._load("staging")

    def test_known_values_are_normalized(self) -> None:
        self.assertEqual(self._load(" Production ").app_env, "production")
        self.assertEqual(self._load("development").app_env, "development")
        self.assertEqual(self._load("TEST").app_env, "test")

    def test_secure_cookies_only_outside_development_and_test(self) -> None:
        self.assertFalse(_settings("development").secure_cookies)
        self.assertFalse(_settings("test").secure_cookies)
        self.assertTrue(_settings("production").secure_cookies)


class SessionCookieSecureFlagTests(unittest.TestCase):
    def _cookie_headers(self, app_env: str, *, deleting: bool = False) -> list[str]:
        response = Response()
        if deleting:
            delete_session_cookies(response, _settings(app_env))
        else:
            set_session_cookies(
                response=response,
                access_token="fictional-access-token",
                csrf_token="fictional-csrf-token",
                settings=_settings(app_env),
            )
        headers = response.headers.getlist("set-cookie")
        self.assertEqual(len(headers), 2)
        return headers

    def test_production_cookies_are_secure(self) -> None:
        for deleting in (False, True):
            for header in self._cookie_headers("production", deleting=deleting):
                self.assertRegex(header, _SECURE_ATTRIBUTE)

    def test_development_and_test_cookies_are_not_secure(self) -> None:
        for app_env in ("development", "test"):
            for header in self._cookie_headers(app_env):
                self.assertNotRegex(header, _SECURE_ATTRIBUTE)


if __name__ == "__main__":
    unittest.main()
