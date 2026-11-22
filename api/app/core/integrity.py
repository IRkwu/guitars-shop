from __future__ import annotations

import re


def _constraint_name(error: BaseException) -> str | None:
    original = getattr(error, "orig", None)
    diagnostic = getattr(original, "diag", None)
    name = getattr(diagnostic, "constraint_name", None)
    return name if isinstance(name, str) and name else None


def is_expected_unique_violation(
    error: BaseException,
    *,
    constraint_name: str,
    table_name: str,
    sqlite_columns: tuple[str, ...] = ("user_id", "guitar_id"),
) -> bool:

    diagnosed_name = _constraint_name(error)
    if diagnosed_name is not None:
        return diagnosed_name == constraint_name

    original = getattr(error, "orig", None)
    message = str(original if original is not None else error).lower()
    if re.search(
        rf"(?<![a-z0-9_]){re.escape(constraint_name.lower())}(?![a-z0-9_])",
        message,
    ):
        return True

    expected_columns = ", ".join(f"{table_name}.{column_name}" for column_name in sqlite_columns)
    reversed_columns = ", ".join(
        f"{table_name}.{column_name}" for column_name in reversed(sqlite_columns)
    )
    fragments = {
        f"unique constraint failed: {expected_columns}",
        f"unique constraint failed: {reversed_columns}",
    }
    return any(fragment in message for fragment in fragments)
