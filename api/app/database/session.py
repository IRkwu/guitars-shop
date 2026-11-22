from __future__ import annotations

import logging
import sys
from collections.abc import Generator
from contextlib import contextmanager

from fastapi import Request
from sqlalchemy import Engine, create_engine, text
from sqlalchemy.exc import SQLAlchemyError
from sqlalchemy.orm import Session, sessionmaker

from app.core.config import Settings
from app.core.errors import DatabaseUnavailableError

logger = logging.getLogger(__name__)


class DatabaseState:
    def __init__(self) -> None:
        self.engine: Engine | None = None
        self.session_factory: sessionmaker[Session] | None = None

    def configure(self, settings: Settings) -> None:
        self.dispose()
        if not settings.database_url:
            return
        self.engine = create_engine(settings.database_url, pool_pre_ping=True)
        self.session_factory = sessionmaker(
            bind=self.engine,
            autocommit=False,
            autoflush=False,
            expire_on_commit=False,
        )

    def dispose(self) -> None:
        if self.engine is not None:
            self.engine.dispose()
        self.engine = None
        self.session_factory = None

    def is_ready(self) -> bool:
        if self.engine is None:
            return False
        try:
            with self.engine.connect() as connection:
                connection.execute(text("SELECT 1"))
            return True
        except SQLAlchemyError:
            return False


def create_database_state() -> DatabaseState:
    return DatabaseState()


def get_database_state(request: Request) -> DatabaseState:
    state = getattr(request.app.state, "database_state", None)
    if not isinstance(state, DatabaseState):
        raise DatabaseUnavailableError()
    return state


def rollback_safely(
    session: Session,
    *,
    preserve_active_error: bool = True,
) -> None:

    _, active_error, active_traceback = sys.exc_info()
    try:
        session.rollback()
    except SQLAlchemyError:
        logger.warning("database_session_rollback_failed_during_error_cleanup")
    finally:
        if preserve_active_error and active_error is not None:
            raise active_error.with_traceback(active_traceback)


def _close_safely(
    session: Session,
    primary_error: BaseException | None,
) -> None:
    try:
        session.close()
    except SQLAlchemyError as error:
        if primary_error is None:
            raise DatabaseUnavailableError() from error
        logger.warning("database_session_close_failed_during_error_cleanup")


@contextmanager
def session_scope(request: Request) -> Generator[Session, None, None]:
    session_factory = get_database_state(request).session_factory
    if session_factory is None:
        raise DatabaseUnavailableError()

    try:
        session = session_factory()
    except SQLAlchemyError as error:
        raise DatabaseUnavailableError() from error

    primary_error: BaseException | None = None
    try:
        yield session
    except SQLAlchemyError as error:
        primary_error = error
        raise DatabaseUnavailableError() from error
    finally:
        _, active_error, active_traceback = sys.exc_info()
        if primary_error is None and active_error is not None:
            primary_error = active_error

        if primary_error is None:
            _close_safely(session, primary_error)
        else:
            try:
                rollback_safely(session, preserve_active_error=False)
            finally:
                try:
                    _close_safely(session, primary_error)
                finally:
                    if active_error is not None:
                        raise active_error.with_traceback(active_traceback)


def get_db(request: Request) -> Generator[Session, None, None]:
    with session_scope(request) as session:
        yield session
