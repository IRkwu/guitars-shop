from collections.abc import AsyncIterator
from contextlib import asynccontextmanager
from dataclasses import replace

from fastapi import FastAPI
from fastapi.middleware.cors import CORSMiddleware

from app.api.v1.router import router as api_v1_router
from app.core.config import Settings, get_settings
from app.core.error_handlers import register_error_handlers
from app.core.logging import configure_logging
from app.core.request_context import RequestIdMiddleware
from app.database.session import create_database_state
from app.routers import health


def create_app(settings: Settings | None = None) -> FastAPI:
    resolved_settings = settings if settings is not None else get_settings()
    resolved_settings.validate_runtime()
    resolved_settings = replace(
        resolved_settings,
        cors_allowed_origins=resolved_settings.normalized_cors_origins(),
    )
    runtime_database_state = create_database_state()

    @asynccontextmanager
    async def lifespan(_: FastAPI) -> AsyncIterator[None]:
        configure_logging()
        runtime_database_state.configure(resolved_settings)
        try:
            yield
        finally:
            runtime_database_state.dispose()

    application = FastAPI(
        title="Guitars Shop API",
        version="1.0.0",
        lifespan=lifespan,
    )
    application.state.settings = resolved_settings
    application.state.database_state = runtime_database_state
    application.add_middleware(
        CORSMiddleware,
        allow_origins=list(resolved_settings.cors_allowed_origins),
        allow_credentials=True,
        allow_methods=["GET", "POST", "PUT", "PATCH", "DELETE", "OPTIONS"],
        allow_headers=[
            "Content-Type",
            "X-CSRF-Token",
            "Idempotency-Key",
            "X-Request-ID",
        ],
    )
    application.add_middleware(RequestIdMiddleware)
    register_error_handlers(application)
    application.include_router(health.router)
    application.include_router(api_v1_router)

    return application


app = create_app()
