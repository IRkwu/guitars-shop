import re
from uuid import uuid4

from fastapi import Request, Response
from starlette.middleware.base import BaseHTTPMiddleware, RequestResponseEndpoint

from app.core.logging import request_id_context

_REQUEST_ID_PATTERN = re.compile(r"[A-Za-z0-9._:-]+")


def _is_valid_request_id(value: str | None) -> bool:
    return (
        value is not None
        and 1 <= len(value) <= 128
        and _REQUEST_ID_PATTERN.fullmatch(value) is not None
    )


def _get_request_id(value: str | None) -> str:
    if _is_valid_request_id(value):
        return value
    return str(uuid4())


class RequestIdMiddleware(BaseHTTPMiddleware):
    async def dispatch(
        self,
        request: Request,
        call_next: RequestResponseEndpoint,
    ) -> Response:
        request_id = _get_request_id(request.headers.get("X-Request-ID"))
        request.state.request_id = request_id
        context_token = request_id_context.set(request_id)
        try:
            response = await call_next(request)
        finally:
            request_id_context.reset(context_token)
        response.headers["X-Request-ID"] = request_id
        return response
