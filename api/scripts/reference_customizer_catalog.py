from __future__ import annotations

import re
from copy import deepcopy
from typing import Any

from app.modules.catalog.assembly_rules import (
    ASSEMBLY_V2_BODY_CODES as ASSEMBLY_V2_BODY_CODES,
)
from app.modules.catalog.assembly_rules import (
    JAZZMASTER_V2,
    STRAT_V2,
    TELE_V2,
    V2_BRIDGES,
    V2_CONSTRAINTS,
    V2_ELECTRONICS,
    V2_FRETS,
    V2_JACKS,
    V2_NECKS,
    V2_OPTIONS,
    V2_PICKUPS,
    V2_POTS,
    V2_TUNERS,
    assembly_options_payload,
    supports_body_directly,
)

STAGE_ORDER = (
    "neck",
    "headstock",
    "frets",
    "pickup",
    "electronics",
    "potentiometer",
    "jack",
    "bridge",
)

BODY_CODES = (
    "warmoth-strat-s14539-p90-gotoh101-sidejack",
    "warmoth-tele-pt9411-stratneck-gotoh101-sidejack",
    "warmoth-jazzmaster-jmp1596-gotoh101-sidejack",
)

FIXTURE_METADATA = {
    "classification": "SIMULATED_TEST_FIXTURE",
    "commercial_offer": False,
    "commercial_prices_or_stock_verified": False,
    "note": (
        "Synthetic values are generated only for offline validation. Obtain all sellable price and "
        "inventory values from the commerce system."
    ),
}

SOURCE_GROUPS = {
    "bodies": {
        "references": (
            "https://warmoth.com/s-14539-stratr-replacement-body",
            "https://warmoth.com/t-10257-teler-replacement-body",
            "https://warmoth.com/jmp-1596-jazzmasterr-guitar-body",
            "https://warmoth.com/pt-9411-teler-replacement-body",
        ),
        "mounting_sources": (
            "https://warmoth.com/guitar-neck-fit",
            "https://warmoth.com/guitar-pickup-routs",
            "https://warmoth.com/guitar-bridge-routs",
        ),
    },
    "necks": {
        "references": (
            "https://www.fender.com/products/roasted-maple-stratocaster-neck-21-narrow-tall-frets-95-c-shape",
            "https://www.fender.com/products/player-series-telecaster-neck-w-block-inlays-22-medium-jumbo-frets-maple",
            "https://www.fender.com/products/american-pro-ii-strat-neck-22-narrow-tall-frets-95-roasted-maple",
            "https://warmoth.com/guitar-necks/stratocaster",
        ),
        "mounting_sources": (
            "https://warmoth.com/guitar-neck-fit",
            "https://warmoth.com/guitar-neck-mounting-holes",
            "https://warmoth.com/guitar-neck-tuner-holes",
            "https://warmoth.com/guitar-neck-fret-numbers",
            "https://warmoth.com/guitar-neck-constructions",
        ),
    },
    "headstock": {
        "references": (
            "https://g-gotoh.com/product/sd91/",
            "https://g-gotoh.com/product/sg381/?lang=en",
            "https://g-gotoh.com/product/sg301/?lang=en",
            "https://g-gotoh.com/dl/files/Catalog-2021-En.pdf",
        ),
        "mounting_sources": ("https://warmoth.com/guitar-neck-tuner-holes",),
    },
    "frets": {
        "references": ("https://warmoth.com/guitar-neck-fret-options",),
    },
    "pickups": {
        "references": (
            "https://www.seymourduncan.com/blog/latest-updates/pickup-comparison-chart-2",
            "https://www.seymourduncan.com/images/dimensions/SSL1.pdf",
            "https://www.seymourduncan.com/images/dimensions/SP90-1.pdf",
        ),
        "local_references": ("referencias-arma-tu-guitarra/pastillas/plano-seymour-duncan-sh4.gif",),
        "mounting_sources": ("https://warmoth.com/guitar-pickup-routs",),
    },
    "electronics": {
        "references": (
            "https://www.stewmac.com/kits-and-projects/electronic-kits/wiring-kits/standard-wiring-kit-for-stratocaster/",
            "https://www.stewmac.com/electronics/components-and-parts/premium-wiring-kit-for-stratocaster",
            "https://www.stewmac.com/electronics/components-and-parts/golden-age-pre-wired-harness-for-stratocaster",
            "https://www.stewmac.com/kits-and-projects/electronic-kits/wiring-kits/standard-wiring-kit-for-telecaster/",
            "https://www.stewmac.com/shop-by-brand/golden-age/premium-wiring-kit-for-telecaster",
            "https://www.stewmac.com/kits-and-projects/electronic-kits/wiring-kits/premium-wiring-kit-for-telecaster-with-4-way-switch/",
            "https://www.stewmac.com/kits-and-projects/electronic-kits/wiring-kits/premium-wiring-kit-for-2-pickups-with-toggle-switch/",
            "https://www.stewmac.com/electronics/components-and-parts/wiring-kit-for-gibsonsupregsup-les-paulsupregsup-guitar",
        ),
    },
    "potentiometers": {
        "references": (
            "https://www.stewmac.com/electronics/components-and-parts/potentiometers/cts-control-pots/",
            "https://www.stewmac.com/electronics/components-and-parts/potentiometers/cts-push-pull-pots-dpdt/",
        ),
    },
    "jacks": {
        "references": (
            "https://www.stewmac.com/electronics/components-and-parts/jacks/switchcraft-output-jack/",
            "https://www.stewmac.com/parts-and-hardware/jack-plates/electrosocket-jack-mount",
            "https://www.stewmac.com/parts-and-hardware/jack-plates/oval-jack-plate",
        ),
    },
    "bridges": {
        "references": (
            "https://g-gotoh.com/product/gtc101/?lang=en",
            "https://g-gotoh.com/product/510t-fe1/?lang=en",
            "https://www.g-gotoh.com/dl/files/Cat2008.pdf",
        ),
        "mounting_sources": ("https://warmoth.com/guitar-bridge-routs",),
    },
}


def _evidence(profile: str, basis: str, *sources: str, note: str | None = None) -> dict[str, Any]:
    evidence: dict[str, Any] = {
        "profile": profile,
        "basis": basis,
        "sources": list(sources),
    }
    if note:
        evidence["note"] = note
    return evidence


_body_specs = (
    {
        "code": BODY_CODES[0],
        "name": (
            "Warmoth configurable Strat body S-14539 — Strat single-coil neck + P90 bridge, "
            "Gotoh 101 hardtail, side jack"
        ),
        "reference_sku": "S-14539",
        "mounting_profile": {
            "neck": "warmoth-vintage-modern-strat-heel-56mm-4bolt-25.5scale-22frets-gotoh-10mm",
            "headstock": "gotoh-sg381-inline6-10mm",
            "frets": "warmoth-configurable-fretwire-for-22f-neck",
            "pickup": "strat-single-coil-neck-plus-p90-soapbar-bridge",
            "electronics": "custom-two-pickup-toggle-control-template",
            "potentiometer": "cts-450s-3-8x32-split-shaft-control-hole-9-52mm",
            "jack": "electrosocket-7-8-inch-side-hole-switchcraft-3-8x32",
            "bridge": "gotoh-gtc101-hardtail",
        },
        "pickup_positions": {
            "neck": "strat-single-coil-neck",
            "bridge": "p90-soapbar-bridge",
        },
        "mounting_evidence": _evidence(
            "S-14539 configurable Strat body",
            "This configurable order uses a Strat single-coil neck rout and the documented P90 soapbar bridge rout; the middle position is omitted. It retains the Strat-shaped 56 mm neck pocket, Gotoh 101/102 hardtail interface, four-bolt mounting and 7/8-inch side jack. The pair and control layout are a proposed custom configuration, not a claim about the stock sample SKU.",
            "https://warmoth.com/s-14539-stratr-replacement-body",
            "https://warmoth.com/guitar-neck-fit",
            "https://warmoth.com/guitar-pickup-routs",
            note="Confirm the selected neck rout and two-pickup toggle control template with Warmoth before ordering.",
        ),
    },
    {
        "code": BODY_CODES[1],
        "name": (
            "Warmoth configurable Tele body PT-9411 — Strat single-coil neck + Tele single-coil bridge, "
            "custom Gotoh 101 hardtail"
        ),
        "reference_sku": "PT-9411",
        "mounting_profile": {
            "neck": "warmoth-vintage-modern-strat-heel-56mm-4bolt-25.5scale-22frets-gotoh-10mm",
            "headstock": "gotoh-sg381-inline6-10mm",
            "frets": "warmoth-configurable-fretwire-for-22f-neck",
            "pickup": "strat-single-coil-neck-plus-tele-single-coil-bridge",
            "electronics": "tele-2pot-3way-template",
            "potentiometer": "cts-450s-3-8x32-split-shaft-control-hole-9-52mm",
            "jack": "electrosocket-7-8-inch-side-hole-switchcraft-3-8x32",
            "bridge": "gotoh-gtc101-hardtail",
        },
        "pickup_positions": {
            "neck": "strat-single-coil-neck",
            "bridge": "tele-single-coil-bridge",
        },
        "mounting_evidence": _evidence(
            "PT-9411 custom Tele body variant",
            "PT-9411 is a Tele-shaped body whose documented sample configuration has a Strat neck pocket, Strat neck pickup rout, 7/8-inch side jack and four-bolt mounting. This selected configurable order specifies a Strat single-coil neck and Tele single-coil bridge rout; it is not the unmodified sample SKU. Its listed Hipshot bridge route is replaced by a custom Gotoh 101 route; Warmoth documents Gotoh 101 as a custom rout and requires the bridge to be supplied.",
            "https://warmoth.com/pt-9411-teler-replacement-body",
            "https://warmoth.com/guitar-bridge-routs",
            "https://warmoth.com/guitar-neck-fit",
            "https://warmoth.com/guitar-pickup-routs",
            note="The selected bridge pickup and custom bridge routs must be confirmed with Warmoth before ordering.",
        ),
    },
    {
        "code": BODY_CODES[2],
        "name": "Warmoth Jazzmaster body JMP-1596 — Jazzmaster pickup rout, custom Gotoh 101 hardtail, 7/8-inch side jack",
        "reference_sku": "JMP-1596",
        "mounting_profile": {
            "neck": "warmoth-vintage-modern-strat-heel-56mm-4bolt-25.5scale-22frets-gotoh-10mm",
            "headstock": "gotoh-sg381-inline6-10mm",
            "frets": "warmoth-configurable-fretwire-for-22f-neck",
            "pickup": "jazzmaster-single-coil-neck-plus-bridge",
            "electronics": "jazzmaster-custom-2pot-toggle-template",
            "potentiometer": "cts-450s-3-8x32-split-shaft-control-hole-9-52mm",
            "jack": "electrosocket-7-8-inch-side-hole-switchcraft-3-8x32",
            "bridge": "gotoh-gtc101-hardtail",
        },
        "pickup_positions": {
            "neck": "jazzmaster-single-coil-neck",
            "bridge": "jazzmaster-single-coil-bridge",
        },
        "mounting_evidence": _evidence(
            "JMP-1596 configurable Jazzmaster body",
            "The cited sample has standard Jazzmaster pickup routs and a Strat-shaped 56 mm four-bolt neck pocket. Its sample bridge route is a Jazzmaster tremolo; the selected GTC101 requires a custom Gotoh 101 hardtail route. The product configurator exposes pickup, jack and bridge routing; this code describes the custom order, not the unmodified JMP-1596 SKU.",
            "https://warmoth.com/jmp-1596-jazzmasterr-guitar-body",
            "https://warmoth.com/guitar-bridge-routs",
            "https://warmoth.com/guitar-pickup-routs",
            "https://warmoth.com/guitar-neck-fit",
            note="Custom body routs must be confirmed against the supplied GTC101 and the requested jack/control template before manufacture.",
        ),
    },
)

BODIES = tuple(
    {
        **record,
        "type": "body",
        "compatible_body_codes": [],
        "stage_requirements": {stage: "required" for stage in STAGE_ORDER},
    }
    for record in _body_specs
)

_neck_codes = (
    "warmoth-strat-neck-22-standard-thin",
    "warmoth-strat-neck-22-fatback",
    "warmoth-strat-neck-22-59-roundback",
)
_neck_source = "https://warmoth.com/guitar-necks/stratocaster"
_neck_mount_source = "https://warmoth.com/guitar-neck-fit"
_neck_mount_holes_source = "https://warmoth.com/guitar-neck-mounting-holes"
_neck_fret_number_source = "https://warmoth.com/guitar-neck-fret-numbers"
_neck_tuner_holes_source = "https://warmoth.com/guitar-neck-tuner-holes"

_components: list[dict[str, Any]] = []


def _component(
    code: str,
    name: str,
    component_type: str,
    body_codes: tuple[str, ...],
    evidence: dict[str, Any],
    **details: Any,
) -> dict[str, Any]:
    return {
        "code": code,
        "name": name,
        "type": component_type,
        "compatible_body_codes": list(body_codes),
        "mounting_evidence": evidence,
        **details,
    }


for code, profile in zip(
    _neck_codes,
    ("Standard Thin", "Fatback", "59 Roundback"),
    strict=True,
):
    _components.append(
        _component(
            code,
            f"Warmoth custom Strat neck — {profile}, 22 frets, Strat heel",
            "neck",
            BODY_CODES,
            _evidence(
                "warmoth-vintage-modern-strat-heel-56mm-4bolt-25.5scale-22frets-gotoh-10mm",
                "A made-to-order Warmoth Strat neck can select its profile, 22-fret count, fret wire/material and tuner-hole ream. All three choices use Vintage/Modern construction, the same Strat heel, standard four-bolt mount, 25.5-inch scale and 10.32 mm Gotoh/Grover ream. They are configurations of the Warmoth family, not three fixed Fender SKUs.",
                _neck_source,
                _neck_mount_source,
                _neck_mount_holes_source,
                _neck_fret_number_source,
                _neck_tuner_holes_source,
                "https://warmoth.com/guitar-neck-constructions",
            ),
            mechanical_profile="warmoth-vintage-modern-strat-heel-56mm-4bolt-25.5scale-22frets-gotoh-10mm",
            construction="Vintage/Modern",
            fret_count=22,
            fret_profile_configurable=True,
            tuner_hole_diameter_mm=10.32,
        )
    )

_headstock_codes = (
    "gotoh-sg381-inline6-chrome",
    "gotoh-sg381-inline6-gold",
    "gotoh-sg381-inline6-black-chrome",
)
for code, finish in zip(_headstock_codes, ("chrome", "gold", "black chrome"), strict=True):
    _components.append(
        _component(
            code,
            f"Gotoh SG381 six-in-line tuners — {finish}",
            "headstock",
            BODY_CODES,
            _evidence(
                "gotoh-sg381-inline6-10mm",
                "SG381 supports an inline-six array and finish variants C/GG/B/CK. The selected Warmoth neck configuration uses the 10.32 mm ream Warmoth lists for Gotoh SG381. Finish changes do not change the mounting pattern.",
                "https://g-gotoh.com/product/sg381/?lang=en",
                _neck_tuner_holes_source,
            ),
            mechanical_profile="gotoh-sg381-inline6-10mm",
            array="inline-6",
            finish=finish,
        )
    )

_fret_specs = (
    (V2_FRETS[0], "Warmoth 6230 Vintage Small nickel/silver", "6230", 2.03, 0.94),
    (V2_FRETS[1], "Warmoth 6105 Medium Jumbo Narrow nickel/silver", "6105", 2.41, 1.19),
    (V2_FRETS[2], "Warmoth 6150 Medium Jumbo Wide nickel/silver", "6150", 2.64, 1.19),
)
for code, name, profile, width_mm, crown_height_mm in _fret_specs:
    _components.append(
        _component(
            code,
            name,
            "frets",
            BODY_CODES,
            _evidence(
                "warmoth-configurable-fretwire-for-22f-neck",
                "Warmoth offers 6230, 6105 and 6150 as fret-wire choices for custom necks. The neck fixes the fret count at 22; the selected record changes the fret-wire profile only.",
                "https://warmoth.com/guitar-neck-fret-options",
                _neck_fret_number_source,
            ),
            mechanical_profile="warmoth-configurable-fretwire-for-22f-neck",
            fretwire_profile=profile,
            crown_width_mm=width_mm,
            crown_height_mm=crown_height_mm,
        )
    )

_pickup_sets = {
    BODY_CODES[0]: (
        (
            "seymour-duncan-pair-ssl-1-sp90-1",
            "Custom Seymour Duncan pair — SSL-1 Strat neck + SP90-1 P90 bridge",
            {
                "neck": ("SSL-1", "strat-single-coil-neck"),
                "bridge": ("SP90-1", "p90-soapbar-bridge"),
            },
        ),
        (
            "seymour-duncan-pair-ssl-2-sp90-2",
            "Custom Seymour Duncan pair — SSL-2 Strat neck + SP90-2 P90 bridge",
            {
                "neck": ("SSL-2", "strat-single-coil-neck"),
                "bridge": ("SP90-2", "p90-soapbar-bridge"),
            },
        ),
        (
            "seymour-duncan-pair-ssl-3-sp90-3",
            "Custom Seymour Duncan pair — SSL-3 Strat neck + SP90-3 P90 bridge",
            {
                "neck": ("SSL-3", "strat-single-coil-neck"),
                "bridge": ("SP90-3", "p90-soapbar-bridge"),
            },
        ),
    ),
    BODY_CODES[1]: (
        (
            "seymour-duncan-pair-ssl-1-stl-1",
            "Custom Seymour Duncan pair — SSL-1 Strat neck + STL-1 Tele bridge",
            {
                "neck": ("SSL-1", "strat-single-coil-neck"),
                "bridge": ("STL-1", "tele-single-coil-bridge"),
            },
        ),
        (
            "seymour-duncan-pair-ssl-2-stl-2",
            "Custom Seymour Duncan pair — SSL-2 Strat neck + STL-2 Tele bridge",
            {
                "neck": ("SSL-2", "strat-single-coil-neck"),
                "bridge": ("STL-2", "tele-single-coil-bridge"),
            },
        ),
        (
            "seymour-duncan-pair-ssl-3-stl-3",
            "Custom Seymour Duncan pair — SSL-3 Strat neck + STL-3 Tele bridge",
            {
                "neck": ("SSL-3", "strat-single-coil-neck"),
                "bridge": ("STL-3", "tele-single-coil-bridge"),
            },
        ),
    ),
    BODY_CODES[2]: (
        (
            "seymour-duncan-pair-sjm-1-neck-bridge",
            "Custom Seymour Duncan pair — SJM-1 Jazzmaster neck + bridge",
            {
                "neck": ("SJM-1", "jazzmaster-single-coil-neck"),
                "bridge": ("SJM-1", "jazzmaster-single-coil-bridge"),
            },
        ),
        (
            "seymour-duncan-pair-sjm-2-neck-bridge",
            "Custom Seymour Duncan pair — SJM-2 Jazzmaster neck + bridge",
            {
                "neck": ("SJM-2", "jazzmaster-single-coil-neck"),
                "bridge": ("SJM-2", "jazzmaster-single-coil-bridge"),
            },
        ),
        (
            "seymour-duncan-pair-sjm-3-neck-bridge",
            "Custom Seymour Duncan pair — SJM-3 Jazzmaster neck + bridge",
            {
                "neck": ("SJM-3", "jazzmaster-single-coil-neck"),
                "bridge": ("SJM-3", "jazzmaster-single-coil-bridge"),
            },
        ),
    ),
}
_pickup_source = "https://www.seymourduncan.com/blog/latest-updates/pickup-comparison-chart-2"
for body_code, options in _pickup_sets.items():
    for code, name, positions in options:
        body = next(item for item in _body_specs if item["code"] == body_code)
        pickup_profiles = {position: body["pickup_positions"][position] for position in positions}
        if any(positions[position][1] != profile for position, profile in pickup_profiles.items()):
            raise ValueError(f"Internal pickup set does not match {body_code} mounting positions.")
        _components.append(
            _component(
                code,
                name,
                "pickup",
                (body_code,),
                _evidence(
                    body["mounting_profile"]["pickup"],
                    "This is a configurable pair of two individually listed Seymour Duncan models, one fixed at the neck and one at the bridge. Each position uses the body-specific rout profile; the manufacturer does not list this exact pair as a bundled SKU.",
                    _pickup_source,
                    "https://warmoth.com/guitar-pickup-routs",
                    note="Pickup positions and housings are fixed by the selected body configuration; confirm any custom rout before manufacture.",
                ),
                mechanical_profile=body["mounting_profile"]["pickup"],
                pickup_count=len(positions),
                pickup_positions={
                    position: {"manufacturer_model": model, "mounting_profile": profile}
                    for position, (model, profile) in positions.items()
                },
                selection_scope="custom-pair-of-individually-listed-pickups",
            )
        )

_two_pickup_toggle_source = "https://www.stewmac.com/kits-and-projects/electronic-kits/wiring-kits/premium-wiring-kit-for-2-pickups-with-toggle-switch/"
_golden_age_tele_source = "https://www.stewmac.com/electronics/components-and-parts/golden-age-pre-wired-harness-for-telecaster"
_electronics_options = {
    BODY_CODES[0]: (
        (
            "stewmac-2pickup-toggle-wiring-022uf",
            "Custom 2-pickup toggle wiring — 0.022 uF capacitor",
            "custom-two-pickup-toggle-control-template",
            (_two_pickup_toggle_source,),
            "Custom two-pickup neck/bridge wiring and control template; the cited kit is a topology reference, not a bundled product or drop-in fit.",
        ),
        (
            "stewmac-2pickup-toggle-wiring-047uf",
            "Custom 2-pickup toggle wiring — 0.047 uF capacitor",
            "custom-two-pickup-toggle-control-template",
            (_two_pickup_toggle_source, _golden_age_tele_source),
            "The toggle kit supports the two-pickup circuit layout; the Tele harness is cited only for its configurable 0.047 uF capacitor value, not as a compatible harness.",
        ),
        (
            "stewmac-2pickup-toggle-wiring-047uf-001uf",
            "Custom 2-pickup toggle wiring — 0.047 uF plus 0.001 uF option",
            "custom-two-pickup-toggle-control-template",
            (_two_pickup_toggle_source, _golden_age_tele_source),
            "The toggle kit supports the two-pickup circuit layout; the Tele harness is cited only for its configurable capacitor values, not as a compatible harness.",
        ),
    ),
    BODY_CODES[1]: (
        (
            "stewmac-tele-wiring-3way-047uf",
            "Tele 2-pickup/3-way wiring configuration — 0.047 uF tone capacitor",
            "tele-2pot-3way-template",
            ("https://www.stewmac.com/shop-by-brand/golden-age/premium-wiring-kit-for-telecaster",),
            "Two-pickup neck/bridge circuit; the record describes wiring only and does not include the separately selected pickups, pots or jack.",
        ),
        (
            "stewmac-tele-wiring-3way-047uf-001uf",
            "Tele 2-pickup/3-way wiring configuration — 0.047 uF plus 0.001 uF",
            "tele-2pot-3way-template",
            (_golden_age_tele_source,),
            "Two-pickup neck/bridge circuit; the source supports the capacitor configuration but is not treated as part of a sellable bundle.",
        ),
        (
            "stewmac-tele-wiring-3way-047uf-001uf-custom",
            "Tele 2-pickup/3-way wiring configuration — configurable capacitor values",
            "tele-2pot-3way-template",
            (_golden_age_tele_source,),
            "Two-pickup neck/bridge circuit; the source supports configurable capacitor values but this record is a wiring configuration, not the harness SKU.",
        ),
    ),
    BODY_CODES[2]: (
        (
            "stewmac-jazzmaster-toggle-wiring-022uf",
            "Jazzmaster 2-pickup/2-control toggle wiring configuration — 0.022 uF",
            "jazzmaster-custom-2pot-toggle-template",
            (_two_pickup_toggle_source,),
            "The generic two-pickup toggle kit is the circuit-layout reference; a custom Jazzmaster pickguard/control template is required.",
        ),
        (
            "stewmac-jazzmaster-toggle-wiring-047uf",
            "Jazzmaster 2-pickup/2-control toggle wiring configuration — 0.047 uF",
            "jazzmaster-custom-2pot-toggle-template",
            (_two_pickup_toggle_source, _golden_age_tele_source),
            "The generic kit supports the two-pickup toggle layout. The Tele harness is cited only for the configurable 0.047 uF capacitor value, not as compatible Jazzmaster hardware.",
        ),
        (
            "stewmac-jazzmaster-toggle-wiring-047uf-001uf",
            "Jazzmaster 2-pickup/2-control toggle wiring configuration — 0.047 uF plus 0.001 uF",
            "jazzmaster-custom-2pot-toggle-template",
            (_two_pickup_toggle_source, _golden_age_tele_source),
            "The generic kit supports the two-pickup toggle layout. The Tele harness is cited only for its configurable capacitor values, not as compatible Jazzmaster hardware.",
        ),
    ),
}
for body_code, options in _electronics_options.items():
    for code, name, profile, sources, note in options:
        _components.append(
            _component(
                code,
                name,
                "electronics",
                (body_code,),
                _evidence(
                    profile,
                    "This record represents a two-pickup neck/bridge wiring configuration only. Pots, pickups, jack and control template are separate catalog stages; StewMac sources establish a circuit layout or configurable capacitor value, not a commercial bundle or confirmed drop-in body SKU.",
                    *sources,
                    note=note,
                ),
                mechanical_profile=profile,
                selection_scope="wiring-configuration-only",
                pickup_count=2,
                pickup_positions=("neck", "bridge"),
            )
        )

_pot_options = (
    ("cts-450s-250k-split", "CTS 450S 250K fine-knurled split-shaft control pot", "250K", "short"),
    ("cts-450s-500k-split", "CTS 450S 500K fine-knurled split-shaft control pot", "500K", "short"),
    ("cts-450s-500k-long-split", "CTS 450S 500K fine-knurled long split-shaft control pot", "500K", "long"),
)
for code, name, resistance, shaft_length in _pot_options:
    _components.append(
        _component(
            code,
            name,
            "potentiometer",
            BODY_CODES,
            _evidence(
                "cts-450s-3-8x32-split-shaft-control-hole-9-52mm",
                "The three CTS 450S options share a 3/8 x 32 mounting thread and 9.52 mm control-hole requirement. The body control template is sized for the long shaft; the standard-length variants use the same hole and can be height-adjusted with the included nuts and washers.",
                "https://www.stewmac.com/electronics/components-and-parts/potentiometers/cts-control-pots/",
            ),
            mechanical_profile="cts-450s-3-8x32-split-shaft-control-hole-9-52mm",
            resistance=f"{resistance} ohm",
            shaft_length=shaft_length,
        )
    )

_jack_options = (
    ("jack-electrosocket-switchcraft-chrome", "Electrosocket + Switchcraft mono jack — chrome", "4284"),
    ("jack-electrosocket-switchcraft-black", "Electrosocket + Switchcraft mono jack — black", "4284-B"),
    ("jack-electrosocket-switchcraft-gold", "Electrosocket + Switchcraft mono jack — gold", "4284-G"),
)
for code, name, stewmac_item in _jack_options:
    _components.append(
        _component(
            code,
            name,
            "jack",
            BODY_CODES,
            _evidence(
                "electrosocket-7-8-inch-side-hole-switchcraft-3-8x32",
                "The Electrosocket variant accepts a standard Switchcraft 1/4-inch mono jack and fits a 7/8-inch body-side hole. Finish variants share the same mounting geometry.",
                "https://www.stewmac.com/parts-and-hardware/jack-plates/electrosocket-jack-mount",
                "https://www.stewmac.com/electronics/components-and-parts/jacks/switchcraft-output-jack/",
            ),
            mechanical_profile="electrosocket-7-8-inch-side-hole-switchcraft-3-8x32",
            supplier_variant=stewmac_item,
        )
    )

_bridge_options = (
    (V2_BRIDGES[0], "Gotoh GTC101 brass-saddle hardtail bridge — chrome", "C"),
    ("gotoh-gtc101-gold", "Gotoh GTC101 brass-saddle hardtail bridge — gold", "GG"),
    ("gotoh-gtc101-black-chrome", "Gotoh GTC101 brass-saddle hardtail bridge — black chrome", "B"),
)
for code, name, finish in _bridge_options:
    _components.append(
        _component(
            code,
            name,
            "bridge",
            BODY_CODES,
            _evidence(
                "gotoh-gtc101-hardtail",
                "GTC101 is a fixed hardtail model with 10.5 mm string spacing and finish variants C/GG/B/CK. Finish does not change the mounting geometry. S-14539 already lists Gotoh 101/102; PT-9411 and JMP-1596 require the documented custom Gotoh 101 rout and the bridge supplied to Warmoth.",
                "https://g-gotoh.com/product/gtc101/?lang=en",
                "https://warmoth.com/s-14539-stratr-replacement-body",
                "https://warmoth.com/guitar-bridge-routs",
            ),
            mechanical_profile="gotoh-gtc101-hardtail",
            finish_code=finish,
            string_spacing_mm=10.5,
        )
    )

COMPONENTS = tuple(_components)

STAGE_MATRIX = {
    BODY_CODES[0]: {
        "neck": _neck_codes,
        "headstock": _headstock_codes,
        "frets": tuple(spec[0] for spec in _fret_specs),
        "pickup": tuple(record[0] for record in _pickup_sets[BODY_CODES[0]]),
        "electronics": tuple(record[0] for record in _electronics_options[BODY_CODES[0]]),
        "potentiometer": tuple(option[0] for option in _pot_options),
        "jack": tuple(option[0] for option in _jack_options),
        "bridge": tuple(option[0] for option in _bridge_options),
    },
    BODY_CODES[1]: {
        "neck": _neck_codes,
        "headstock": _headstock_codes,
        "frets": tuple(spec[0] for spec in _fret_specs),
        "pickup": tuple(record[0] for record in _pickup_sets[BODY_CODES[1]]),
        "electronics": tuple(record[0] for record in _electronics_options[BODY_CODES[1]]),
        "potentiometer": tuple(option[0] for option in _pot_options),
        "jack": tuple(option[0] for option in _jack_options),
        "bridge": tuple(option[0] for option in _bridge_options),
    },
    BODY_CODES[2]: {
        "neck": _neck_codes,
        "headstock": _headstock_codes,
        "frets": tuple(spec[0] for spec in _fret_specs),
        "pickup": tuple(record[0] for record in _pickup_sets[BODY_CODES[2]]),
        "electronics": tuple(record[0] for record in _electronics_options[BODY_CODES[2]]),
        "potentiometer": tuple(option[0] for option in _pot_options),
        "jack": tuple(option[0] for option in _jack_options),
        "bridge": tuple(option[0] for option in _bridge_options),
    },
}

REFERENCE_ONLY_RECORDS = (
    {
        "code": "reference-warmoth-tele-t10257-default-pocket",
        "name": "Warmoth Tele body T-10257 reference configuration",
        "type": "body",
        "compatible_body_codes": [],
        "mounting_evidence": _evidence(
            "tele-heel-pocket",
            "The reference configuration uses a Tele-shaped pocket. It is replaced for this matrix by Tele silhouette PT-9411, whose cited sample has a Strat pocket for the shared Warmoth Strat neck options.",
            "https://warmoth.com/t-10257-teler-replacement-body",
            "https://warmoth.com/pt-9411-teler-replacement-body",
        ),
        "exclusion_reason": "Replaced because this proposal standardizes on the documented Strat heel and neck pocket across all three bodies.",
    },
    {
        "code": "reference-fender-roasted-strat-21",
        "name": "Fender Roasted Maple Stratocaster neck, 21 frets",
        "type": "neck",
        "compatible_body_codes": [],
        "mounting_evidence": _evidence(
            "fender-prefretted-neck-fixed-profile",
            "The sample is a prefretted 21-fret Fender neck. Its installed fret profile and fret count are fixed; retaining it alongside independently selectable wire profiles would permit combinations the body-only contract cannot validate.",
            "https://www.fender.com/products/roasted-maple-stratocaster-neck-21-narrow-tall-frets-95-c-shape",
        ),
        "exclusion_reason": "Reference only; replaced by configurable Warmoth necks with a shared 22-fret count and selectable fretwire.",
    },
    {
        "code": "reference-fender-player-tele-22",
        "name": "Fender Player Series Telecaster neck, 22 frets",
        "type": "neck",
        "compatible_body_codes": [],
        "mounting_evidence": _evidence(
            "fender-prefretted-tele-neck-fixed-profile",
            "The sample is a prefretted Tele neck. Its squared Tele heel is not a fit for the shared Strat-shaped pocket; its installed fret count/profile also cannot follow the independent fret-wire selection.",
            "https://www.fender.com/products/player-series-telecaster-neck-w-block-inlays-22-medium-jumbo-frets-maple",
            "https://warmoth.com/guitar-neck-fit",
        ),
        "exclusion_reason": "Reference only; both the heel shape and fixed fret details conflict with the selected common profile.",
    },
    {
        "code": "reference-fender-pro-ii-strat-22",
        "name": "Fender American Pro II Stratocaster neck, 22 frets",
        "type": "neck",
        "compatible_body_codes": [],
        "mounting_evidence": _evidence(
            "fender-prefretted-neck-fixed-profile",
            "The sample is a prefretted 22-fret neck with Fender-specific fretwire. It is retained as a reference but not mixed with independent fretwire profile choices.",
            "https://www.fender.com/products/american-pro-ii-strat-neck-22-narrow-tall-frets-95-roasted-maple",
        ),
        "exclusion_reason": "Reference only; the body-only catalog relationship cannot require its fixed fret profile.",
    },
    {
        "code": "reference-gotoh-sd91-8-8mm",
        "name": "Gotoh SD91 inline tuner reference, 8.8 mm mounting family",
        "type": "headstock",
        "compatible_body_codes": [],
        "mounting_evidence": _evidence(
            "vintage-inline-6-8-8mm",
            "The reference drawing uses an 8.8 mm mounting family; the selected neck options use Warmoth's 10.32 mm Gotoh/Grover ream.",
            "https://g-gotoh.com/product/sd91/",
            "https://warmoth.com/guitar-neck-tuner-holes",
        ),
        "exclusion_reason": "Not selected because the mounting bore differs from the common 10.32 mm neck ream.",
    },
    {
        "code": "reference-gotoh-sg301-three-plus-three",
        "name": "Gotoh SG301 3+3 tuner reference",
        "type": "headstock",
        "compatible_body_codes": [],
        "mounting_evidence": _evidence(
            "gotoh-sg301-3plus3",
            "Gotoh documents SG301 with a 3+3 array and warns it is not suitable for 6-in-line due to size issues.",
            "https://g-gotoh.com/product/sg301/?lang=en",
        ),
        "exclusion_reason": "Wrong tuner array and headstock clearance for the selected inline-six headstock.",
    },
    {
        "code": "reference-seymour-duncan-sh4-jb-humbucker",
        "name": "Seymour Duncan SH-4 JB full-size humbucker reference",
        "type": "pickup",
        "compatible_body_codes": [],
        "mounting_evidence": _evidence(
            "full-size-humbucker",
            "A full-size humbucker requires a humbucker rout; none of the three selected body profiles uses that shape at its selectable pickup position.",
            "https://www.seymourduncan.com/blog/latest-updates/pickup-comparison-chart-2",
            "referencias-arma-tu-guitarra/pastillas/plano-seymour-duncan-sh4.gif",
            "https://warmoth.com/guitar-pickup-routs",
        ),
        "exclusion_reason": "Kept as a source reference only; excluded from all three body matrices because the routed pickup shapes differ.",
    },
    {
        "code": "reference-cts-push-pull-dpdt",
        "name": "CTS push-pull DPDT potentiometer reference",
        "type": "potentiometer",
        "compatible_body_codes": [],
        "mounting_evidence": _evidence(
            "cts-push-pull-extra-switch-clearance-unverified",
            "The source adds a DPDT switch behind the pot. The selected body profiles do not specify a verified depth/clearance for that added mechanism.",
            "https://www.stewmac.com/electronics/components-and-parts/potentiometers/cts-push-pull-pots-dpdt/",
        ),
        "exclusion_reason": "Reference only until the selected body control cavity is dimensioned for the push-pull switch.",
    },
    {
        "code": "reference-gotoh-oval-jack-plate",
        "name": "Gotoh oval output jack plate reference",
        "type": "jack",
        "compatible_body_codes": [],
        "mounting_evidence": _evidence(
            "gotoh-oval-plate-36-51mm-screw-spacing",
            "The cited oval plate uses a separate two-screw surface mount pattern; the selected body codes instead specify an Electrosocket in a 7/8-inch side hole.",
            "https://www.stewmac.com/parts-and-hardware/jack-plates/oval-jack-plate",
        ),
        "exclusion_reason": "Different jack mounting system from the shared Electrosocket side-hole profile.",
    },
    {
        "code": "reference-gotoh-510t-fe1-two-point-tremolo",
        "name": "Gotoh 510T-FE1 two-point tremolo reference",
        "type": "bridge",
        "compatible_body_codes": [],
        "mounting_evidence": _evidence(
            "gotoh-510t-fe1-two-point-stud-tremolo",
            "The 510T-FE1 is a two-point tremolo with stud mounting and a spring cavity; selected body profiles use a fixed Gotoh 101 hardtail route.",
            "https://g-gotoh.com/product/510t-fe1/?lang=en",
            "https://warmoth.com/guitar-bridge-routs",
        ),
        "exclusion_reason": "Its two-point tremolo rout and spring cavity do not match the selected hardtail profile.",
    },
    {
        "code": "reference-gotoh-ge103b-t-tom-bridge",
        "name": "Gotoh GE103B-T Tune-o-matic bridge reference",
        "type": "bridge",
        "compatible_body_codes": [],
        "mounting_evidence": _evidence(
            "gotoh-ge103b-t-stud-mounted-tom",
            "The reference is a Tune-o-matic bridge that requires its matching body studs/geometry and neck-angle setup, unlike the selected Gotoh 101 fixed hardtail rout.",
            "https://www.g-gotoh.com/dl/files/Cat2008.pdf",
            "https://warmoth.com/guitar-bridge-routs",
        ),
        "exclusion_reason": "Different stud-mounted bridge family and geometry from the selected hardtail route.",
    },
)


def _fixture_values(record_index: int) -> dict[str, Any]:
    return {
        "classification": "SIMULATED_TEST_FIXTURE",
        "simulated_sale_price_clp": 10_000 + record_index * 1_250,
        "simulated_stock_units": record_index % 5 + 1,
    }


def catalog_fixture() -> dict[str, Any]:

    bodies = deepcopy(BODIES)
    components = deepcopy(COMPONENTS)
    for index, record in enumerate((*bodies, *components), start=1):
        record["test_fixture_values"] = _fixture_values(index)
    return {
        "metadata": deepcopy(FIXTURE_METADATA),
        "stage_order": list(STAGE_ORDER),
        "bodies": bodies,
        "components": components,
        "stage_matrix": deepcopy(STAGE_MATRIX),
        "reference_only_records": deepcopy(REFERENCE_ONLY_RECORDS),
        "source_groups": deepcopy(SOURCE_GROUPS),
    }


def validate_pickup_mounting_compatibility(
    body: dict[str, Any], pickup: dict[str, Any]
) -> None:

    expected_positions = body.get("pickup_positions")
    actual_positions = pickup.get("pickup_positions")
    if not isinstance(expected_positions, dict) or not expected_positions:
        raise ValueError(f"{body.get('code')} must declare pickup positions and mounting profiles.")
    if pickup.get("pickup_count") != len(expected_positions):
        raise ValueError(
            f"{pickup.get('code')} has pickup count {pickup.get('pickup_count')!r}; "
            f"{body.get('code')} requires {len(expected_positions)}."
        )
    if not isinstance(actual_positions, dict) or set(actual_positions) != set(expected_positions):
        raise ValueError(
            f"{pickup.get('code')} pickup positions must be exactly {sorted(expected_positions)}."
        )
    for position, expected_profile in expected_positions.items():
        actual = actual_positions[position]
        if not isinstance(actual, dict) or actual.get("mounting_profile") != expected_profile:
            actual_profile = actual.get("mounting_profile") if isinstance(actual, dict) else None
            raise ValueError(
                f"{pickup.get('code')} {position} pickup profile {actual_profile!r} "
                f"does not match body route {expected_profile!r}."
            )
        if not actual.get("manufacturer_model"):
            raise ValueError(f"{pickup.get('code')} {position} pickup needs a manufacturer model.")
    expected_set_profile = body["mounting_profile"]["pickup"]
    if pickup.get("mounting_evidence", {}).get("profile") != expected_set_profile:
        raise ValueError(f"{pickup.get('code')} pickup-set profile does not match {body.get('code')}.")


def validate_pickup_electronics_compatibility(pickup: dict[str, Any], circuit: dict[str, Any]) -> None:

    if pickup.get("pickup_count") != circuit.get("pickup_count"):
        raise ValueError(
            f"{circuit.get('code')} pickup count {circuit.get('pickup_count')!r} "
            f"does not match {pickup.get('code')} count {pickup.get('pickup_count')!r}."
        )
    pickup_positions = tuple(pickup.get("pickup_positions", {}))
    circuit_positions = tuple(circuit.get("pickup_positions", ()))
    if circuit_positions != pickup_positions:
        raise ValueError(
            f"{circuit.get('code')} pickup positions {circuit_positions!r} "
            f"do not match {pickup.get('code')} positions {pickup_positions!r}."
        )


def validate_reference_catalog() -> dict[str, Any]:

    fixture = catalog_fixture()
    bodies = {record["code"]: record for record in fixture["bodies"]}
    components = {record["code"]: record for record in fixture["components"]}
    references = {record["code"]: record for record in fixture["reference_only_records"]}
    code_pattern = re.compile(r"^[a-z0-9]+(?:-[a-z0-9]+)*$")

    if fixture["metadata"]["classification"] != "SIMULATED_TEST_FIXTURE":
        raise ValueError("The catalog fixture must identify itself as simulated test data.")
    if fixture["metadata"]["commercial_offer"] or fixture["metadata"]["commercial_prices_or_stock_verified"]:
        raise ValueError("Simulated values must never be represented as a commercial offer.")
    if len(bodies) != 3 or set(bodies) != set(BODY_CODES):
        raise ValueError("Exactly the three reviewed Warmoth body configurations are required.")
    if set(fixture["stage_matrix"]) != set(bodies):
        raise ValueError("Every selected body must have one stage matrix entry.")
    if set(fixture["source_groups"]) != {
        "bodies",
        "necks",
        "headstock",
        "frets",
        "pickups",
        "electronics",
        "potentiometers",
        "jacks",
        "bridges",
    }:
        raise ValueError("All nine LEEME reference groups must remain traceable.")

    all_records = (*fixture["bodies"], *fixture["components"], *fixture["reference_only_records"])
    all_codes = [record["code"] for record in all_records]
    if len(set(all_codes)) != len(all_codes):
        raise ValueError("Catalog and reference-only codes must be unique.")
    for record in all_records:
        if not code_pattern.fullmatch(record["code"]) or record["code"].startswith("dev-"):
            raise ValueError(f"Invalid or development-prefixed stable code: {record['code']!r}.")
        if "development" in record["name"].casefold():
            raise ValueError(f"Visible name contains Development: {record['name']!r}.")

    if not components:
        raise ValueError("The selectable component catalog cannot be empty.")
    for body_code, body in bodies.items():
        options_by_stage = fixture["stage_matrix"][body_code]
        applicable = {
            stage for stage, requirement in body["stage_requirements"].items() if requirement != "not_applicable"
        }
        if applicable != set(options_by_stage):
            raise ValueError(f"Stage requirements and options differ for {body_code}.")
        for stage in applicable:
            codes = options_by_stage[stage]
            if len(codes) != 3 or len(set(codes)) != 3:
                raise ValueError(f"{body_code}/{stage} must have exactly three distinct choices.")
            for code in codes:
                item = components.get(code)
                if item is None:
                    raise ValueError(f"{body_code}/{stage} references missing component {code}.")
                if item["type"] != stage:
                    raise ValueError(f"{code} has type {item['type']!r}, expected {stage!r}.")
                if body_code not in item["compatible_body_codes"]:
                    raise ValueError(f"{code} does not declare compatibility with {body_code}.")
                if item["mounting_evidence"]["profile"] != body["mounting_profile"][stage]:
                    raise ValueError(f"{code} uses a different mount profile than {body_code}/{stage}.")

        necks = [components[code] for code in options_by_stage["neck"]]
        if {neck["fret_count"] for neck in necks} != {22}:
            raise ValueError(f"Neck fret count must be common within {body_code}.")
        if {neck["mechanical_profile"] for neck in necks} != {
            "warmoth-vintage-modern-strat-heel-56mm-4bolt-25.5scale-22frets-gotoh-10mm"
        }:
            raise ValueError(f"Neck options must share a mounting profile within {body_code}.")
        if not all(neck["fret_profile_configurable"] for neck in necks):
            raise ValueError(f"All neck choices must allow the independently selected fret wire in {body_code}.")

        pickup_options = [components[code] for code in options_by_stage["pickup"]]
        electronics_options = [components[code] for code in options_by_stage["electronics"]]
        for pickup in pickup_options:
            validate_pickup_mounting_compatibility(body, pickup)
        for circuit in electronics_options:
            if tuple(circuit.get("pickup_positions", ())) != tuple(body["pickup_positions"]):
                raise ValueError(f"{circuit['code']} pickup positions do not match {body_code} routes.")
            for pickup in pickup_options:
                validate_pickup_electronics_compatibility(pickup, circuit)

    for code in ("reference-gotoh-510t-fe1-two-point-tremolo", "reference-gotoh-sg301-three-plus-three"):
        item = references[code]
        if item["compatible_body_codes"]:
            raise ValueError(f"Known incompatible reference {code} must not be selectable.")
        if any(code in matrix[stage] for matrix in fixture["stage_matrix"].values() for stage in matrix):
            raise ValueError(f"Known incompatible reference {code} leaked into the matrix.")

    for record in (*fixture["bodies"], *fixture["components"]):
        values = record["test_fixture_values"]
        if values["classification"] != "SIMULATED_TEST_FIXTURE":
            raise ValueError(f"Test values are not labeled as simulated for {record['code']}.")
        if "sale_price" in record or "stock" in record:
            raise ValueError(f"Commercial-looking price/stock fields are forbidden on {record['code']}.")

    return {
        "status": "valid",
        "fixture_classification": fixture["metadata"]["classification"],
        "body_count": len(bodies),
        "stage_count_per_body": len(STAGE_ORDER),
        "choice_count_per_stage": 3,
        "component_count": len(components),
        "reference_only_count": len(references),
    }


_V2_BRIDGE_ROUTES = "https://warmoth.com/guitar-bridge-routs"
_V2_PICKUP_ROUTES = "https://warmoth.com/guitar-pickup-routs"
_V2_JACK_ROUTES = "https://warmoth.com/guitar-jack-routs"
_V2_GOTOH_CATALOG = "https://g-gotoh.com/global/wp-content/uploads/2024/01/GOTOH-2024-01-En-Fix.pdf"
_V2_GTC101 = "https://g-gotoh.com/product/gtc101/?lang=en"
_V2_TREMOLO = "https://g-gotoh.com/images/pdf/510TS-FE1-Dim.pdf"
_V2_TOM = "https://g-gotoh.com/product/ge103b-t/?lang=en"
_V2_TAILPIECE = "https://g-gotoh.com/product/ge101z-t/?lang=en"
_V2_TAILPIECE_LAYOUT = "https://warmoth.com/media/skin/images/PDFs/bridges/Gotoh_TuneOMatic_Tailpiece_Diagram.pdf"
_V2_TOM_LAYOUT = "https://warmoth.com/media/skin/images/PDFs/bridges/Gotoh_TuneOMatic_StudBridge_Diagram.pdf"
_V2_STL1_DRAWING = "https://www.seymourduncan.com/wp-content/uploads/2019/08/Tele-Lead-Staggered-STL-1.pdf"
_V2_JACK_MONO = "https://www.stewmac.com/electronics/components-and-parts/jacks/switchcraft-output-jack/"
_V2_CTS_POTS = "https://www.stewmac.com/electronics/components-and-parts/potentiometers/cts-control-pots/"
_V2_CTS_ROTARY_FAMILY = "https://www.ctscorp.com/Files/DataSheets/Potentiometers/Potentiometer-450G-datasheet.pdf"
_V2_CTS_PUSH_PULL_FAMILY = "https://www.ctscorp.com/Files/DataSheets/Potentiometers/Potentiometer-18VRG-datasheet.pdf"
_V2_CTS_DPDT_WIRING = (
    "https://www.stewmac.com/video-and-ideas/online-resources/learn-about-guitar-pickups-and-electronics-and-wiring/"
    "wiring-the-cts-dpdt-push-pull-pot/"
)


def _assembly_v2_body(code, name, shape, bridge, jack, pickups, control_depth_mm, *sources):
    return {
        "code": code,
        "name": name,
        "type": "body",
        "body_shape": shape,
        "compatible_body_codes": [],
        "stage_requirements": dict.fromkeys(STAGE_ORDER, "required"),
        "preparation": {
            "status": "custom_order_specification",
            "physical_confirmation_pending": True,
            "neck_pocket": "Rounded Strat heel, 2-3/16 x 3 x 5/8 in, standard 4-bolt, 25.5 in scale",
            "bridge": bridge,
            "jack": jack,
            "pickups": pickups,
            "control_minimum_clear_depth_mm": control_depth_mm,
        },
        "mounting_evidence": _evidence(
            shape,
            "Existing silhouette. Proposed machining and matching hardware for the offline assembly.",
            *sources,
            _neck_mount_source,
            _V2_PICKUP_ROUTES,
            _V2_JACK_ROUTES,
        ),
    }


_V2_BODIES = (
    _assembly_v2_body(
        STRAT_V2, "Strat con trémolo de dos pivotes", "strat",
        "Flat pocket; centered 510TS-FE1 rout with 56 mm stud centers, 10 mm inserts and rear spring cavity",
        "7/8 in side bore for Electrosocket; two mounting pilots transferred from the supplied cup",
        "Strat single coil at neck under custom pickguard with 25.4 mm clear depth; omit middle; body-mounted SP90-1 soapbar with 22.23 mm clear depth at bridge",
        39,
        "https://warmoth.com/s-14539-stratr-replacement-body", _V2_BRIDGE_ROUTES, _V2_TREMOLO,
    ),
    _assembly_v2_body(
        TELE_V2, "Tele con puente fijo GTC101", "tele",
        "Flat pocket; centered Gotoh 101/102 with five mounting holes, string-through ferrules and separate pickup plate",
        "Unpiloted 7/8 in side bore. Choose Electrosocket pilots or internal vintage retaining clip at assembly",
        "Strat neck pickup under custom pickguard with 25.4 mm clear depth; angled STL-1 on independent three-point height adjustment plate",
        39,
        "https://warmoth.com/pt-9411-teler-replacement-body", _V2_BRIDGE_ROUTES, _V2_GTC101, _V2_STL1_DRAWING,
    ),
    _assembly_v2_body(
        JAZZMASTER_V2, "Jazzmaster con Tune-o-matic y cordal", "jazzmaster",
        "Angled pocket (Warmoth diagram 1.5–3°) with 74 mm bridge and 82 mm tailpiece post spans, both matched to supplied Ø11.3 mm inserts",
        "Flat side pad, 7/8 in clearance bore, two oval-plate mounting pilots 36.53 mm apart",
        "Standard Jazzmaster outline at both positions; four wood screws and foam per pickup",
        35.75,
        "https://warmoth.com/jmp-1596-jazzmasterr-guitar-body",
        _V2_TOM, _V2_TAILPIECE, _V2_TOM_LAYOUT, _V2_TAILPIECE_LAYOUT, _V2_GOTOH_CATALOG,
    ),
)

def _assembly_v2_component(code, name, stage, visual_feature, installation, *sources, **details):
    bodies = tuple(
        body for body in V2_OPTIONS if supports_body_directly(body, stage, code)
    )
    return _component(
        code, name, stage, bodies, _evidence(stage, installation, *sources),
        visual_feature=visual_feature, **details,
    )


def _assembly_v2_necks_and_tuners():
    neck_specs = (
        ("Warmoth Strat Vintage/Modern", "Pala recta en línea, puntos", "https://warmoth.com/guitar-necks/stratocaster",
         "Vintage 11/32 in straight bore; 23.8 mm pitch; 05M mounting screws at plate seams"),
        ("Warmoth GN-W Modern Tiltback 3+3", "Pala 3+3 asimétrica, trapezoides", "https://warmoth.com/gn-w",
         "L3+R3; Warmoth 13/32 in straight bore for SG381; transfer the 45 degree housing pilot from the supplied part"),
        ("Warmoth Meadowhawk Modern Tiltback 3+3", "Pala Meadowhawk, incrustaciones Meadowhawk",
         "https://warmoth.com/mn-3519-meadowhawk-guitar-neck",
         "L3+R3; Gotoh/Grover 13/32–11/32 in stepped bore, fit to supplied SG301; pilot from the actual part"),
    )
    tuner_specs = (
        ("Gotoh SD91-05M níquel, 6 en línea", "Carcasas estampadas y placas que comparten tornillo",
         "https://g-gotoh.com/product/sd91/?lang=en"),
        ("Gotoh SG381-05 cromo, 3+3", "Carcasa compacta con oreja diagonal y botón 05",
         "https://g-gotoh.com/product/sg381/?lang=en"),
        ("Gotoh SG301-20 cromo, 3+3", "Carcasa mayor con otra oreja y botón 20",
         "https://g-gotoh.com/product/sg301/?lang=en"),
    )
    for index, (name, visual, source, installation) in enumerate(neck_specs):
        yield _assembly_v2_component(
            V2_NECKS[index], name, "neck", visual, installation,
            source, _neck_mount_source, _neck_mount_holes_source, _neck_tuner_holes_source,
            "https://warmoth.com/guitar-neck-inlays",
            scale_inches=25.5, heel_width_mm=56, fret_count=22, fret_profile_configurable=True,
        )
        name, visual, source = tuner_specs[index]
        yield _assembly_v2_component(
            V2_TUNERS[index], name, "headstock", visual, installation,
            source, _V2_GOTOH_CATALOG, _neck_tuner_holes_source,
        )


def _assembly_v2_pickups():
    strat_neck = (
        ("SSL-1", "Seis polos escalonados", "https://www.seymourduncan.com/images/dimensions/SSL1.pdf",
         "Strat cover and two height screws; 3.033 in screw centers; 0.705 in assembly envelope"),
        ("SHR-1n", "Dos rieles", "https://www.seymourduncan.com/wp-content/uploads/2019/08/HB-6-String-Strat-Size-Rails.pdf",
         "Strat-size rail neck model; 3.025 in screw centers; 0.850 in assembly envelope; four conductors and bare shield"),
        ("Lace Sensor Gold", "Cubierta lisa", "https://lacemusic.com/products/lace-sensor-gold-single-coil-pickup",
         "Lace documents Strat drop-in in its loaded guard. Transfer the actual Gold's opening and screws to the new guard"),
    )
    bridges = {
        STRAT_V2: ("SP90-1b", "P90 soapbar bridge, two body screws; keep braid at ground",
                   "https://www.seymourduncan.com/single-product/vintage-p90"),
        TELE_V2: ("STL-1", "STL-1 bridge, separate three-point plate; keep baseplate at ground",
                   _V2_STL1_DRAWING),
    }
    for body, (bridge, bridge_mount, bridge_source) in bridges.items():
        for index, (neck, visual, neck_source, neck_mount) in enumerate(strat_neck):
            sources = [neck_source, bridge_source]
            if index == 2:
                sources.append("https://lacemusic.com/products/lace-sensor-gold-loaded-pickguard")
            yield _assembly_v2_component(
                V2_PICKUPS[body][index], f"{neck} + {bridge}", "pickup", visual,
                f"{neck_mount}. {bridge_mount}.", *sources, _V2_PICKUP_ROUTES,
                pickup_count=2, position_models={"neck": neck, "bridge": bridge},
                floating_neck_return=index == 1,
            )
    jazzmaster = (
        ("Seymour Duncan SJM-1", "Seis polos en cubierta Jazzmaster", "https://www.seymourduncan.com/single-product/vintage-jazzmaster"),
        ("Lollar Regal for Jazzmaster Standard Wind", "Dos filas desplazadas", "https://www.lollarguitars.com/lollar-humbucker-pickups/regal-for-jazzmaster"),
        ("Lollar Blademaster", "Riel visible", "https://www.lollarguitars.com/lollar-jazzmaster-pickups/blademaster"),
    )
    for index, (name, visual, source) in enumerate(jazzmaster):
        yield _assembly_v2_component(
            V2_PICKUPS[JAZZMASTER_V2][index], f"{name} mástil + puente", "pickup", visual,
            "Separate neck and bridge versions. Standard Jazzmaster envelope, four-point body mount and foam.",
            source, _V2_PICKUP_ROUTES, pickup_count=2,
            position_models={"neck": f"{name} neck", "bridge": f"{name} bridge"},
            floating_neck_return=False,
        )


def _assembly_v2_controls_and_bridges():
    toggle, blade, series = V2_ELECTRONICS
    yield _assembly_v2_component(
        toggle, "Switchcraft toggle corto de 3 posiciones", "electronics", "Palanca en agujero circular",
        "2-pickup short toggle. 15/32 in thread; 22.23 mm cavity depth; neck / parallel / bridge.",
        "https://www.stewmac.com/electronics/components-and-parts/switches/switchcraft-toggle-switches/",
        control_count=2, positions=3,
    )
    yield _assembly_v2_component(
        blade, "CRL cuchilla de 3 posiciones", "electronics", "Cuchilla de 3 pasos y 2 tornillos",
        "34.93 mm cavity; 41.28 mm screw spacing; neck / parallel / bridge.",
        "https://www.stewmac.com/electronics/components-and-parts/crl-3-way-lever-switch",
        control_count=2, positions=3,
    )
    yield _assembly_v2_component(
        series, "Oak Grigsby cuchilla de 4 posiciones en serie", "electronics", "Cuchilla y etapa adicional en serie",
        "2 poles; 36.51 mm cavity; 41.28 mm screw spacing. Bridge / parallel / neck / series. "
        "Switch the neck coil return independently from the grounded shield.",
        "https://www.stewmac.com/electronics/components-and-parts/switches/oak-grigsby-4-way-2-pole-lever-switch/",
        "https://www.stewmac.com/globalassets/video-and-ideas/online-resources/pickups-and-electronics/stewmac-telecaster-pickup-wiring-diagrams/stewmac-telecaster-wiring.pdf",
        control_count=2, positions=4,
    )
    short, long, push_pull = V2_POTS
    yield _assembly_v2_component(
        short, "CTS 450S 3484 eje corto 250 kΩ", "potentiometer", "Sección de rosca corta",
        "Two 250 kΩ pots; 3/8-32 thread, 9.52 mm threaded length; 24-spline split shafts.",
        _V2_CTS_POTS, control_count=2, nominal_resistance_ohms=250_000,
        manufacturer_family_reference=_V2_CTS_ROTARY_FAMILY,
    )
    yield _assembly_v2_component(
        long, "CTS 450S 3486 eje largo 500 kΩ", "potentiometer", "Sección con rosca de 19.05 mm",
        "Two 500 kΩ pots; 3/8-32 thread, 19.05 mm threaded length; Tele spacer and two nuts.",
        _V2_CTS_POTS, control_count=2, nominal_resistance_ohms=500_000,
        manufacturer_family_reference=_V2_CTS_ROTARY_FAMILY,
    )
    yield _assembly_v2_component(
        push_pull, "CTS 450S 3908 DPDT corto + CTS 450S 3484, 250 kΩ", "potentiometer",
        "Cuerpo con caja DPDT bajo el tono",
        "One 250 kΩ short volume and one 250 kΩ short split-shaft DPDT tone (tone bypass); "
        "3/8-32 thread, 9.52 mm threaded length, 25.4 mm cavity for the DPDT.",
        _V2_CTS_POTS, "https://www.stewmac.com/electronics/components-and-parts/potentiometers/cts-push-pull-pots-dpdt/",
        _V2_CTS_DPDT_WIRING, control_count=2, nominal_resistance_ohms=250_000,
        manufacturer_family_reference=_V2_CTS_PUSH_PULL_FAMILY,
    )
    jack_mounts = (
        ("Electrosocket #4284", "Cazoleta con dos tornillos interiores",
         "7/8 in side hole, screw in the jack and mount with two angled screws",
         "https://www.stewmac.com/parts-and-hardware/jack-plates/electrosocket-jack-mount"),
        ("StewMac cazoleta vintage Tele", "Cazoleta y clip interior",
         "7/8 in side hole with an inner retaining clip and panel nut",
         "https://www.stewmac.com/parts-and-hardware/jack-plates/stewmac-jack-cup-for-tele"),
        ("StewMac placa oval plana #104657", "Óvalo con dos tornillos exteriores",
         "48.60 x 26 mm flat plate; 36.53 mm screw spacing and 3/8 in jack opening",
         "https://www.stewmac.com/parts-and-hardware/jack-plates/stewmac-oval-jack-plate-flat/"),
    )
    for code, (name, visual, installation, source) in zip(V2_JACKS, jack_mounts, strict=True):
        yield _assembly_v2_component(
            code, f"Switchcraft 11 mono + {name}", "jack", visual,
            f"Switchcraft 11 mono 1/4 in, 3/8-32 thread. {installation}.", _V2_JACK_MONO, source,
        )
    hardtail, tremolo, tom = V2_BRIDGES
    yield _assembly_v2_component(
        hardtail, "Gotoh GTC101 C", "bridge", "Placa fija, 6 selletas y cuerdas pasantes",
        "Gotoh 101/102 flatmount rout, string-through ferrules, 10.5 mm string pitch. No pickup mounting holes.",
        _V2_GTC101, _V2_GOTOH_CATALOG, _V2_BRIDGE_ROUTES,
    )
    yield _assembly_v2_component(
        tremolo, "Gotoh 510TS-FE1 C, bloque 42 mm", "bridge", "Dos pivotes, palanca y bloque de trémolo",
        "56 mm stud span, Ø10 mm inserts, 10.8 mm string pitch; rear springs and claw.",
        _V2_TREMOLO, "https://g-gotoh.com/product/510ts-fe1/?lang=en", _V2_BRIDGE_ROUTES,
    )
    yield _assembly_v2_component(
        tom, "Gotoh GE103B-T C + GE101Z-T C", "bridge", "Tune-o-matic estrecho con cordal separado",
        "74 mm bridge and 82 mm tailpiece post centers; M8 studs with Ø11.3 mm insert envelopes. "
        "Angled pocket and staggered bridge for intonation; 10.4 mm bridge string pitch.",
        _V2_TOM, _V2_TAILPIECE, _V2_GOTOH_CATALOG, _V2_TOM_LAYOUT, _V2_TAILPIECE_LAYOUT,
    )


def _assembly_v2_frets():
    for code, name, profile, width_mm, height_mm in _fret_specs:
        yield _assembly_v2_component(
            code, name, "frets", "Sección de corona en escala común",
            "Select the wire at manufacture for the 22-fret Warmoth fingerboard.",
            "https://warmoth.com/guitar-neck-fret-options", "https://warmoth.com/fwns",
            fretwire_profile=profile, crown_width_mm=width_mm, crown_height_mm=height_mm,
        )


def _assembly_v2_example(body, neck, fret, pickup, electronics, pot, jack, bridge):
    return {
        "body_code": body,
        "selections": dict(zip(STAGE_ORDER, (
            V2_NECKS[neck], V2_TUNERS[neck], V2_OPTIONS[body]["frets"][fret], V2_PICKUPS[body][pickup],
            V2_ELECTRONICS[electronics], V2_POTS[pot], V2_JACKS[jack], V2_BRIDGES[bridge],
        ), strict=True)),
    }


_V2_EXAMPLES = (
    _assembly_v2_example(STRAT_V2, 0, 0, 0, 0, 0, 0, 1),
    _assembly_v2_example(STRAT_V2, 1, 1, 1, 2, 2, 0, 1),
    _assembly_v2_example(STRAT_V2, 2, 2, 2, 1, 0, 0, 1),
    _assembly_v2_example(TELE_V2, 0, 0, 0, 0, 0, 0, 0),
    _assembly_v2_example(TELE_V2, 1, 1, 1, 2, 1, 1, 0),
    _assembly_v2_example(TELE_V2, 2, 2, 2, 1, 2, 1, 0),
    _assembly_v2_example(JAZZMASTER_V2, 0, 0, 0, 0, 0, 2, 2),
    _assembly_v2_example(JAZZMASTER_V2, 1, 1, 1, 1, 2, 2, 2),
    _assembly_v2_example(JAZZMASTER_V2, 2, 2, 2, 0, 0, 2, 2),
)


def _assembly_v2_negative_example(rule):
    body = rule["body_code"]
    stage = rule["category"]
    code = rule["component_code"]
    dependency = rule["requires_category"]
    matching_examples = (example for example in _V2_EXAMPLES if example["body_code"] == body)
    if dependency is None:
        selections = {**next(matching_examples)["selections"], stage: code}
    else:
        example = next(example for example in matching_examples if example["selections"][stage] == code)
        wrong_code = next(code for code in V2_OPTIONS[body][dependency] if code not in rule["allowed_codes"])
        selections = {**example["selections"], dependency: wrong_code}
    return {"body_code": body, "selections": selections, "expected_constraint": deepcopy(rule)}


def catalog_fixture_v2() -> dict[str, Any]:

    bodies = deepcopy(_V2_BODIES)
    components = (
        *_assembly_v2_necks_and_tuners(),
        *_assembly_v2_frets(),
        *_assembly_v2_pickups(),
        *_assembly_v2_controls_and_bridges(),
    )
    for index, record in enumerate((*bodies, *components), start=1):
        record["test_fixture_values"] = _fixture_values(index)
    return {
        "metadata": deepcopy(FIXTURE_METADATA),
        "stage_order": list(STAGE_ORDER),
        "bodies": bodies,
        "components": components,
        "assembly_options": assembly_options_payload(),
        "valid_examples": deepcopy(_V2_EXAMPLES),
        "negative_examples": [_assembly_v2_negative_example(rule) for rule in V2_CONSTRAINTS],
        "reference_only_records": (
            {
                "code": "reference-mojo-jazzmaster-dual-blade-set",
                "type": "pickup",
                "name": "Mojo Jazzmaster Dual Blade neck and bridge",
                "mounting_evidence": _evidence(
                    "Jazzmaster Dual Blade",
                    "Maker confirms both positions; dimensional envelope, screw centers and wiring are unpublished.",
                    "https://www.mojopickups.co.uk/product/jazzmaster-dual-blade/",
                ),
                "substitute_code": "lollar-blademaster-jm-set",
            },
            {
                "code": "reference-gotoh-510t-fe1-two-point-tremolo",
                "type": "bridge",
                "name": "Gotoh 510T-FE1",
                "mounting_evidence": _evidence(
                    "510T-FE1",
                    "Shared bridge footprint; Warmoth's named factory rout specifies 510TS-FE1 with steel block.",
                    "https://g-gotoh.com/product/510t-fe1/?lang=en",
                    _V2_GOTOH_CATALOG, _V2_BRIDGE_ROUTES,
                ),
                "substitute_code": V2_BRIDGES[1],
            },
        ),
    }
