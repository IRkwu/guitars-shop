from fastapi import APIRouter, Request, status
from fastapi.responses import JSONResponse

from app.database.session import get_database_state

_READY_UNAVAILABLE_RESPONSE = {
    "description": (
        "The database is unavailable. Normal readiness failures return the "
        "operational status object; application failures use the canonical "
        "error envelope."
    ),
    "content": {
        "application/json": {
            "schema": {
                "oneOf": [
                    {
                        "type": "object",
                        "additionalProperties": False,
                        "required": ["status", "dependency"],
                        "properties": {
                            "status": {"type": "string", "const": "unavailable"},
                            "dependency": {"type": "string", "const": "database"},
                        },
                    },
                    {
                        "type": "object",
                        "required": ["error"],
                        "properties": {
                            "error": {
                                "type": "object",
                                "required": [
                                    "code",
                                    "message",
                                    "details",
                                    "request_id",
                                ],
                                "properties": {
                                    "code": {
                                        "type": "string",
                                        "const": "database_unavailable",
                                    },
                                    "message": {"type": "string"},
                                    "details": {"type": "object"},
                                    "request_id": {
                                        "type": ["string", "null"],
                                    },
                                },
                            }
                        },
                    },
                ]
            },
            "examples": [
                {
                    "summary": "Database is not configured or ready",
                    "value": {"status": "unavailable", "dependency": "database"},
                },
                {
                    "summary": "Canonical application error fallback",
                    "value": {
                        "error": {
                            "code": "database_unavailable",
                            "message": "The persistence service is unavailable.",
                            "details": {},
                            "request_id": "offline-request-id",
                        }
                    },
                },
            ],
        }
    },
}


router = APIRouter(prefix="/health", tags=["health"])


@router.get("/live")
def liveness() -> dict[str, str]:
    return {"status": "ok"}


@router.get(
    "/ready",
    responses={status.HTTP_503_SERVICE_UNAVAILABLE: _READY_UNAVAILABLE_RESPONSE},
)
def readiness(request: Request) -> JSONResponse:
    if get_database_state(request).is_ready():
        return JSONResponse(content={"status": "ready"})
    return JSONResponse(
        status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
        content={"status": "unavailable", "dependency": "database"},
    )
