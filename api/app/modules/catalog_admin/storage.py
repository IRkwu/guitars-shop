from __future__ import annotations

from collections.abc import Mapping
from threading import Lock
from typing import Any, Protocol

from app.modules.catalog_admin.errors import (
    CatalogIdentityConflictError,
    CatalogImageInvalidError,
    CatalogImageTooLargeError,
    CatalogMediaUnavailableError,
    CatalogUploadFailedError,
)
from app.modules.catalog_admin.media_settings import (
    ALLOWED_MIME_TYPES,
    MAX_IMAGE_BYTES,
    R2MediaConfiguration,
    r2_configuration,
)

_READ_CHUNK_BYTES = 64 * 1024


def _is_conditional_write_conflict(error: Exception) -> bool:
    response = getattr(error, "response", None)
    if not isinstance(response, Mapping):
        return False

    metadata = response.get("ResponseMetadata")
    if not isinstance(metadata, Mapping):
        metadata = {}
    details = response.get("Error")
    if not isinstance(details, Mapping):
        details = {}

    status = metadata.get("HTTPStatusCode")
    code = details.get("Code")
    if status == 412 or (type(code) is str and code in {"412", "PreconditionFailed"}):
        return True
    return status == 409 and code == "ConditionalRequestConflict"


class CatalogMediaStorage(Protocol):
    def put_image(self, object_key: str, data: bytes, mime_type: str) -> None: ...

    def get_image(self, object_key: str, max_bytes: int) -> bytes: ...


class DisabledCatalogMediaStorage:

    def put_image(self, object_key: str, data: bytes, mime_type: str) -> None:
        raise CatalogMediaUnavailableError({"reason": "disabled"})

    def get_image(self, object_key: str, max_bytes: int) -> bytes:
        raise CatalogMediaUnavailableError({"reason": "disabled"})


class R2CatalogMediaStorage:

    def __init__(self, configuration: R2MediaConfiguration) -> None:
        self._configuration = configuration
        self._client_instance: Any | None = None
        self._client_lock = Lock()

    def put_image(self, object_key: str, data: bytes, mime_type: str) -> None:
        _validate_object_key(object_key)
        if type(data) is not bytes:
            raise CatalogImageInvalidError({"reason": "invalid_image"})
        if len(data) > MAX_IMAGE_BYTES:
            raise CatalogImageTooLargeError({"reason": "image_too_large"})
        if type(mime_type) is not str or mime_type not in ALLOWED_MIME_TYPES:
            raise CatalogImageInvalidError({"reason": "unsupported_mime_type"})

        try:
            self._client().put_object(
                Bucket=self._configuration.bucket_name,
                Key=object_key,
                Body=data,
                ContentType=mime_type,
                IfNoneMatch="*",
            )
        except CatalogMediaUnavailableError:
            raise
        except Exception as error:
            if _is_conditional_write_conflict(error):
                raise CatalogIdentityConflictError({"resource": "catalog_media_asset"}) from None
            raise CatalogUploadFailedError({"reason": "storage_operation_failed"}) from None

    def get_image(self, object_key: str, max_bytes: int) -> bytes:
        _validate_object_key(object_key)
        if type(max_bytes) is not int or max_bytes < 1:
            raise CatalogMediaUnavailableError({"reason": "invalid_read_limit"})

        limit = min(max_bytes, MAX_IMAGE_BYTES)
        try:
            response = self._client().get_object(
                Bucket=self._configuration.bucket_name,
                Key=object_key,
            )
            if not isinstance(response, Mapping):
                raise TypeError
            body = response.get("Body")
        except CatalogMediaUnavailableError:
            raise
        except Exception:
            raise CatalogMediaUnavailableError({"reason": "storage_operation_failed"}) from None

        if body is None:
            raise CatalogMediaUnavailableError({"reason": "storage_operation_failed"})
        return _read_bounded_body(body, limit)

    def _client(self) -> Any:
        if self._client_instance is not None:
            return self._client_instance

        with self._client_lock:
            if self._client_instance is not None:
                return self._client_instance
            try:
                import boto3
                from botocore.config import Config
            except ImportError:
                raise CatalogMediaUnavailableError({"reason": "dependencies_missing"}) from None
            except Exception:
                raise CatalogMediaUnavailableError({"reason": "client_unavailable"}) from None

            try:
                client = boto3.client(
                    "s3",
                    endpoint_url=self._configuration.endpoint_url,
                    aws_access_key_id=self._configuration.access_key_id,
                    aws_secret_access_key=self._configuration.secret_access_key,
                    region_name="auto",
                    config=Config(
                        connect_timeout=3,
                        read_timeout=10,
                        retries={"max_attempts": 2, "mode": "standard"},
                    ),
                )
            except Exception:
                raise CatalogMediaUnavailableError({"reason": "client_unavailable"}) from None
            self._client_instance = client
            return client


def create_catalog_media_storage(settings: object) -> CatalogMediaStorage:

    raw_provider = getattr(settings, "catalog_media_provider", "disabled")
    if type(raw_provider) is not str:
        raise CatalogMediaUnavailableError({"reason": "configuration_missing"})
    provider = raw_provider.strip().lower()
    if provider == "disabled":
        return DisabledCatalogMediaStorage()
    if provider != "r2":
        raise CatalogMediaUnavailableError({"reason": "configuration_missing"})
    return R2CatalogMediaStorage(r2_configuration(settings))


def _validate_object_key(object_key: str) -> None:
    if type(object_key) is not str or not object_key.strip():
        raise CatalogMediaUnavailableError({"reason": "invalid_object_key"})


def _read_bounded_body(body: Any, max_bytes: int) -> bytes:
    read = getattr(body, "read", None)
    close = getattr(body, "close", None)
    chunks = bytearray()
    too_large = False
    read_failed = not callable(read)

    try:
        while not read_failed:
            remaining = max_bytes - len(chunks)
            chunk = read(min(_READ_CHUNK_BYTES, remaining + 1))
            if not isinstance(chunk, bytes):
                read_failed = True
                break
            if len(chunk) > remaining:
                too_large = True
                break
            if not chunk:
                break
            chunks.extend(chunk)
    except Exception:
        read_failed = True
    finally:
        if callable(close):
            try:
                close()
            except Exception:
                if not too_large:
                    read_failed = True
        else:
            read_failed = True

    if too_large:
        raise CatalogImageTooLargeError({"reason": "image_too_large"}) from None
    if read_failed:
        raise CatalogMediaUnavailableError({"reason": "storage_operation_failed"}) from None
    return bytes(chunks)
