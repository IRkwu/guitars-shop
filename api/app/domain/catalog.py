from enum import Enum
from typing import Any

from sqlalchemy import func

STABLE_CATALOG_CODE_PATTERN = "^[a-z0-9]+(-[a-z0-9]+)*$"
STABLE_CATALOG_CODE_SQL_PATTERN = STABLE_CATALOG_CODE_PATTERN
MAX_CODE_LENGTH = 100


class CustomizerRequirement(str, Enum):
    REQUIRED = "required"
    OPTIONAL = "optional"


CUSTOMIZER_COMPONENT_TYPES = (
    "neck",
    "headstock",
    "frets",
    "pickup",
    "electronics",
    "potentiometer",
    "jack",
    "bridge",
)
CUSTOMIZER_STAGE_ORDER = ("body", *CUSTOMIZER_COMPONENT_TYPES)


def stable_catalog_code_predicate(column: Any) -> tuple[Any, ...]:

    return (
        column.is_not(None),
        column.op("~")(STABLE_CATALOG_CODE_SQL_PATTERN),
        func.length(column) >= 1,
        func.length(column) <= MAX_CODE_LENGTH,
    )
