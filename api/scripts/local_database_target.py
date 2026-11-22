from __future__ import annotations

import os
from dataclasses import dataclass, field
from ipaddress import ip_address
from pathlib import Path
from socket import SOCK_STREAM, getaddrinfo
from urllib.parse import parse_qsl

from sqlalchemy.engine import URL, Engine, make_url
from sqlalchemy.exc import ArgumentError

DEFAULT_POSTGRES_PORT = 5432
CONNECTION_TIMEOUT_SECONDS = 5
MAINTENANCE_DATABASES = frozenset({"postgres", "template0", "template1"})
LIBPQ_SSLMODES = frozenset({"disable", "allow", "prefer", "require", "verify-ca", "verify-full"})

LIBPQ_TARGET_OVERRIDES = (
    "PGSERVICE",
    "PGSERVICEFILE",
    "PGSYSCONFDIR",
    "PGHOST",
    "PGHOSTADDR",
    "PGDATABASE",
    "PGPORT",
    "PGUSER",
    "PGPASSWORD",
    "PGPASSFILE",
)


class LocalDatabaseError(ValueError):
    pass


@dataclass(frozen=True, slots=True)
class LocalDatabaseTarget:

    url: URL = field(repr=False)
    host: str
    database: str
    port: int
    source_path: Path


def resolve_loopback(host: str, port: int) -> str:

    try:
        records = getaddrinfo(host, port, type=SOCK_STREAM)
        addresses = {record[4][0] for record in records}
        if not addresses or any(not ip_address(value).is_loopback for value in addresses):
            raise LocalDatabaseError("The database host must resolve only to loopback.")
        return sorted(addresses, key=lambda value: (":" in value, value))[0]
    except LocalDatabaseError:
        raise
    except (OSError, ValueError) as error:
        raise LocalDatabaseError("The database host could not be resolved safely.") from error


def _parse_query_options(database_url: str) -> dict[str, str]:

    query_marker = database_url.find("?")
    if query_marker == -1:
        return {}

    raw_query = database_url[query_marker + 1 :]
    if not raw_query:
        raise LocalDatabaseError("DATABASE_URL query must contain one scalar sslmode.")
    try:
        pairs = parse_qsl(raw_query, keep_blank_values=True, strict_parsing=True)
    except ValueError as error:
        raise LocalDatabaseError(
            "DATABASE_URL query parameters must be scalar key/value pairs."
        ) from error

    if {key for key, _ in pairs} != {"sslmode"}:
        raise LocalDatabaseError("DATABASE_URL may contain only the sslmode query parameter.")
    if len(pairs) != 1:
        raise LocalDatabaseError("DATABASE_URL must contain only one scalar sslmode value.")

    sslmode = pairs[0][1]
    if not sslmode:
        raise LocalDatabaseError("DATABASE_URL sslmode must not be blank.")
    if sslmode not in LIBPQ_SSLMODES:
        raise LocalDatabaseError("DATABASE_URL sslmode must use a supported PostgreSQL libpq mode.")
    return {"sslmode": sslmode}


def _parse_url(database_url: str) -> tuple[URL, str, str, int]:
    try:
        parsed_url = make_url(database_url)
    except (ArgumentError, TypeError, ValueError) as error:
        raise LocalDatabaseError("DATABASE_URL is not a valid SQLAlchemy URL.") from error

    if parsed_url.get_backend_name() != "postgresql":
        raise LocalDatabaseError("DATABASE_URL must use the PostgreSQL backend.")
    if parsed_url.drivername not in {"postgresql", "postgresql+psycopg2"}:
        raise LocalDatabaseError("DATABASE_URL must use the installed psycopg2 driver.")
    query = _parse_query_options(database_url)

    try:
        import psycopg2  # noqa: F401
    except ImportError as error:
        raise LocalDatabaseError("The installed psycopg2 driver is unavailable.") from error

    host = parsed_url.host
    if (
        not host
        or host != host.strip()
        or any(character.isspace() for character in host)
        or any(character in host for character in ("/", "\\", ",", ";"))
    ):
        raise LocalDatabaseError("DATABASE_URL must contain one explicit TCP host.")
    if parsed_url.username is None or not parsed_url.username.strip():
        raise LocalDatabaseError("DATABASE_URL must contain an explicit database user.")
    if parsed_url.password is None:
        raise LocalDatabaseError("DATABASE_URL must contain an explicit database password.")

    database = parsed_url.database
    if not database or not database.strip():
        raise LocalDatabaseError("DATABASE_URL must contain an explicit database name.")
    if database.lower() in MAINTENANCE_DATABASES:
        raise LocalDatabaseError("Maintenance PostgreSQL databases are not activation targets.")

    try:
        port = parsed_url.port if parsed_url.port is not None else DEFAULT_POSTGRES_PORT
    except ValueError as error:
        raise LocalDatabaseError("DATABASE_URL contains an invalid database port.") from error
    if not 1 <= port <= 65535:
        raise LocalDatabaseError("DATABASE_URL contains an invalid database port.")

    resolved_host = resolve_loopback(host, port)
    pinned_url = parsed_url.set(
        drivername="postgresql+psycopg2",
        host=resolved_host,
        port=port,
        query=query,
    )
    return pinned_url, resolved_host, database, port


def load_target(env_file: Path) -> LocalDatabaseTarget:

    from dotenv import dotenv_values

    source_path = Path(env_file).expanduser().resolve()
    if not source_path.is_file():
        raise LocalDatabaseError("The explicit environment file does not exist.")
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

    database_url = values.get("DATABASE_URL")
    if not isinstance(database_url, str) or not database_url.strip():
        raise LocalDatabaseError("The environment file must contain a non-blank DATABASE_URL.")
    database_url = database_url.strip()

    inherited_database_url = os.environ.get("DATABASE_URL")
    if inherited_database_url is not None:
        if not inherited_database_url.strip():
            raise LocalDatabaseError("An inherited DATABASE_URL is blank and is not accepted.")
        if inherited_database_url.strip() != database_url:
            raise LocalDatabaseError(
                "The inherited DATABASE_URL conflicts with the explicit environment file."
            )

    if values.get("APP_ENV") != "development":
        raise LocalDatabaseError("APP_ENV in the explicit environment file must be development.")

    for variable in LIBPQ_TARGET_OVERRIDES:
        value = os.environ.get(variable)
        if value is not None and value.strip():
            raise LocalDatabaseError(
                f"The process variable {variable} must be unset for an explicit local target."
            )

    pinned_url, host, database, port = _parse_url(database_url)
    return LocalDatabaseTarget(
        url=pinned_url,
        host=host,
        database=database,
        port=port,
        source_path=source_path,
    )


def create_target_engine(target: LocalDatabaseTarget) -> Engine:

    from sqlalchemy import create_engine
    from sqlalchemy.pool import NullPool

    return create_engine(
        target.url,
        connect_args={"connect_timeout": CONNECTION_TIMEOUT_SECONDS},
        echo=False,
        hide_parameters=True,
        poolclass=NullPool,
    )
