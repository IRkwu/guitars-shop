from __future__ import annotations

import argparse
import os
import re
import sys
from collections.abc import Mapping
from dataclasses import dataclass
from typing import Any

CATALOG_CODE_PATTERN = re.compile(r"^[a-z0-9]+(?:-[a-z0-9]+)*$")
CLP_MAX = 999_999_999_999
MAX_CODE_LENGTH = 100

GUITAR_SEED_FIELDS = (
    "model",
    "brand",
    "description",
    "sale_price",
    "liquidation_price",
    "wood_type",
    "image_link",
    "color",
    "fret_count",
)
BODY_SEED_FIELDS = (
    "name",
    "description",
    "sale_price",
    "image_link",
    "stage_requirements",
)
COMPONENT_SEED_FIELDS = (
    "name",
    "type",
    "subtype",
    "sale_price",
    "description",
    "brand",
    "material",
    "image_link",
    "compatible_body_codes",
)

GUITAR_ALLOWED_FIELDS = frozenset({"code", *GUITAR_SEED_FIELDS})
BODY_ALLOWED_FIELDS = frozenset({"code", *BODY_SEED_FIELDS})
COMPONENT_ALLOWED_FIELDS = frozenset({"code", *COMPONENT_SEED_FIELDS})
CUSTOMIZER_COMPONENT_TYPES = frozenset(
    {
        "neck",
        "headstock",
        "frets",
        "pickup",
        "electronics",
        "potentiometer",
        "jack",
        "bridge",
    }
)


class SeedValidationError(ValueError):
    pass


class SeedError(RuntimeError):
    pass


@dataclass(frozen=True, slots=True)
class SeedCounts:
    create: int = 0
    update: int = 0
    deactivate: int = 0

    def plus(self, other: "SeedCounts") -> "SeedCounts":
        return SeedCounts(
            create=self.create + other.create,
            update=self.update + other.update,
            deactivate=self.deactivate + other.deactivate,
        )


SEED_MANIFEST: dict[str, tuple[dict[str, object], ...]] = {
    "guitars": (),
    "bodies": (),
    "components": (),
}


def _parser() -> argparse.ArgumentParser:
    parser = argparse.ArgumentParser(
        allow_abbrev=False,
        description=(
            "Validate or apply the reviewed catalog seed manifest. "
            "Dry-run is database independent; apply is approval-gated."
        ),
    )
    modes = parser.add_mutually_exclusive_group(required=True)
    modes.add_argument(
        "--dry-run",
        action="store_true",
        help=("Validate the embedded manifest without loading configuration or a database."),
    )
    modes.add_argument(
        "--apply",
        action="store_true",
        help="Apply the reviewed manifest after the explicit database activation gate.",
    )
    return parser


def _path(kind: str, index: int, field: str | None = None) -> str:
    suffix = "" if field is None else f".{field}"
    return f"$.{kind}[{index}]{suffix}"


def _require_mapping(value: object, *, path: str) -> Mapping[str, object]:
    if not isinstance(value, Mapping):
        raise SeedValidationError(f"Manifest {path} must be an object.")
    return value


def _require_code(value: object, *, path: str) -> str:
    if (
        type(value) is not str
        or not 1 <= len(value) <= MAX_CODE_LENGTH
        or CATALOG_CODE_PATTERN.fullmatch(value) is None
    ):
        raise SeedValidationError(f"Manifest {path} must be a lowercase kebab-case stable code.")
    return value


def _require_text(
    value: object,
    *,
    path: str,
    minimum: int = 1,
    maximum: int,
) -> str:
    if type(value) is not str or not minimum <= len(value) <= maximum or not value.strip():
        raise SeedValidationError(
            f"Manifest {path} must be a non-empty string of length {minimum}..{maximum}."
        )
    return value


def _optional_text(
    entry: Mapping[str, object],
    *,
    field: str,
    path: str,
    minimum: int = 1,
    maximum: int,
) -> None:
    if field not in entry or entry[field] is None:
        return
    _require_text(
        entry[field],
        path=f"{path}.{field}",
        minimum=minimum,
        maximum=maximum,
    )


def _require_clp(value: object, *, path: str) -> int:
    if type(value) is not int or not 0 <= value <= CLP_MAX:
        raise SeedValidationError(
            f"Manifest {path} must be a whole non-negative CLP amount between 0 and {CLP_MAX}."
        )
    return value


def _optional_clp(entry: Mapping[str, object], *, field: str, path: str) -> None:
    if field in entry and entry[field] is not None:
        _require_clp(entry[field], path=f"{path}.{field}")


def _validate_entry(
    entry: object,
    *,
    kind: str,
    index: int,
    allowed_fields: frozenset[str],
    required_fields: frozenset[str],
) -> dict[str, object]:
    path = f"$.{kind}[{index}]"
    source = _require_mapping(entry, path=path)
    actual_fields = set(source)
    secret_fields = sorted(
        field
        for field in actual_fields
        if isinstance(field, str)
        and re.search(r"(?:password|secret|token|api[_-]?key)", field, re.IGNORECASE)
    )
    if secret_fields:
        raise SeedValidationError(
            f"Manifest {path} contains forbidden secret-like fields {secret_fields}."
        )
    missing_fields = sorted(required_fields - actual_fields)
    extra_fields = sorted(actual_fields - allowed_fields)
    if missing_fields:
        raise SeedValidationError(f"Manifest {path} is missing {missing_fields}.")
    if extra_fields:
        raise SeedValidationError(f"Manifest {path} has unsupported fields {extra_fields}.")

    result = dict(source)
    _require_code(result["code"], path=f"{path}.code")

    if kind == "guitars":
        _require_text(
            result["model"],
            path=_path(kind, index, "model"),
            minimum=2,
            maximum=100,
        )
        _require_text(
            result["brand"],
            path=_path(kind, index, "brand"),
            minimum=2,
            maximum=50,
        )
        _optional_text(
            result,
            field="description",
            path=path,
            minimum=10,
            maximum=500,
        )
        _optional_clp(result, field="sale_price", path=path)
        _optional_clp(result, field="liquidation_price", path=path)
        _optional_text(
            result,
            field="wood_type",
            path=path,
            minimum=2,
            maximum=50,
        )
        _optional_text(result, field="image_link", path=path, maximum=2048)
        _optional_text(
            result,
            field="color",
            path=path,
            minimum=2,
            maximum=30,
        )
        if "fret_count" in result and result["fret_count"] is not None:
            fret_count = result["fret_count"]
            if type(fret_count) is not int or not 21 <= fret_count <= 24:
                raise SeedValidationError(
                    f"Manifest {path}.fret_count must be an integer between 21 and 24."
                )
    elif kind == "bodies":
        _require_text(
            result["name"],
            path=_path(kind, index, "name"),
            minimum=2,
            maximum=200,
        )
        _optional_text(result, field="description", path=path, maximum=500)
        _optional_clp(result, field="sale_price", path=path)
        _optional_text(result, field="image_link", path=path, maximum=2048)
        requirements = result.get("stage_requirements")
        if type(requirements) is not dict:
            raise SeedValidationError(f"Manifest {path}.stage_requirements must be an object.")
        if set(requirements) - CUSTOMIZER_COMPONENT_TYPES:
            raise SeedValidationError(
                f"Manifest {path}.stage_requirements contains unknown categories."
            )
        if any(
            type(category) is not str
            or type(value) is not str
            or value not in {"required", "optional"}
            for category, value in requirements.items()
        ):
            raise SeedValidationError(
                f"Manifest {path}.stage_requirements must map category identifiers to required or optional."
            )
    else:
        _require_text(
            result["name"],
            path=_path(kind, index, "name"),
            minimum=2,
            maximum=100,
        )
        _require_text(
            result["type"],
            path=_path(kind, index, "type"),
            minimum=2,
            maximum=50,
        )
        _optional_text(result, field="subtype", path=path, maximum=50)
        _optional_clp(result, field="sale_price", path=path)
        _optional_text(
            result,
            field="description",
            path=path,
            maximum=500,
        )
        _optional_text(
            result,
            field="brand",
            path=path,
            minimum=2,
            maximum=50,
        )
        _optional_text(
            result,
            field="material",
            path=path,
            minimum=2,
            maximum=50,
        )
        _optional_text(
            result,
            field="image_link",
            path=path,
            maximum=2048,
        )
        compatibility = result.get("compatible_body_codes")
        if type(compatibility) is not list:
            raise SeedValidationError(f"Manifest {path}.compatible_body_codes must be an array.")
        normalized_codes = [
            _require_code(code, path=f"{path}.compatible_body_codes[{code_index}]")
            for code_index, code in enumerate(compatibility)
        ]
        if len(normalized_codes) != len(set(normalized_codes)):
            raise SeedValidationError(
                f"Manifest {path}.compatible_body_codes must not contain duplicates."
            )
        result["compatible_body_codes"] = normalized_codes

    _require_clp(result["sale_price"], path=f"{path}.sale_price")
    return result


def validate_manifest() -> dict[str, tuple[dict[str, object], ...]]:

    expected_sections = {"guitars", "bodies", "components"}
    if set(SEED_MANIFEST) != expected_sections:
        raise SeedValidationError(
            "Manifest must contain exactly the guitars, bodies, and components sections."
        )

    validated: dict[str, tuple[dict[str, object], ...]] = {}
    for kind, allowed_fields, required_fields in (
        (
            "guitars",
            GUITAR_ALLOWED_FIELDS,
            frozenset({"code", "model", "brand", "sale_price"}),
        ),
        (
            "bodies",
            BODY_ALLOWED_FIELDS,
            frozenset({"code", "name", "sale_price", "stage_requirements"}),
        ),
        (
            "components",
            COMPONENT_ALLOWED_FIELDS,
            frozenset({"code", "name", "type", "sale_price", "compatible_body_codes"}),
        ),
    ):
        records = SEED_MANIFEST[kind]
        if not isinstance(records, tuple):
            raise SeedValidationError(f"Manifest $.{kind} must be an immutable sequence.")
        normalized_records: list[dict[str, object]] = []
        seen_codes: set[str] = set()
        for index, record in enumerate(records):
            normalized = _validate_entry(
                record,
                kind=kind,
                index=index,
                allowed_fields=allowed_fields,
                required_fields=required_fields,
            )
            code = str(normalized["code"])
            if code in seen_codes:
                raise SeedValidationError(
                    f"Manifest $.{kind}[{index}].code duplicates stable code {code!r}."
                )
            seen_codes.add(code)
            normalized_records.append(normalized)
        validated[kind] = tuple(normalized_records)
    body_codes = {str(item["code"]) for item in validated["bodies"]}
    for index, component in enumerate(validated["components"]):
        compatibility = component.get("compatible_body_codes", [])
        missing = sorted(set(compatibility) - body_codes)
        if missing:
            raise SeedValidationError(
                f"Manifest $.components[{index}].compatible_body_codes references unavailable bodies {missing}."
            )
    return validated


def _print_counts(label: str, counts: SeedCounts) -> None:
    print(f"{label}: create={counts.create} update={counts.update} deactivate={counts.deactivate}")


def _dry_run(manifest: Mapping[str, tuple[dict[str, object], ...]]) -> int:
    record_count = sum(len(manifest[kind]) for kind in ("guitars", "bodies", "components"))
    if record_count:
        print(
            "DRY-RUN: create=unknown update=unknown deactivate=0 "
            f"candidate_create_or_update={record_count}"
        )
        print(
            "DRY-RUN: create/update classification requires an explicit live "
            "stable-code comparison and is not performed without database access."
        )
    else:
        _print_counts("DRY-RUN", SeedCounts())
    print("DRY-RUN: validated deterministic catalog data without database access.")
    if record_count == 0:
        print(
            "DRY-RUN: manifest is intentionally empty; no approved reviewed "
            "catalog records exist in tracked project sources."
        )
    print(
        "DRY-RUN: existing rows, operational stock, activity flags, and unrelated "
        "admin-owned fields were not inspected or changed."
    )
    return 0


def _required_database_url() -> str:
    if os.environ.get("DATABASE_ACTIVATION_APPROVED") != "1":
        raise SeedError("--apply requires DATABASE_ACTIVATION_APPROVED=1 in the current process.")
    database_url = os.environ.get("DATABASE_URL")
    if not database_url or not database_url.strip():
        raise SeedError("--apply requires an explicit DATABASE_URL in the current process.")
    database_url = database_url.strip()
    try:
        from sqlalchemy.engine import make_url
        from sqlalchemy.exc import ArgumentError
    except ImportError as error:
        raise SeedError(
            "The existing API runtime dependencies are required for --apply."
        ) from error
    try:
        parsed_url = make_url(database_url)
    except (ArgumentError, TypeError, ValueError) as error:
        raise SeedError("--apply requires a valid PostgreSQL DATABASE_URL.") from error
    if parsed_url.get_backend_name() != "postgresql":
        raise SeedError("--apply requires DATABASE_URL to use the PostgreSQL backend.")
    return database_url


def _set_seed_owned_fields(
    instance: object,
    values: Mapping[str, object],
) -> bool:
    changed = False
    for field, value in values.items():
        normalized_value = list(value) if field == "compatible_body_codes" else value
        if getattr(instance, field) != normalized_value:
            setattr(instance, field, normalized_value)
            changed = True
    return changed


def _apply_in_transaction(
    session: Any,
    manifest: Mapping[str, tuple[dict[str, object], ...]],
) -> SeedCounts:

    from sqlalchemy import select

    from app.models.body import Body
    from app.models.component import Component
    from app.models.guitar import Guitar

    counts = SeedCounts()
    for entry in manifest["guitars"]:
        code = entry["code"]
        guitar = session.execute(select(Guitar).where(Guitar.code == code)).scalar_one_or_none()
        values = {field: entry[field] for field in GUITAR_SEED_FIELDS if field in entry}
        if guitar is None:
            session.add(
                Guitar(
                    code=code,
                    **values,
                    stock=0,
                    is_custom=False,
                    is_active=True,
                )
            )
            counts = counts.plus(SeedCounts(create=1))
        elif guitar.is_custom:
            raise SeedError(f"Stable guitar code {code!r} belongs to a custom guitar.")
        elif _set_seed_owned_fields(guitar, values):
            counts = counts.plus(SeedCounts(update=1))

    session.flush()

    for entry in manifest["bodies"]:
        code = entry["code"]
        body = session.execute(select(Body).where(Body.code == code)).scalar_one_or_none()
        values = {field: entry[field] for field in BODY_SEED_FIELDS if field in entry}
        if body is None:
            session.add(
                Body(
                    code=code,
                    **values,
                    stock=0,
                    is_active=True,
                )
            )
            counts = counts.plus(SeedCounts(create=1))
        elif _set_seed_owned_fields(body, values):
            counts = counts.plus(SeedCounts(update=1))

    session.flush()

    compatibility_codes = {
        code for entry in manifest["components"] for code in entry["compatible_body_codes"]
    }
    if compatibility_codes:
        available_body_codes = set(
            session.scalars(
                select(Body.code).where(
                    Body.code.in_(sorted(compatibility_codes)),
                    Body.is_active.is_(True),
                )
            ).all()
        )
        missing_body_codes = sorted(compatibility_codes - available_body_codes)
        if missing_body_codes:
            raise SeedError(
                f"Seed compatibility references unavailable active bodies: {missing_body_codes}."
            )

    for entry in manifest["components"]:
        code = entry["code"]
        component = session.execute(
            select(Component).where(Component.code == code)
        ).scalar_one_or_none()
        values = {field: entry[field] for field in COMPONENT_SEED_FIELDS if field in entry}
        if component is None:
            session.add(
                Component(
                    code=code,
                    **values,
                    stock=0,
                    is_active=True,
                )
            )
            counts = counts.plus(SeedCounts(create=1))
        elif _set_seed_owned_fields(component, values):
            counts = counts.plus(SeedCounts(update=1))

    return counts


def _apply(manifest: Mapping[str, tuple[dict[str, object], ...]]) -> int:
    database_url = _required_database_url()
    try:
        from sqlalchemy import create_engine
        from sqlalchemy.exc import SQLAlchemyError
        from sqlalchemy.orm import Session
    except ImportError as error:
        raise SeedError(
            "The existing API runtime dependencies are required for --apply."
        ) from error

    engine = None
    try:
        engine = create_engine(database_url, pool_pre_ping=True)
        with Session(engine) as session:
            with session.begin():
                counts = _apply_in_transaction(session, manifest)
    except SQLAlchemyError as error:
        raise SeedError("Catalog seed failed; the transaction was rolled back.") from error
    finally:
        if engine is not None:
            engine.dispose()

    _print_counts("APPLY", counts)
    print(
        "APPLY: committed the reviewed stable-code seed; stock and existing "
        "activity flags were preserved."
    )
    return 0


def main(argv: list[str] | None = None) -> int:
    args = _parser().parse_args(argv)
    try:
        manifest = validate_manifest()
        if args.dry_run:
            return _dry_run(manifest)
        return _apply(manifest)
    except (SeedError, SeedValidationError) as error:
        print(f"ERROR: {error}", file=sys.stderr)
        return 2


if __name__ == "__main__":
    raise SystemExit(main())
