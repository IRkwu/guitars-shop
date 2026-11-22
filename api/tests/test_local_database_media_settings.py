from __future__ import annotations

import os
import tempfile
import unittest
from pathlib import Path
from types import SimpleNamespace
from unittest.mock import patch

from app.core import config
from app.modules.catalog_admin.errors import CatalogMediaUnavailableError
from app.modules.catalog_admin.media_service import get_media_capabilities
from app.modules.catalog_admin.media_settings import r2_configuration
from scripts import local_database

_DATABASE_URL = "postgresql+psycopg://localhost/catalog_test"
_REQUIRED_SETTINGS = {
    "APP_ENV": "development",
    "JWT_SECRET": "fictional-jwt-secret",
    "JWT_ALGORITHM": "HS256",
    "ACCESS_TOKEN_EXPIRE_MINUTES": "30",
    "CORS_ALLOWED_ORIGINS": "http://localhost:5173",
}
_MEDIA_SETTINGS = {
    "CATALOG_MEDIA_PROVIDER": "r2",
    "R2_ENDPOINT_URL": "https://0123456789abcdef0123456789abcdef.r2.cloudflarestorage.com",
    "R2_BUCKET_NAME": "fictional-private-gallery",
    "R2_ACCESS_KEY_ID": "fictional-access-key",
    "R2_SECRET_ACCESS_KEY": "fictional-secret-key",
    "CATALOG_MEDIA_PUBLIC_BASE_URL": "http://localhost:8000",
}
_MEDIA_ENVIRONMENT_KEYS = tuple(_MEDIA_SETTINGS)


class LocalDatabaseMediaSettingsTests(unittest.TestCase):
    def setUp(self) -> None:
        self._dotenv_patch = patch.object(config, "load_dotenv", return_value=False)
        self._dotenv_patch.start()
        config.get_settings.cache_clear()
        self.addCleanup(config.get_settings.cache_clear)
        self.addCleanup(self._dotenv_patch.stop)
        self._temporary_directory = tempfile.TemporaryDirectory(
            dir=Path(__file__).parent,
        )
        self.addCleanup(self._temporary_directory.cleanup)

    def _write_env(self, values: dict[str, str]) -> Path:
        path = Path(self._temporary_directory.name) / "fictional.env"
        contents = "\n".join(f"{name}={value}" for name, value in values.items())
        path.write_text(f"{contents}\n", encoding="utf-8")
        return path

    @staticmethod
    def _target(env_file: Path) -> SimpleNamespace:
        return SimpleNamespace(
            source_path=env_file,
            url=SimpleNamespace(
                render_as_string=lambda *, hide_password: _DATABASE_URL,
            ),
        )

    def _settings(self, values: dict[str, str]) -> config.Settings:
        env_file = self._write_env(values)
        return local_database._load_runtime_settings(self._target(env_file))

    def test_missing_or_blank_provider_disables_inherited_media_configuration(self) -> None:
        inherited = {
            "CATALOG_MEDIA_PROVIDER": "r2",
            "R2_ENDPOINT_URL": _MEDIA_SETTINGS["R2_ENDPOINT_URL"],
            "R2_BUCKET_NAME": _MEDIA_SETTINGS["R2_BUCKET_NAME"],
            "R2_ACCESS_KEY_ID": _MEDIA_SETTINGS["R2_ACCESS_KEY_ID"],
            "R2_SECRET_ACCESS_KEY": _MEDIA_SETTINGS["R2_SECRET_ACCESS_KEY"],
            "CATALOG_MEDIA_PUBLIC_BASE_URL": _MEDIA_SETTINGS[
                "CATALOG_MEDIA_PUBLIC_BASE_URL"
            ],
        }
        with patch.dict(os.environ, inherited):
            for provider_value in (None, ""):
                with self.subTest(provider_value=provider_value):
                    values = dict(_REQUIRED_SETTINGS)
                    if provider_value is not None:
                        values["CATALOG_MEDIA_PROVIDER"] = provider_value
                    settings = self._settings(values)

                    self.assertEqual(settings.catalog_media_provider, "disabled")
                    self.assertIsNone(settings.r2_endpoint_url)
                    self.assertIsNone(settings.r2_bucket_name)
                    self.assertIsNone(settings.r2_access_key_id)
                    self.assertIsNone(settings.r2_secret_access_key)
                    self.assertIsNone(settings.catalog_media_public_base_url)

    def test_complete_media_configuration_comes_from_the_explicit_file(self) -> None:
        values = dict(_REQUIRED_SETTINGS)
        values.update(_MEDIA_SETTINGS)
        values["CATALOG_MEDIA_PROVIDER"] = " R2 "

        settings = self._settings(values)

        self.assertEqual(settings.catalog_media_provider, "r2")
        self.assertEqual(settings.r2_endpoint_url, _MEDIA_SETTINGS["R2_ENDPOINT_URL"])
        self.assertEqual(settings.r2_bucket_name, _MEDIA_SETTINGS["R2_BUCKET_NAME"])
        self.assertEqual(settings.r2_access_key_id, _MEDIA_SETTINGS["R2_ACCESS_KEY_ID"])
        self.assertEqual(settings.r2_secret_access_key, _MEDIA_SETTINGS["R2_SECRET_ACCESS_KEY"])
        self.assertEqual(
            settings.catalog_media_public_base_url,
            _MEDIA_SETTINGS["CATALOG_MEDIA_PUBLIC_BASE_URL"],
        )
        self.assertNotIn(_MEDIA_SETTINGS["R2_ACCESS_KEY_ID"], repr(settings))
        self.assertNotIn(_MEDIA_SETTINGS["R2_SECRET_ACCESS_KEY"], repr(settings))

    def test_lazy_capabilities_use_explicit_values_without_creating_storage(self) -> None:
        values = dict(_REQUIRED_SETTINGS)
        values.update(_MEDIA_SETTINGS)
        settings = self._settings(values)
        inherited = {
            name: "inherited-value"
            for name in _MEDIA_ENVIRONMENT_KEYS
        }

        with patch.dict(os.environ, inherited):
            previous_environment = {
                name: os.environ[name] for name in _MEDIA_ENVIRONMENT_KEYS
            }
            with local_database._runtime_environment(settings):
                loaded_settings = config.get_settings()
                self.assertEqual(loaded_settings, settings)
                self.assertEqual(os.environ["PYTHON_DOTENV_DISABLED"], "1")
                with (
                    patch(
                        "app.modules.catalog_admin.media_settings._optional_dependencies_available",
                        return_value=True,
                    ),
                    patch(
                        "app.modules.catalog_admin.media_service.create_catalog_media_storage"
                    ) as storage_factory,
                ):
                    capabilities = get_media_capabilities()

                self.assertTrue(capabilities.available)
                self.assertEqual(capabilities.provider, "r2")
                self.assertEqual(capabilities.reason, "available")
                storage_factory.assert_not_called()

            self.assertEqual(
                {name: os.environ[name] for name in _MEDIA_ENVIRONMENT_KEYS},
                previous_environment,
            )
            self.assertEqual(config.get_settings.cache_info().currsize, 0)

    def test_absent_optional_settings_clear_inherited_values_then_restore_them(self) -> None:
        settings = self._settings(_REQUIRED_SETTINGS)
        inherited = {
            "CATALOG_MEDIA_PROVIDER": "r2",
            "R2_ENDPOINT_URL": _MEDIA_SETTINGS["R2_ENDPOINT_URL"],
            "R2_BUCKET_NAME": _MEDIA_SETTINGS["R2_BUCKET_NAME"],
            "R2_ACCESS_KEY_ID": _MEDIA_SETTINGS["R2_ACCESS_KEY_ID"],
            "R2_SECRET_ACCESS_KEY": _MEDIA_SETTINGS["R2_SECRET_ACCESS_KEY"],
            "CATALOG_MEDIA_PUBLIC_BASE_URL": _MEDIA_SETTINGS[
                "CATALOG_MEDIA_PUBLIC_BASE_URL"
            ],
        }

        with patch.dict(os.environ, inherited):
            with local_database._runtime_environment(settings):
                loaded_settings = config.get_settings()
                self.assertEqual(loaded_settings.catalog_media_provider, "disabled")
                self.assertIsNone(loaded_settings.r2_endpoint_url)
                self.assertIsNone(loaded_settings.r2_bucket_name)
                self.assertIsNone(loaded_settings.r2_access_key_id)
                self.assertIsNone(loaded_settings.r2_secret_access_key)
                self.assertIsNone(loaded_settings.catalog_media_public_base_url)

            for name, value in inherited.items():
                self.assertEqual(os.environ[name], value)
            self.assertEqual(config.get_settings.cache_info().currsize, 0)

    def test_populated_settings_cache_and_environment_are_restored_after_serving(self) -> None:
        inherited = {
            "APP_ENV": "development",
            "DATABASE_URL": "postgresql+psycopg://localhost/previous_test",
            "JWT_SECRET": "previous-fictional-secret",
            "JWT_ALGORITHM": "HS256",
            "ACCESS_TOKEN_EXPIRE_MINUTES": "45",
            "CORS_ALLOWED_ORIGINS": "http://localhost:5173",
            "CATALOG_MEDIA_PROVIDER": "r2",
            "R2_ENDPOINT_URL": _MEDIA_SETTINGS["R2_ENDPOINT_URL"],
            "R2_BUCKET_NAME": "previous-fictional-bucket",
            "R2_ACCESS_KEY_ID": "previous-fictional-access-key",
            "R2_SECRET_ACCESS_KEY": "previous-fictional-secret-key",
            "CATALOG_MEDIA_PUBLIC_BASE_URL": "http://localhost:8000",
        }
        values = dict(_REQUIRED_SETTINGS)
        values.update(_MEDIA_SETTINGS)
        settings = self._settings(values)

        with patch.dict(os.environ, inherited):
            cached_settings = config.get_settings()
            with local_database._runtime_environment(settings):
                self.assertEqual(config.get_settings(), settings)

            self.assertEqual(config.get_settings(), cached_settings)
            self.assertEqual(config.get_settings.cache_info().currsize, 1)
            for name, value in inherited.items():
                self.assertEqual(os.environ[name], value)

    def test_legacy_dotenv_loader_cannot_fill_an_absent_bucket(self) -> None:
        values = dict(_REQUIRED_SETTINGS)
        values.update(
            {
                name: value
                for name, value in _MEDIA_SETTINGS.items()
                if name != "R2_BUCKET_NAME"
            }
        )
        settings = self._settings(values)
        loader_calls: list[bool] = []

        def legacy_load_dotenv(*_: object, **__: object) -> bool:
            loader_calls.append(True)
            if not os.environ.get("R2_BUCKET_NAME"):
                os.environ["R2_BUCKET_NAME"] = "implicit-fictional-bucket"
            return True

        with patch.dict(os.environ, {}, clear=False):
            os.environ.pop("R2_BUCKET_NAME", None)
            with patch.object(config, "load_dotenv", new=legacy_load_dotenv):
                with local_database._runtime_environment(settings):
                    loaded_settings = config.get_settings()
                    self.assertIsNone(loaded_settings.r2_bucket_name)
                    with self.assertRaises(CatalogMediaUnavailableError):
                        r2_configuration(loaded_settings)

                self.assertEqual(loader_calls, [])
                self.assertIs(config.load_dotenv, legacy_load_dotenv)

    def test_exception_restores_legacy_loader_environment_and_cached_settings(self) -> None:
        inherited = {
            "APP_ENV": "development",
            "DATABASE_URL": "",
            "URL_DATABASE": "",
            "JWT_SECRET": "",
            "SECRET_KEY_TOKEN": "",
            "JWT_ALGORITHM": "HS256",
            "ALGORITHM": "",
            "ACCESS_TOKEN_EXPIRE_MINUTES": "30",
            "CORS_ALLOWED_ORIGINS": "http://localhost:5173",
            "CATALOG_MEDIA_PROVIDER": "disabled",
            "R2_ENDPOINT_URL": "",
            "R2_BUCKET_NAME": "",
            "R2_ACCESS_KEY_ID": "",
            "R2_SECRET_ACCESS_KEY": "",
            "CATALOG_MEDIA_PUBLIC_BASE_URL": "",
            "PYTHON_DOTENV_DISABLED": "1",
        }
        settings = self._settings(_REQUIRED_SETTINGS)
        loader_calls: list[bool] = []

        def legacy_load_dotenv(*_: object, **__: object) -> bool:
            loader_calls.append(True)
            os.environ["R2_BUCKET_NAME"] = "implicit-fictional-bucket"
            return True

        with patch.dict(os.environ, inherited):
            with patch.object(config, "load_dotenv", new=legacy_load_dotenv):
                config.get_settings.cache_clear()
                cached_settings = config.get_settings()
                self.assertEqual(cached_settings.r2_bucket_name, "implicit-fictional-bucket")
                loader_calls.clear()
                previous_environment = {
                    name: os.environ.get(name)
                    for name in local_database.SETTINGS_CACHE_RESTORE_KEYS
                }

                with self.assertRaisesRegex(RuntimeError, "application import failed"):
                    with local_database._runtime_environment(settings):
                        self.assertIs(config.load_dotenv, local_database._disabled_load_dotenv)
                        config.get_settings()
                        raise RuntimeError("application import failed")

                self.assertIs(config.load_dotenv, legacy_load_dotenv)
                self.assertEqual(loader_calls, [])
                self.assertEqual(
                    {
                        name: os.environ.get(name)
                        for name in local_database.SETTINGS_CACHE_RESTORE_KEYS
                    },
                    previous_environment,
                )
                self.assertEqual(config.get_settings(), cached_settings)
                self.assertEqual(config.get_settings.cache_info().currsize, 1)


if __name__ == "__main__":
    unittest.main()
