import json
import logging

from fastapi import FastAPI, Request
from fastapi.responses import JSONResponse

from app.core.errors import ApplicationError, JSONValue
from app.core.logging import get_request_id, request_id_context

logger = logging.getLogger("app.core.errors")


def _request_id_for(request: Request) -> str | None:
    request_id = getattr(request.state, "request_id", None)
    if isinstance(request_id, str):
        return request_id
    return get_request_id()


def _safe_details(details: dict[str, JSONValue]) -> dict[str, JSONValue]:
    try:
        json.dumps(details, allow_nan=False, ensure_ascii=False).encode("utf-8")
    except (
        TypeError,
        ValueError,
        OverflowError,
        RecursionError,
        UnicodeEncodeError,
    ):
        return {}
    return details


def _error_response(
    *,
    status_code: int,
    code: str,
    message: str,
    details: dict[str, JSONValue],
    request_id: str | None,
) -> JSONResponse:
    response = JSONResponse(
        status_code=status_code,
        content={
            "error": {
                "code": code,
                "message": message,
                "details": _safe_details(details),
                "request_id": request_id,
            }
        },
    )
    if request_id is not None:
        response.headers["X-Request-ID"] = request_id
    return response


def register_error_handlers(app: FastAPI) -> None:
    @app.exception_handler(ApplicationError)
    async def handle_application_error(
        request: Request,
        error: ApplicationError,
    ) -> JSONResponse:
        response = _error_response(
            status_code=error.status_code,
            code=error.code,
            message=error.message,
            details=error.details,
            request_id=_request_id_for(request),
        )
        retry_after = error.details.get("retry_after_seconds") if error.status_code == 429 else None
        if isinstance(retry_after, int) and not isinstance(retry_after, bool) and retry_after > 0:
            response.headers["Retry-After"] = str(retry_after)
        return response

    @app.exception_handler(Exception)
    async def handle_unexpected_error(
        request: Request,
        error: Exception,
    ) -> JSONResponse:
        request_id = _request_id_for(request)
        context_token = request_id_context.set(request_id)
        try:
            logger.error(
                "Unexpected request failure",
                exc_info=(type(error), error, error.__traceback__),
                extra={"event": "unexpected_request_failure"},
            )
        finally:
            request_id_context.reset(context_token)
        return _error_response(
            status_code=500,
            code="internal_error",
            message="An unexpected error occurred.",
            details={},
            request_id=request_id,
        )
