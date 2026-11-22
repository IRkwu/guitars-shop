from __future__ import annotations

import importlib.util
import ipaddress
import re
from dataclasses import dataclass, field
from urllib.parse import unquote, urlsplit

from app.modules.catalog_admin.errors import CatalogMediaUnavailableError

MAX_IMAGE_BYTES = 5_242_880
MAX_IMAGE_PIXELS = 16_000_000
ALLOWED_MIME_TYPES = ("image/jpeg", "image/png", "image/webp")

_R2_HOST_PATTERN = re.compile(r"^[a-f0-9]{32}(?:\.(?:eu|us|fedramp))?\.r2\.cloudflarestorage\.com$")
_DNS_HOST_PATTERN = re.compile(
    r"^[a-zA-Z0-9](?:[a-zA-Z0-9-]{0,61}[a-zA-Z0-9])?"
    r"(?:\.[a-zA-Z0-9](?:[a-zA-Z0-9-]{0,61}[a-zA-Z0-9])?)*$"
)


@dataclass(frozen=True, slots=True)
class R2MediaConfiguration:
    endpoint_url: str
    access_key_id: str = field(repr=False)
    secret_access_key: str = field(repr=False)
    bucket_name: str
    public_base_url: str


def media_capabilities(settings: object) -> dict[str, object]:

    raw_provider = getattr(settings, "catalog_media_provider", "disabled")
    if type(raw_provider) is not str:
        return _capabilities(None, False, "configuration_missing")

    provider = raw_provider.strip().lower()
    if provider == "disabled":
        return _capabilities("disabled", False, "disabled")
    if provider != "r2":
        return _capabilities(None, False, "configuration_missing")

    try:
        r2_configuration(settings)
    except CatalogMediaUnavailableError:
        return _capabilities("r2", False, "configuration_missing")

    if not _optional_dependencies_available():
        return _capabilities("r2", False, "dependencies_missing")
    return _capabilities("r2", True, "available")


def r2_configuration(settings: object) -> R2MediaConfiguration:

    provider = getattr(settings, "catalog_media_provider", None)
    if type(provider) is not str or provider.strip().lower() != "r2":
        raise CatalogMediaUnavailableError({"reason": "configuration_missing"})

    endpoint_url = _required_setting(settings, "r2_endpoint_url")
    access_key_id = _required_setting(settings, "r2_access_key_id")
    secret_access_key = _required_setting(settings, "r2_secret_access_key")
    bucket_name = _required_setting(settings, "r2_bucket_name")
    public_base_url = _required_setting(settings, "catalog_media_public_base_url")

    validated_endpoint = validate_r2_endpoint_url(endpoint_url)
    validated_public_base = validate_public_base_url(
        public_base_url,
        app_env=getattr(settings, "app_env", None),
    )
    return R2MediaConfiguration(
        endpoint_url=validated_endpoint,
        access_key_id=access_key_id,
        secret_access_key=secret_access_key,
        bucket_name=bucket_name,
        public_base_url=validated_public_base,
    )


def validate_r2_endpoint_url(value: object) -> str:

    if type(value) is not str or not value.strip():
        raise CatalogMediaUnavailableError({"reason": "configuration_missing"})

    candidate = value.strip()
    if any(character.isspace() for character in candidate) or "?" in candidate or "#" in candidate:
        raise CatalogMediaUnavailableError({"reason": "configuration_invalid"})
    try:
        parsed = urlsplit(candidate)
        hostname = parsed.hostname
        port = parsed.port
    except ValueError:
        raise CatalogMediaUnavailableError({"reason": "configuration_invalid"}) from None

    if (
        parsed.scheme.lower() != "https"
        or not parsed.netloc
        or parsed.username is not None
        or parsed.password is not None
        or "@" in parsed.netloc
        or parsed.path not in {"", "/"}
        or parsed.query
        or parsed.fragment
        or (port is not None and port != 443)
        or hostname is None
        or _R2_HOST_PATTERN.fullmatch(hostname.lower()) is None
    ):
        raise CatalogMediaUnavailableError({"reason": "configuration_invalid"})
    return f"https://{hostname.lower()}"


def validate_public_base_url(value: object, *, app_env: object) -> str:

    if type(value) is not str or not value.strip():
        raise CatalogMediaUnavailableError({"reason": "configuration_missing"})

    candidate = value.strip()
    if any(character.isspace() for character in candidate) or "?" in candidate or "#" in candidate:
        raise CatalogMediaUnavailableError({"reason": "configuration_invalid"})
    try:
        parsed = urlsplit(candidate)
        hostname = parsed.hostname
        _ = parsed.port
    except ValueError:
        raise CatalogMediaUnavailableError({"reason": "configuration_invalid"}) from None

    if (
        parsed.scheme.lower() not in {"http", "https"}
        or not parsed.netloc
        or parsed.username is not None
        or parsed.password is not None
        or "@" in parsed.netloc
        or not hostname
        or parsed.query
        or parsed.fragment
        or ("?" in candidate or "#" in candidate)
        or "\\" in parsed.path
        or re.search(r"%(?:2f|5c)", parsed.path, re.IGNORECASE) is not None
    ):
        raise CatalogMediaUnavailableError({"reason": "configuration_invalid"})

    hostname = hostname.lower()
    if (
        hostname == "r2.cloudflarestorage.com"
        or hostname.endswith(".r2.cloudflarestorage.com")
        or hostname == "r2.dev"
        or hostname.endswith(".r2.dev")
    ):
        raise CatalogMediaUnavailableError({"reason": "configuration_invalid"})
    if not _valid_api_hostname(hostname):
        raise CatalogMediaUnavailableError({"reason": "configuration_invalid"})

    decoded_path = unquote(parsed.path)
    if any(segment in {".", ".."} for segment in decoded_path.split("/")):
        raise CatalogMediaUnavailableError({"reason": "configuration_invalid"})

    if parsed.scheme.lower() == "http":
        try:
            is_loopback = hostname == "localhost" or ipaddress.ip_address(hostname).is_loopback
        except ValueError:
            is_loopback = False
        if not is_loopback or app_env != "development":
            raise CatalogMediaUnavailableError({"reason": "configuration_invalid"})

    return candidate.rstrip("/")


def _required_setting(settings: object, name: str) -> str:
    value = getattr(settings, name, None)
    if type(value) is not str or not value.strip():
        raise CatalogMediaUnavailableError({"reason": "configuration_missing"})
    return value.strip()


def _optional_dependencies_available() -> bool:
    for module_name in ("boto3", "botocore", "PIL"):
        try:
            if importlib.util.find_spec(module_name) is None:
                return False
        except Exception:
            return False
    try:
        from PIL import features

        return features.check("webp") is True
    except Exception:
        return False


def _valid_api_hostname(hostname: str) -> bool:
    if ":" in hostname:
        try:
            ipaddress.IPv6Address(hostname)
        except ValueError:
            return False
        return True
    if not hostname.isascii():
        return False
    try:
        ipaddress.IPv4Address(hostname)
    except ValueError:
        return _DNS_HOST_PATTERN.fullmatch(hostname) is not None and len(hostname) <= 253
    return True


def _capabilities(provider: str | None, available: bool, reason: str) -> dict[str, object]:
    return {
        "available": available,
        "provider": provider,
        "reason": reason,
        "max_bytes": MAX_IMAGE_BYTES,
        "max_pixels": MAX_IMAGE_PIXELS,
        "allowed_mime_types": list(ALLOWED_MIME_TYPES),
    }
