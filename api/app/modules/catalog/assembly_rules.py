from __future__ import annotations

from collections.abc import Mapping, Sequence
from copy import deepcopy
from dataclasses import dataclass
from typing import Literal, TypedDict

from app.core.errors import ConflictError, CustomBuildSelectionError

AssemblyReason = Literal[
    "bridge_rout", "jack_mount", "pickup_rout", "neck_tuner_fit", "control_cavity", "wiring"
]


class AssemblyConstraint(TypedDict):
    body_code: str
    category: str
    component_code: str
    requires_category: str | None
    allowed_codes: list[str]
    reason_code: AssemblyReason


class AssemblyOptions(TypedDict):
    version: Literal[2]
    options_by_body: dict[str, dict[str, list[str]]]
    constraints: list[AssemblyConstraint]


@dataclass(frozen=True, slots=True)
class AssemblyConflict:
    reason_code: str
    categories: tuple[str, ...]
    component_code: str | None = None

ASSEMBLY_V2_BODY_CODES = (
    "warmoth-strat-510ts-assembly-v2",
    "warmoth-tele-gtc101-assembly-v2",
    "warmoth-jazzmaster-tom-assembly-v2",
)

STRAT_V2, TELE_V2, JAZZMASTER_V2 = ASSEMBLY_V2_BODY_CODES
V2_NECKS = (
    "warmoth-strat-22-dots-sd91",
    "warmoth-3-plus-3-22-trapezoids-sg381",
    "warmoth-meadowhawk-22-meadowhawk-sg301",
)
V2_TUNERS = (
    "gotoh-sd91-05m-inline6",
    "gotoh-sg381-05-3-plus-3",
    "gotoh-sg301-20-3-plus-3",
)
V2_PICKUPS = {
    STRAT_V2: ("ssl1-sp901", "shr1n-sp901", "lace-gold-sp901"),
    TELE_V2: ("ssl1-stl1", "shr1n-stl1", "lace-gold-stl1"),
    JAZZMASTER_V2: ("sjm1-set", "lollar-regal-jm-set", "lollar-blademaster-jm-set"),
}
V2_ELECTRONICS = (
    "switchcraft-short-toggle-3-way",
    "crl-blade-3-way",
    "oak-grigsby-blade-4-way-series",
)
V2_POTS = ("cts-450s-short-250k-pair", "cts-450s-long-500k-pair", "cts-450s-dpdt-250k-pair")
V2_JACKS = ("switchcraft-11-electrosocket", "switchcraft-11-vintage-tele-cup", "switchcraft-11-oval-plate")
V2_BRIDGES = ("gotoh-gtc101-chrome", "gotoh-510ts-fe1-chrome-42", "gotoh-ge103b-t-ge101z-t-chrome")

V2_FRETS = (
    "warmoth-fretwire-6230-nickel-silver",
    "warmoth-fretwire-6105-nickel-silver",
    "warmoth-fretwire-6150-nickel-silver",
)

V2_OPTIONS = {
    body: {
        "neck": V2_NECKS,
        "headstock": V2_TUNERS,
        "frets": V2_FRETS,
        "pickup": V2_PICKUPS[body],
        "electronics": V2_ELECTRONICS,
        "potentiometer": V2_POTS,
        "jack": V2_JACKS,
        "bridge": V2_BRIDGES,
    }
    for body in ASSEMBLY_V2_BODY_CODES
}


def _assembly_v2_rule(
    body: str,
    category: str,
    code: str,
    reason: AssemblyReason,
    requires_category: str | None = None,
    allowed_codes: Sequence[str] = (),
) -> AssemblyConstraint:
    return {
        "body_code": body,
        "category": category,
        "component_code": code,
        "requires_category": requires_category,
        "allowed_codes": list(allowed_codes),
        "reason_code": reason,
    }


_V2_DIRECT_SUPPORT: dict[str, tuple[AssemblyReason, dict[str, tuple[str, ...]]]] = {
    "bridge": ("bridge_rout", {
        STRAT_V2: (V2_BRIDGES[1],),
        TELE_V2: (V2_BRIDGES[0],),
        JAZZMASTER_V2: (V2_BRIDGES[2],),
    }),
    "jack": ("jack_mount", {
        STRAT_V2: (V2_JACKS[0],),
        TELE_V2: V2_JACKS[:2],
        JAZZMASTER_V2: (V2_JACKS[2],),
    }),
    "potentiometer": ("control_cavity", {
        STRAT_V2: (V2_POTS[0], V2_POTS[2]),
        TELE_V2: V2_POTS,
        JAZZMASTER_V2: (V2_POTS[0], V2_POTS[2]),
    }),
    "electronics": ("control_cavity", {
        STRAT_V2: V2_ELECTRONICS,
        TELE_V2: V2_ELECTRONICS,
        JAZZMASTER_V2: V2_ELECTRONICS[:2],
    }),
}

V2_CONSTRAINTS: tuple[AssemblyConstraint, ...] = (
    *(
        _assembly_v2_rule(body, category, code, reason)
        for category, (reason, support) in _V2_DIRECT_SUPPORT.items()
        for body, allowed in support.items()
        for code in V2_OPTIONS[body][category]
        if code not in allowed
    ),
    *(
        _assembly_v2_rule(body, "headstock", tuner, "neck_tuner_fit", "neck", (neck,))
        for body in ASSEMBLY_V2_BODY_CODES
        for tuner, neck in zip(V2_TUNERS, V2_NECKS, strict=True)
    ),
    *(
        _assembly_v2_rule(body, "electronics", V2_ELECTRONICS[2], "wiring", "pickup", (V2_PICKUPS[body][1],))
        for body in (STRAT_V2, TELE_V2)
    ),
)


def supports_body_directly(body_code: str, category: str, component_code: str) -> bool:

    options = V2_OPTIONS[body_code][category]
    _, support = _V2_DIRECT_SUPPORT.get(category, (None, {}))
    return component_code in support.get(body_code, options)


def assembly_options_payload() -> AssemblyOptions:
    return {
        "version": 2,
        "options_by_body": {
            body: {category: list(codes) for category, codes in stages.items()}
            for body, stages in V2_OPTIONS.items()
        },
        "constraints": deepcopy(list(V2_CONSTRAINTS)),
    }


def validate_assembly(
    body_code: str,
    selections: Mapping[str, str],
    rules: Sequence[AssemblyConstraint],
    *,
    complete: bool,
) -> AssemblyConflict | None:

    options = V2_OPTIONS.get(body_code)
    if options is None:
        return None

    for category, component_code in selections.items():
        if component_code not in options.get(category, ()):
            reason = "component_not_offered"
            if category == "pickup" and any(component_code in codes for codes in V2_PICKUPS.values()):
                reason = "pickup_rout"
            return AssemblyConflict(reason, (category,), component_code)

    for rule in rules:
        category = rule["category"]
        component_code = rule["component_code"]
        if rule["body_code"] != body_code or selections.get(category) != component_code:
            continue
        dependency = rule["requires_category"]
        if dependency is None:
            return AssemblyConflict(rule["reason_code"], (category,), component_code)
        if dependency in selections or complete:
            if selections.get(dependency) not in rule["allowed_codes"]:
                return AssemblyConflict(
                    rule["reason_code"], (category, dependency), component_code
                )

    if complete:
        missing = tuple(category for category in options if category not in selections)
        if missing:
            return AssemblyConflict("missing_required_categories", missing)
    return None


def enforce_assembly(body_code: str, selections: Mapping[str, str], *, complete: bool) -> None:
    conflict = validate_assembly(body_code, selections, V2_CONSTRAINTS, complete=complete)
    if conflict is None:
        return
    if conflict.reason_code == "missing_required_categories":
        raise CustomBuildSelectionError(
            code="custom_build_missing_required_categories",
            message="Required customizer categories are missing.",
            details={"categories": list(conflict.categories)},
        )
    raise ConflictError(
        {
            "resource": "custom_build",
            "body_code": body_code,
            "component_code": conflict.component_code,
            "reason_code": conflict.reason_code,
            "categories": list(conflict.categories),
        }
    )
