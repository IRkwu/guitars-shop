from __future__ import annotations

import os
import re
from collections.abc import Iterable
from dataclasses import dataclass, field
from functools import lru_cache
from ipaddress import IPv6Address
from urllib.parse import urlsplit

from dotenv import load_dotenv

ALLOWED_APP_ENVS = ("development", "test", "production")
_INSECURE_COOKIE_APP_ENVS = frozenset({"development", "test"})


def _parse_app_env(raw_value: str | None) -> str:
    app_env = raw_value.strip().lower() if raw_value is not None else ""
    if app_env not in ALLOWED_APP_ENVS:
        raise ValueError(
            "APP_ENV is required and must be one of: " + ", ".join(ALLOWED_APP_ENVS)
        )
    return app_env


def _parse_origins(raw_value: str) -> tuple[str, ...]:
    if not raw_value.strip():
        return ()
    return _normalize_origins(raw_value.split(","), allow_credentials=False)


def _canonicalize_origin(raw_origin: str) -> str | None:
    origin = raw_origin.strip()
    if not origin:
        return None
    if origin == "*":
        return origin
    if any(character.isspace() for character in origin):
        raise ValueError("whitespace is not allowed")

    try:
        parsed_origin = urlsplit(origin)
    except ValueError as error:
        if "://[" in origin:
            raise ValueError("IPv6 host is malformed") from error
        raise ValueError("origin URL is malformed") from error

    scheme = parsed_origin.scheme.lower()
    if scheme not in {"http", "https"}:
        raise ValueError("scheme must be HTTP or HTTPS")
    if not parsed_origin.netloc:
        raise ValueError("an absolute host is required")
    if "@" in parsed_origin.netloc:
        raise ValueError("user info is not allowed")
    if parsed_origin.path not in {"", "/"}:
        raise ValueError("paths are not allowed")
    if parsed_origin.query or parsed_origin.fragment or "?" in origin or "#" in origin:
        raise ValueError("query and fragment are not allowed")
    if "*" in parsed_origin.netloc:
        raise ValueError("wildcards are not allowed")

    _validate_explicit_port(parsed_origin.netloc)
    try:
        hostname = parsed_origin.hostname
        port = parsed_origin.port
    except ValueError as error:
        raise ValueError("origin host or port is malformed") from error
    if not hostname:
        raise ValueError("a host is required")

    if ":" in hostname:
        try:
            canonical_hostname = IPv6Address(hostname).compressed.lower()
        except ValueError as error:
            raise ValueError("IPv6 host is malformed") from error
        canonical_host = f"[{canonical_hostname}]"
    else:
        if not hostname.isascii():
            raise ValueError("hostname must contain only ASCII characters")
        _validate_ascii_hostname(hostname)
        canonical_hostname = hostname.lower()
        canonical_host = canonical_hostname

    default_port = 80 if scheme == "http" else 443
    canonical_port = ""
    if port is not None and port != default_port:
        canonical_port = f":{port}"
    return f"{scheme}://{canonical_host}{canonical_port}"


def _validate_explicit_port(netloc: str) -> None:
    if netloc.startswith("["):
        closing_bracket = netloc.find("]")
        if closing_bracket == -1:
            raise ValueError("IPv6 host is malformed")
        suffix = netloc[closing_bracket + 1 :]
        if suffix and (not suffix.startswith(":") or suffix == ":"):
            raise ValueError("port is malformed")
        return

    if netloc.count(":") > 1:
        raise ValueError("IPv6 hosts must be bracketed")
    if netloc.endswith(":"):
        raise ValueError("port is malformed")


_ASCII_HOSTNAME_PATTERN = re.compile(
    r"^[A-Za-z0-9](?:[A-Za-z0-9-]{0,61}[A-Za-z0-9])?"
    r"(?:\.[A-Za-z0-9](?:[A-Za-z0-9-]{0,61}[A-Za-z0-9])?)*$"
)


def _validate_ascii_hostname(hostname: str) -> None:
    if len(hostname) > 253 or _ASCII_HOSTNAME_PATTERN.fullmatch(hostname) is None:
        raise ValueError("hostname labels are malformed")


def _normalize_origins(
    raw_origins: Iterable[str],
    *,
    allow_credentials: bool,
) -> tuple[str, ...]:
    origins: list[str] = []
    seen: set[str] = set()
    for index, raw_origin in enumerate(raw_origins):
        if not isinstance(raw_origin, str):
            raise ValueError(f"CORS origin at index {index} must be a string")
        try:
            origin = _canonicalize_origin(raw_origin)
        except ValueError as error:
            raise ValueError(f"Invalid CORS origin at index {index}: {error}") from error
        if origin is None:
            raise ValueError(f"CORS origin at index {index} is blank")
        if origin == "*" and allow_credentials:
            raise ValueError(
                "CORS allowlist cannot contain a wildcard when credentials are enabled"
            )
        if origin not in seen:
            seen.add(origin)
            origins.append(origin)
    if not origins:
        raise ValueError("CORS_ALLOWED_ORIGINS must contain at least one origin")
    return tuple(origins)


def _get_env_value(
    name: str,
    legacy_name: str | None = None,
    default: str | None = None,
) -> str | None:
    values = [os.getenv(name)]
    if legacy_name is not None:
        values.append(os.getenv(legacy_name))
    values.append(default)

    for value in values:
        if value is not None and value.strip():
            return value.strip()
    return default


def _none_if_blank(value: str | None) -> str | None:
    if value is None or not value.strip():
        return None
    return value


@dataclass(frozen=True, slots=True)
class Settings:
    app_env: str
    database_url: str | None
    jwt_secret: str | None
    jwt_algorithm: str
    access_token_expire_minutes: int
    cors_allowed_origins: tuple[str, ...]
    catalog_media_provider: str = "disabled"
    r2_endpoint_url: str | None = None
    r2_access_key_id: str | None = field(default=None, repr=False)
    r2_secret_access_key: str | None = field(default=None, repr=False)
    r2_bucket_name: str | None = None
    catalog_media_public_base_url: str | None = None

    @property
    def is_production(self) -> bool:
        return self.app_env == "production"

    @property
    def secure_cookies(self) -> bool:
        return self.app_env not in _INSECURE_COOKIE_APP_ENVS

    def validate_auth(self) -> None:
        if self.jwt_algorithm != "HS256":
            raise ValueError("JWT_ALGORITHM must be HS256")
        if not self.jwt_secret:
            raise ValueError("JWT_SECRET is required when authentication is used")
        if self.access_token_expire_minutes <= 0:
            raise ValueError("ACCESS_TOKEN_EXPIRE_MINUTES must be positive")

    def validate_runtime(self) -> None:
        self.validate_cors()
        if self.database_url or self.is_production or self.jwt_secret:
            self.validate_auth()

    def validate_cors(self, *, allow_credentials: bool = True) -> None:
        self.normalized_cors_origins(allow_credentials=allow_credentials)

    def normalized_cors_origins(
        self,
        *,
        allow_credentials: bool = True,
    ) -> tuple[str, ...]:
        return _normalize_origins(
            self.cors_allowed_origins,
            allow_credentials=allow_credentials,
        )


@lru_cache(maxsize=1)
def get_settings() -> Settings:
    load_dotenv()

    app_env_value = _get_env_value("APP_ENV")
    database_value = _get_env_value("DATABASE_URL", "URL_DATABASE")
    algorithm_value = _get_env_value("JWT_ALGORITHM", "ALGORITHM", "HS256")
    expire_minutes_value = _get_env_value("ACCESS_TOKEN_EXPIRE_MINUTES")
    origins_value = os.getenv("CORS_ALLOWED_ORIGINS")

    return Settings(
        app_env=_parse_app_env(app_env_value),
        database_url=_none_if_blank(database_value),
        jwt_secret=_none_if_blank(_get_env_value("JWT_SECRET", "SECRET_KEY_TOKEN")),
        jwt_algorithm=(algorithm_value.strip() if algorithm_value is not None else "HS256"),
        access_token_expire_minutes=int(
            expire_minutes_value if expire_minutes_value is not None else "30"
        ),
        cors_allowed_origins=_parse_origins(
            origins_value if origins_value is not None else "http://localhost:5173"
        ),
        catalog_media_provider=(
            _get_env_value("CATALOG_MEDIA_PROVIDER", default="disabled") or "disabled"
        ).lower(),
        r2_endpoint_url=_none_if_blank(_get_env_value("R2_ENDPOINT_URL")),
        r2_access_key_id=_none_if_blank(_get_env_value("R2_ACCESS_KEY_ID")),
        r2_secret_access_key=_none_if_blank(_get_env_value("R2_SECRET_ACCESS_KEY")),
        r2_bucket_name=_none_if_blank(_get_env_value("R2_BUCKET_NAME")),
        catalog_media_public_base_url=_none_if_blank(
            _get_env_value("CATALOG_MEDIA_PUBLIC_BASE_URL")
        ),
    )
