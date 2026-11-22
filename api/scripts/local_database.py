from __future__ import annotations

import argparse
import importlib
import json
import os
import re
import sys
from collections.abc import Iterator
from contextlib import contextmanager
from pathlib import Path
from typing import Any

from sqlalchemy.exc import SQLAlchemyError

from scripts.local_database_target import (
    LocalDatabaseError,
    load_target,
)

SQLSTATE_PATTERN = re.compile(r"^[0-9A-Z]{5}$")
RUNTIME_SETTING_KEYS = (
    "APP_ENV",
    "JWT_SECRET",
    "JWT_ALGORITHM",
    "ACCESS_TOKEN_EXPIRE_MINUTES",
    "CORS_ALLOWED_ORIGINS",
)
MEDIA_SETTING_KEYS = (
    "CATALOG_MEDIA_PROVIDER",
    "R2_ENDPOINT_URL",
    "R2_BUCKET_NAME",
    "R2_ACCESS_KEY_ID",
    "R2_SECRET_ACCESS_KEY",
    "CATALOG_MEDIA_PUBLIC_BASE_URL",
)
OPTIONAL_MEDIA_SETTING_KEYS = (
    "R2_ENDPOINT_URL",
    "R2_BUCKET_NAME",
    "R2_ACCESS_KEY_ID",
    "R2_SECRET_ACCESS_KEY",
    "CATALOG_MEDIA_PUBLIC_BASE_URL",
)
RUNTIME_ENVIRONMENT_KEYS = (
    *RUNTIME_SETTING_KEYS,
    "DATABASE_URL",
    *MEDIA_SETTING_KEYS,
    "PYTHON_DOTENV_DISABLED",
)
SETTINGS_CACHE_RESTORE_KEYS = (
    *RUNTIME_ENVIRONMENT_KEYS,
    "URL_DATABASE",
    "ALGORITHM",
    "SECRET_KEY_TOKEN",
)
_MISSING = object()


def _parser() -> argparse.ArgumentParser:
    parser = argparse.ArgumentParser(
        allow_abbrev=False,
        description="Start the API against a validated local PostgreSQL target.",
    )
    commands = parser.add_subparsers(dest="command", required=True)
    serve_parser = commands.add_parser(
        "serve",
        allow_abbrev=False,
        help="Start the API against a validated local target.",
    )
    serve_parser.add_argument(
        "--env-file",
        required=True,
        type=Path,
        help="Explicit development environment file to parse in memory.",
    )
    return parser


def _sqlstate(error: BaseException) -> str | None:
    candidates: list[Any] = [error, getattr(error, "orig", None)]
    for candidate in candidates:
        for name in ("pgcode", "sqlstate"):
            value = getattr(candidate, name, None)
            if isinstance(value, str) and SQLSTATE_PATTERN.fullmatch(value.upper()):
                return value.upper()
    return None


def _emit_error(stage: str, error: BaseException) -> int:
    payload: dict[str, str] = {"status": "error", "stage": stage}
    if isinstance(error, LocalDatabaseError) and str(error):
        payload["reason"] = str(error)
    state = _sqlstate(error)
    if state is not None:
        payload["sqlstate"] = state
    print(json.dumps(payload, sort_keys=True, separators=(",", ":")), file=sys.stderr)
    return 2


def _read_runtime_values(source_path: Path) -> dict[str, str]:

    from dotenv import dotenv_values

    try:
        values = dotenv_values(
            source_path,
            encoding="utf-8-sig",
            interpolate=False,
        )
    except (OSError, UnicodeError, TypeError) as error:
        raise LocalDatabaseError(
            "The explicit environment file could not be parsed safely."
        ) from error

    missing = [
        name
        for name in RUNTIME_SETTING_KEYS
        if not isinstance(values.get(name), str) or not values[name].strip()
    ]
    if missing:
        raise LocalDatabaseError(f"MISSING_REQUIRED_SETTING_KEYS:{','.join(missing)}")

    runtime_values = {name: values[name].strip() for name in RUNTIME_SETTING_KEYS}
    for name in MEDIA_SETTING_KEYS:
        raw_value = values.get(name)
        value = raw_value.strip() if isinstance(raw_value, str) else ""
        if name == "CATALOG_MEDIA_PROVIDER":
            runtime_values[name] = value.lower() if value else "disabled"
        else:
            runtime_values[name] = value
    return runtime_values


def _load_runtime_settings(target: Any) -> Any:

    values = _read_runtime_values(target.source_path)
    try:
        from app.core.config import Settings, _parse_origins

        cors_allowed_origins = _parse_origins(values["CORS_ALLOWED_ORIGINS"])
        expire_minutes = int(values["ACCESS_TOKEN_EXPIRE_MINUTES"])
        settings = Settings(
            app_env=values["APP_ENV"],
            database_url=target.url.render_as_string(hide_password=False),
            jwt_secret=values["JWT_SECRET"],
            jwt_algorithm=values["JWT_ALGORITHM"],
            access_token_expire_minutes=expire_minutes,
            cors_allowed_origins=cors_allowed_origins,
            catalog_media_provider=values["CATALOG_MEDIA_PROVIDER"],
            r2_endpoint_url=values["R2_ENDPOINT_URL"] or None,
            r2_bucket_name=values["R2_BUCKET_NAME"] or None,
            r2_access_key_id=values["R2_ACCESS_KEY_ID"] or None,
            r2_secret_access_key=values["R2_SECRET_ACCESS_KEY"] or None,
            catalog_media_public_base_url=values["CATALOG_MEDIA_PUBLIC_BASE_URL"] or None,
        )
        settings.validate_runtime()
    except ValueError as error:
        raise LocalDatabaseError("The explicit runtime settings failed validation.") from error
    except (ImportError, TypeError) as error:
        raise LocalDatabaseError("The application runtime settings are unavailable.") from error
    return settings


def _settings_environment_values(settings: Any) -> dict[str, str | None]:
    return {
        "APP_ENV": settings.app_env,
        "DATABASE_URL": settings.database_url,
        "JWT_SECRET": settings.jwt_secret,
        "JWT_ALGORITHM": settings.jwt_algorithm,
        "ACCESS_TOKEN_EXPIRE_MINUTES": str(settings.access_token_expire_minutes),
        "CORS_ALLOWED_ORIGINS": ",".join(settings.cors_allowed_origins),
        "CATALOG_MEDIA_PROVIDER": settings.catalog_media_provider or "disabled",
        "R2_ENDPOINT_URL": settings.r2_endpoint_url,
        "R2_BUCKET_NAME": settings.r2_bucket_name,
        "R2_ACCESS_KEY_ID": settings.r2_access_key_id,
        "R2_SECRET_ACCESS_KEY": settings.r2_secret_access_key,
        "CATALOG_MEDIA_PUBLIC_BASE_URL": settings.catalog_media_public_base_url,
        "PYTHON_DOTENV_DISABLED": "1",
    }


def _clear_settings_cache(config_module: Any) -> None:
    cache_clear = getattr(config_module.get_settings, "cache_clear", None)
    if not callable(cache_clear):
        raise LocalDatabaseError("The application settings cache is unavailable.")
    cache_clear()


def _cached_settings(config_module: Any) -> Any:
    get_settings = getattr(config_module, "get_settings", None)
    cache_info = getattr(get_settings, "cache_info", None)
    if not callable(get_settings) or not callable(cache_info):
        return _MISSING
    if not getattr(cache_info(), "currsize", 0):
        return _MISSING
    return get_settings()


def _restore_environment(previous_values: dict[str, object]) -> None:
    for name, value in previous_values.items():
        if value is _MISSING:
            os.environ.pop(name, None)
        else:
            os.environ[name] = value


def _disabled_load_dotenv(*_: Any, **__: Any) -> bool:
    return False


def _restore_cached_settings(config_module: Any, cached_settings: Any) -> None:
    _clear_settings_cache(config_module)
    if cached_settings is _MISSING:
        return

    previous_values = {name: os.environ.get(name, _MISSING) for name in SETTINGS_CACHE_RESTORE_KEYS}
    original_load_dotenv = getattr(config_module, "load_dotenv", _MISSING)
    try:
        values = _settings_environment_values(cached_settings)
        for name in RUNTIME_ENVIRONMENT_KEYS:
            value = values[name]
            if value is None:
                os.environ.pop(name, None)
            else:
                os.environ[name] = value
        for name in ("URL_DATABASE", "ALGORITHM", "SECRET_KEY_TOKEN"):
            os.environ.pop(name, None)
        config_module.load_dotenv = _disabled_load_dotenv
        config_module.get_settings()
    finally:
        if original_load_dotenv is _MISSING:
            delattr(config_module, "load_dotenv")
        else:
            config_module.load_dotenv = original_load_dotenv
        _restore_environment(previous_values)


@contextmanager
def _runtime_environment(settings: Any) -> Iterator[Any]:

    runtime_values = _settings_environment_values(settings)
    missing = [
        name
        for name in RUNTIME_SETTING_KEYS
        if runtime_values[name] is None or not runtime_values[name].strip()
    ]
    if missing or not runtime_values["DATABASE_URL"]:
        missing.append("DATABASE_URL")
    if missing:
        raise LocalDatabaseError(f"MISSING_REQUIRED_SETTING_KEYS:{','.join(missing)}")

    previous_values = {name: os.environ.get(name, _MISSING) for name in RUNTIME_ENVIRONMENT_KEYS}
    config_module: Any = None
    original_load_dotenv: Any = _MISSING
    cached_settings: Any = _MISSING
    try:
        config_module = importlib.import_module("app.core.config")
        original_load_dotenv = getattr(config_module, "load_dotenv", _MISSING)
        config_module.load_dotenv = _disabled_load_dotenv
        cached_settings = _cached_settings(config_module)
        for name, value in runtime_values.items():
            if value is None:
                if name in OPTIONAL_MEDIA_SETTING_KEYS:
                    os.environ.pop(name, None)
                    continue
                raise LocalDatabaseError(f"MISSING_REQUIRED_SETTING_KEYS:{name}")
            os.environ[name] = value

        _clear_settings_cache(config_module)
        yield config_module
    finally:
        try:
            if config_module is not None:
                _clear_settings_cache(config_module)
        finally:
            if config_module is not None:
                try:
                    _restore_environment(previous_values)
                finally:
                    try:
                        if original_load_dotenv is _MISSING:
                            delattr(config_module, "load_dotenv")
                        else:
                            config_module.load_dotenv = original_load_dotenv
                    finally:
                        _restore_cached_settings(config_module, cached_settings)
            else:
                _restore_environment(previous_values)


def _serve(env_file: Path) -> int:
    try:
        target = load_target(env_file)
        resolved_settings = _load_runtime_settings(target)

        with _runtime_environment(resolved_settings):
            application_module = importlib.import_module("app.main")
            application = application_module.create_app(settings=resolved_settings)
            import uvicorn

            uvicorn.run(
                application,
                host="127.0.0.1",
                port=8000,
                reload=False,
                workers=1,
                access_log=False,
            )
        return 0
    except (LocalDatabaseError, SQLAlchemyError, OSError, ValueError) as error:
        return _emit_error("serve", error)
    except Exception as error:
        return _emit_error("serve", error)


def main(argv: list[str] | None = None) -> int:
    args = _parser().parse_args(argv)
    return _serve(args.env_file)


if __name__ == "__main__":
    raise SystemExit(main())
