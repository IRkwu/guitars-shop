from __future__ import annotations

import json
import math
import re
from typing import TypeVar, cast
from uuid import UUID

from fastapi import Request
from pydantic import BaseModel, ValidationError

from app.modules.catalog_admin.errors import (
    CatalogPayloadInvalidError,
    CatalogRequestTooLargeError,
)
from app.modules.catalog_admin.schemas import ResourceKind

MAX_CATALOG_JSON_BYTES = 64 * 1024
MAX_JSON_CONTAINER_DEPTH = 6
MAX_JSON_NODES = 10_000
_CATALOG_CODE_PATTERN = re.compile(r"^[a-z0-9]+(-[a-z0-9]+)*\Z")
_SAFE_RULE_PATTERN = re.compile(r"^[a-z0-9_.]{1,80}$")
_RESOURCE_KINDS = frozenset({"guitar", "body", "component"})
_SAFE_FIELDS = frozenset(
    {
        "category",
        "code",
        "color",
        "compatible_body_codes",
        "data",
        "description",
        "expected_version",
        "fret_count",
        "image_link",
        "is_active",
        "is_custom",
        "liquidation_price",
        "material",
        "model",
        "name",
        "page",
        "page_size",
        "primary_asset_id",
        "publication",
        "purchase_date",
        "purchase_price",
        "resource_kind",
        "reviewed_live_token",
        "revision_id",
        "sale_price",
        "search",
        "section",
        "sort",
        "stage_requirements",
        "stock",
        "subtype",
        "type",
        "wood_type",
    }
)

ModelT = TypeVar("ModelT", bound=BaseModel)


class _InvalidJSONValue(ValueError):
    pass


def _invalid_payload(rule: str) -> None:
    raise CatalogPayloadInvalidError(
        {
            "reason": "invalid_payload",
            "fields": [{"field": "data", "rule": rule}],
        }
    )


def _unique_object_pairs(pairs: list[tuple[str, object]]) -> dict[str, object]:
    result: dict[str, object] = {}
    for key, value in pairs:
        if key in result:
            raise _InvalidJSONValue("duplicate object key")
        result[key] = value
    return result


def _parse_constant(_value: str) -> object:
    raise _InvalidJSONValue("non-standard JSON number")


def _parse_integer(value: str) -> int:
    if len(value) > 128:
        raise _InvalidJSONValue("JSON integer is too large")
    return int(value)


def _parse_float(value: str) -> float:
    parsed = float(value)
    if not math.isfinite(parsed):
        raise _InvalidJSONValue("JSON number is not finite")
    return parsed


def _validate_json_tree(value: object) -> None:
    pending: list[tuple[object, int]] = [(value, 1)]
    node_count = 0
    while pending:
        current, depth = pending.pop()
        node_count += 1
        if node_count > MAX_JSON_NODES:
            _invalid_payload("value_error.too_many_items")
        if type(current) is dict:
            if depth > MAX_JSON_CONTAINER_DEPTH:
                _invalid_payload("value_error.too_deep")
            for child in current.values():
                pending.append((child, depth + 1))
        elif type(current) is list:
            if depth > MAX_JSON_CONTAINER_DEPTH:
                _invalid_payload("value_error.too_deep")
            for child in current:
                pending.append((child, depth + 1))


async def read_limited_body(request: Request, limit: int) -> bytes:
    chunks: list[bytes] = []
    count = 0
    async for chunk in request.stream():
        count += len(chunk)
        if count > limit:
            raise CatalogRequestTooLargeError(limit=limit)
        chunks.append(chunk)
    return b"".join(chunks)


def parse_json_object(body: bytes) -> dict[str, object]:
    try:
        decoded = body.decode("utf-8")
        payload = json.loads(
            decoded,
            object_pairs_hook=_unique_object_pairs,
            parse_constant=_parse_constant,
            parse_int=_parse_integer,
            parse_float=_parse_float,
        )
    except (UnicodeDecodeError, json.JSONDecodeError, RecursionError, _InvalidJSONValue):
        _invalid_payload("value_error.json")
    if type(payload) is not dict:
        _invalid_payload("type_error.dict")
    _validate_json_tree(payload)
    return payload


def _safe_validation_details(error: ValidationError) -> dict[str, object]:
    fields: set[tuple[str, str]] = set()
    for issue in error.errors():
        location = issue.get("loc", ())
        field = next(
            (part for part in reversed(location) if type(part) is str and part in _SAFE_FIELDS),
            "data",
        )
        raw_rule = issue.get("type")
        rule = (
            raw_rule
            if type(raw_rule) is str and _SAFE_RULE_PATTERN.fullmatch(raw_rule)
            else "invalid"
        )
        fields.add((field, rule))
    if not fields:
        fields.add(("data", "invalid"))
    return {
        "reason": "invalid_payload",
        "fields": [{"field": field, "rule": rule} for field, rule in sorted(fields)],
    }


def parse_strict_model(model: type[ModelT], payload: dict[str, object]) -> ModelT:
    try:
        return model.parse_obj(payload)
    except ValidationError as error:
        raise CatalogPayloadInvalidError(_safe_validation_details(error)) from None


async def read_json_model(
    request: Request,
    model: type[ModelT],
    *,
    limit: int = MAX_CATALOG_JSON_BYTES,
) -> ModelT:
    media_type = request.headers.get("content-type", "").split(";", 1)[0].strip().lower()
    if media_type != "application/json":
        _invalid_payload("value_error.content_type")
    body = await read_limited_body(request, limit)
    return parse_strict_model(model, parse_json_object(body))


def parse_resource_kind(value: str) -> ResourceKind:
    if value not in _RESOURCE_KINDS:
        raise CatalogPayloadInvalidError(
            {
                "reason": "invalid_payload",
                "fields": [{"field": "resource_kind", "rule": "value_error.enum"}],
            }
        )
    return cast(ResourceKind, value)


def parse_catalog_code(value: str) -> str:
    if not 1 <= len(value) <= 100 or _CATALOG_CODE_PATTERN.fullmatch(value) is None:
        raise CatalogPayloadInvalidError(
            {
                "reason": "invalid_payload",
                "fields": [{"field": "code", "rule": "value_error.str.regex"}],
            }
        )
    return value


def parse_revision_id(value: str) -> UUID:
    try:
        return UUID(value)
    except (AttributeError, TypeError, ValueError):
        raise CatalogPayloadInvalidError(
            {
                "reason": "invalid_payload",
                "fields": [{"field": "revision_id", "rule": "type_error.uuid"}],
            }
        ) from None
