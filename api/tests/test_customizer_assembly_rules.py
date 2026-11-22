from __future__ import annotations

from datetime import datetime, timezone
from types import SimpleNamespace
from unittest.mock import Mock

import pytest
from fastapi import FastAPI
from fastapi.testclient import TestClient

from app.api.dependencies import get_current_user, require_csrf
from app.core.error_handlers import register_error_handlers
from app.database.session import get_db
from app.models.body import Body
from app.modules.catalog.assembly_rules import V2_CONSTRAINTS, validate_assembly
from app.modules.catalog.router import router as catalog_router
from app.modules.custom_builds import repository as build_repository
from app.modules.custom_builds.router import router as build_router
from app.modules.orders import repository as order_repository
from app.modules.orders.router import router as order_router
from app.repositories import body_repo, component_repo
from scripts.reference_customizer_catalog import catalog_fixture, catalog_fixture_v2


class CatalogLockQuery:

    def __init__(self, catalog, model):
        self.catalog = catalog
        self.model = model
        self.code = None
        self.locked = False
        self.refresh = False

    def filter(self, by_code, *_other_criteria):
        self.code = by_code.right.value
        return self

    def with_for_update(self):
        self.locked = True
        return self

    def populate_existing(self):
        self.refresh = True
        return self

    def first(self):
        assert self.locked
        rows = self.catalog.bodies if self.model is Body else self.catalog.components
        row = rows.get(self.code)
        if row is not None and self.refresh:
            for name, value in self.catalog.changes_on_lock.get(self.code, {}).items():
                setattr(row, name, value)
        if self.model is Body and row is not None and not row.is_active:
            return None
        return row


class CatalogDouble:
    def __init__(self, fixture):
        self.bodies = {
            row["code"]: self._row(index, row)
            for index, row in enumerate(fixture["bodies"], start=1)
        }
        self.components = {
            row["code"]: self._row(index, row)
            for index, row in enumerate(fixture["components"], start=1)
        }
        self.build = None
        self.changes_on_lock = {}
        self.session = Mock()
        self.session.query.side_effect = lambda model: CatalogLockQuery(self, model)

    @staticmethod
    def _row(index, row):
        fixture_values = row["test_fixture_values"]
        return SimpleNamespace(
            id=index,
            code=row["code"],
            name=row["name"],
            type=row["type"],
            description=None,
            sale_price=fixture_values["simulated_sale_price_clp"],
            stock=fixture_values["simulated_stock_units"],
            image_link=None,
            is_active=True,
            stage_requirements=row.get("stage_requirements"),
            compatible_body_codes=list(row["compatible_body_codes"]),
            subtype=None,
            brand=None,
            material=None,
        )

    def install(self, monkeypatch):
        monkeypatch.setattr(
            body_repo,
            "list_public_bodies",
            lambda _db: [row for row in self.bodies.values() if row.is_active],
        )
        monkeypatch.setattr(
            component_repo, "list_components",
            lambda _db, **_kwargs: self._public_component_page(),
        )
        monkeypatch.setattr(
            component_repo, "get_public_component_by_code",
            lambda _db, *, code: self._public_component(code),
        )
        monkeypatch.setattr(
            build_repository, "get_custom_build_for_owner",
            lambda _db, **_kwargs: self.build,
        )
        monkeypatch.setattr(build_repository, "create_custom_build", self._create_build)
        monkeypatch.setattr(build_repository, "replace_component_details", self._set_components)
        monkeypatch.setattr(
            build_repository, "update_custom_build_if_revision", self._update_build,
        )
        monkeypatch.setattr(order_repository, "get_order_request", lambda *_args, **_kwargs: None)
        monkeypatch.setattr(
            order_repository, "reserve_order_request",
            lambda *_args, **_kwargs: SimpleNamespace(created=True, record=object()),
        )
        monkeypatch.setattr(
            order_repository, "create_order",
            lambda *_args, **_kwargs: pytest.fail("A rejected checkout cannot create an order."),
        )

    def _public_component_page(self):
        items = [row for row in self.components.values() if row.is_active]
        return SimpleNamespace(items=items, total=len(items))

    def _public_component(self, code):
        row = self.components.get(code)
        return row if row is not None and row.is_active else None

    def _create_build(self, _db, *, body_id, display_name, status, revision, **_kwargs):
        now = datetime.now(timezone.utc)
        self.build = SimpleNamespace(
            id=1,
            body=next(body for body in self.bodies.values() if body.id == body_id),
            status=status,
            revision=revision,
            component_details=[],
            display_name=display_name,
            created_at=now,
            updated_at=now,
        )
        return self.build

    def _set_components(self, _db, *, build_id, selections):
        assert build_id == self.build.id
        by_id = {component.id: component for component in self.components.values()}
        self.build.component_details = [
            SimpleNamespace(component=by_id[component_id], quantity=1)
            for component_id, _price in selections
        ]

    def _update_build(self, _db, *, expected_revision, expected_status, values, **_kwargs):
        assert self.build.revision == expected_revision
        assert self.build.status == expected_status
        self.build.revision += 1
        self.build.display_name = values["display_name"]
        return self.build


def _client(catalog, monkeypatch):
    catalog.install(monkeypatch)
    app = FastAPI()
    for router in (catalog_router, build_router, order_router):
        app.include_router(router)
    register_error_handlers(app)
    app.dependency_overrides[get_db] = lambda: catalog.session
    app.dependency_overrides[get_current_user] = lambda: SimpleNamespace(id=1)
    app.dependency_overrides[require_csrf] = lambda: None
    return TestClient(app)


@pytest.fixture
def v2(monkeypatch):
    fixture = catalog_fixture_v2()
    catalog = CatalogDouble(fixture)
    return fixture, catalog, _client(catalog, monkeypatch)


def _draft(client, body_code, selections):
    return client.post("/custom-builds", json={"body_code": body_code, "components": selections})


def _checkout(client, build_id):
    return client.post(
        "/orders",
        headers={"Idempotency-Key": "v2-checkout-test-key"},
        json={
            "items": [],
            "custom_build_id": build_id,
            "shipping_address": {
                "street_name": "Av. Providencia",
                "region": "Metropolitana",
                "commune": "Providencia",
                "address_type": "Casa",
            },
        },
    )


def _assert_conflict(response, reason, categories):
    assert response.status_code == 409, response.text
    error = response.json()["error"]
    assert error["code"] == "conflict"
    assert error["details"]["reason_code"] == reason
    assert error["details"]["categories"] == categories


def test_evaluator_matches_the_offline_assembly_examples():
    fixture = catalog_fixture_v2()
    for example in fixture["valid_examples"]:
        assert validate_assembly(
            example["body_code"], example["selections"], V2_CONSTRAINTS, complete=True
        ) is None
    for example in fixture["negative_examples"]:
        constraint = example["expected_constraint"]
        conflict = validate_assembly(
            example["body_code"], example["selections"], V2_CONSTRAINTS, complete=False
        )
        categories = tuple(
            category for category in (constraint["category"], constraint["requires_category"])
            if category is not None
        )
        assert conflict.reason_code == constraint["reason_code"]
        assert conflict.categories == categories
        assert conflict.component_code == constraint["component_code"]


def test_public_catalog_publishes_complete_matrix_and_keeps_zero_stock(v2):
    fixture, catalog, client = v2
    code = fixture["valid_examples"][0]["selections"]["frets"]
    component = catalog.components[code]
    component.compatible_body_codes.append("archived-legacy-body")
    component.stock = 0

    response = client.get("/catalog/customizer")
    assert response.status_code == 200, response.text
    payload = response.json()
    assert payload["assembly_options"] == fixture["assembly_options"]
    public_component = next(row for row in payload["components"] if row["code"] == code)
    assert public_component["stock"] == 0
    assert "archived-legacy-body" not in public_component["compatible_body_codes"]
    assert "archived-legacy-body" in component.compatible_body_codes


@pytest.mark.parametrize("inconsistency", ["missing_body", "missing_part", "type", "fit", "stages"])
@pytest.mark.parametrize("with_legacy", [False, True])
def test_partial_or_inconsistent_public_catalog_falls_back_to_legacy(
    monkeypatch, inconsistency, with_legacy
):
    fixture = catalog_fixture_v2()
    legacy = catalog_fixture()
    catalog = CatalogDouble({
        key: (*(legacy[key] if with_legacy else ()), *fixture[key])
        for key in ("bodies", "components")
    })
    client = _client(catalog, monkeypatch)
    example = fixture["valid_examples"][0]
    component = catalog.components[example["selections"]["bridge"]]
    body = catalog.bodies[example["body_code"]]
    shared = catalog.components[example["selections"]["neck"]]
    if with_legacy:
        legacy_body, archived_body = (row["code"] for row in legacy["bodies"][:2])
        catalog.bodies[archived_body].is_active = False
        for row in legacy["components"]:
            codes = catalog.components[row["code"]].compatible_body_codes
            codes.extend(code for code in row["compatible_body_codes"] if code not in codes)
        shared.compatible_body_codes.extend([legacy_body, archived_body])
    shared_associations = shared.compatible_body_codes.copy()
    assert client.get("/catalog/customizer").json()["assembly_options"] == fixture["assembly_options"]

    if inconsistency == "missing_body":
        body.is_active = False
    elif inconsistency == "missing_part":
        catalog.components["switchcraft-11-oval-plate"].is_active = False
    elif inconsistency == "type":
        component.type = "jack"
    elif inconsistency == "fit":
        component.compatible_body_codes.clear()
    else:
        body.stage_requirements = {"neck": "required"}

    response = client.get("/catalog/customizer")
    assert response.status_code == 200, response.text
    payload = response.json()
    assert set(payload) == {"stage_order", "bodies", "components"}
    assert payload["stage_order"] == ["body", *fixture["stage_order"]]
    assert shared.compatible_body_codes == shared_associations
    if not with_legacy:
        assert payload["bodies"] == []
        assert payload["components"] == []
        return

    public_bodies = {row["code"] for row in payload["bodies"]}
    public_parts = {row["code"]: row["compatible_body_codes"] for row in payload["components"]}
    assert public_bodies == {row["code"] for row in legacy["bodies"]} - {archived_body}
    assert public_parts == {
        **{
            row["code"]: [code for code in row["compatible_body_codes"] if code in public_bodies]
            for row in legacy["components"]
        },
        shared.code: [legacy_body],
    }


@pytest.mark.parametrize(
    ("example_index", "stage", "replacement", "reason", "categories"),
    [
        (0, "headstock", "gotoh-sg301-20-3-plus-3", "neck_tuner_fit", ["headstock", "neck"]),
        (3, "bridge", "gotoh-510ts-fe1-chrome-42", "bridge_rout", ["bridge"]),
        (0, "electronics", "oak-grigsby-blade-4-way-series", "wiring", ["electronics", "pickup"]),
    ],
)
def test_direct_draft_request_enforces_rules_even_without_public_block(
    v2, example_index, stage, replacement, reason, categories
):
    fixture, catalog, client = v2
    example = fixture["valid_examples"][example_index]
    selections = {**example["selections"], stage: replacement}
    catalog.bodies[fixture["bodies"][2]["code"]].is_active = False
    assert "assembly_options" not in client.get("/catalog/customizer").json()
    _assert_conflict(_draft(client, example["body_code"], selections), reason, categories)
    assert catalog.build is None


def test_pair_replacement_updates_draft_once_and_preserves_other_parts(v2):
    fixture, catalog, client = v2
    initial, replacement = fixture["valid_examples"][:2]
    response = _draft(client, initial["body_code"], initial["selections"])
    assert response.status_code == 201, response.text
    build = response.json()
    path = f"/custom-builds/{build['build_id']}"

    invalid = {**initial["selections"], "neck": replacement["selections"]["neck"]}
    _assert_conflict(
        client.patch(path, json={"revision": build["revision"], "components": invalid}),
        "neck_tuner_fit",
        ["headstock", "neck"],
    )
    valid = {
        **invalid,
        "headstock": replacement["selections"]["headstock"],
    }
    response = client.patch(path, json={"revision": build["revision"], "components": valid})
    assert response.status_code == 200, response.text
    assert response.json()["components"] == valid
    assert response.json()["revision"] == build["revision"] + 1
    stale = client.patch(path, json={"revision": build["revision"], "components": valid})
    assert stale.status_code == 409, stale.text
    assert stale.json()["error"]["code"] == "stale_custom_build"
    assert catalog.session.commit.call_count == 2


def test_partial_v2_draft_saves_but_checkout_requires_all_stages(v2):
    fixture, catalog, client = v2
    example = fixture["valid_examples"][0]
    response = _draft(client, example["body_code"], {"neck": example["selections"]["neck"]})
    assert response.status_code == 201, response.text
    response = _checkout(client, response.json()["build_id"])
    assert response.status_code == 422, response.text
    error = response.json()["error"]
    assert error["code"] == "custom_build_missing_required_categories"
    assert set(error["details"]["categories"]) == example["selections"].keys() - {"neck"}
    catalog.session.rollback.assert_called_once()


def test_partial_draft_can_defer_wiring_dependency_until_checkout(v2):
    fixture, _catalog, client = v2
    example = fixture["valid_examples"][1]
    selections = {stage: code for stage, code in example["selections"].items() if stage != "pickup"}
    response = _draft(client, example["body_code"], selections)
    assert response.status_code == 201, response.text
    _assert_conflict(_checkout(client, response.json()["build_id"]), "wiring", ["electronics", "pickup"])


def test_catalog_compatibility_cannot_admit_component_outside_v2_lot(v2):
    fixture, catalog, client = v2
    example = fixture["valid_examples"][0]
    outsider = CatalogDouble(catalog_fixture()).components
    code, component = next((code, row) for code, row in outsider.items() if row.type == "neck")
    component.compatible_body_codes = [example["body_code"]]
    catalog.components[code] = component
    _assert_conflict(_draft(client, example["body_code"], {"neck": code}), "component_not_offered", ["neck"])


def test_pickup_offered_on_a_different_body_has_rout_conflict(v2):
    fixture, _catalog, client = v2
    strat = fixture["valid_examples"][0]
    tele = fixture["valid_examples"][3]
    _assert_conflict(
        _draft(client, strat["body_code"], {"pickup": tele["selections"]["pickup"]}),
        "pickup_rout",
        ["pickup"],
    )


def test_valid_v2_component_without_stock_cannot_be_saved(v2):
    fixture, catalog, client = v2
    example = fixture["valid_examples"][0]
    code = example["selections"]["neck"]
    catalog.components[code].stock = 0
    response = _draft(client, example["body_code"], {"neck": code})
    assert response.status_code == 422, response.text
    assert response.json()["error"]["code"] == "custom_build_component_unavailable"


@pytest.mark.parametrize("stage", ["body", "bridge"])
def test_checkout_checks_fresh_stock_from_locked_rows(v2, stage):
    fixture, catalog, client = v2
    example = fixture["valid_examples"][0]
    response = _draft(client, example["body_code"], example["selections"])
    assert response.status_code == 201, response.text

    code = example["body_code"] if stage == "body" else example["selections"][stage]
    catalog.changes_on_lock[code] = {"stock": 0}
    response = _checkout(client, response.json()["build_id"])
    assert response.status_code == 409, response.text
    error = response.json()["error"]
    assert error["code"] == "insufficient_stock"
    assert error["details"]["items"] == [{
        "item_type": "body" if stage == "body" else "component",
        "code": code,
        "requested": 1,
        "available": 0,
    }]
    assert catalog.build.status == "draft"
    catalog.session.flush.assert_not_called()
    catalog.session.rollback.assert_called_once()


def test_checkout_rechecks_matrix_for_an_invalid_stored_pair(v2):
    fixture, catalog, client = v2
    example = fixture["valid_examples"][0]
    response = _draft(client, example["body_code"], example["selections"])
    assert response.status_code == 201, response.text
    tuner = next(detail for detail in catalog.build.component_details if detail.component.type == "headstock")
    tuner.component = catalog.components["gotoh-sg301-20-3-plus-3"]
    _assert_conflict(
        _checkout(client, response.json()["build_id"]), "neck_tuner_fit", ["headstock", "neck"]
    )
    catalog.session.flush.assert_not_called()


def test_checkout_rejects_locked_type_different_from_already_loaded_type(v2):
    fixture, catalog, client = v2
    example = fixture["valid_examples"][0]
    response = _draft(client, example["body_code"], example["selections"])
    assert response.status_code == 201, response.text
    catalog.changes_on_lock[example["selections"]["bridge"]] = {"type": "headstock"}
    response = _checkout(client, response.json()["build_id"])
    assert response.status_code == 422, response.text
    assert response.json()["error"]["code"] == "custom_build_invalid_components"
    assert "type changed during locking" in response.json()["error"]["message"]


def test_complete_v2_checkout_consumes_stock_and_orders_build(v2, monkeypatch):
    fixture, catalog, client = v2
    example = fixture["valid_examples"][1]

    def create_order(_db, *, total, **values):
        return SimpleNamespace(id=1, total_price=total, order_details=[], **values)

    def add_order_detail(_db, *, order, **values):
        order.order_details.append(SimpleNamespace(id=1, **values))

    monkeypatch.setattr(order_repository, "create_order", create_order)
    monkeypatch.setattr(order_repository, "add_order_detail", add_order_detail)
    monkeypatch.setattr(order_repository, "create_initial_shipment", Mock())
    monkeypatch.setattr(order_repository, "attach_order_request", Mock())

    response = _draft(client, example["body_code"], example["selections"])
    assert response.status_code == 201, response.text
    build = response.json()
    selected_rows = [
        catalog.bodies[example["body_code"]],
        *(catalog.components[code] for code in example["selections"].values()),
    ]
    stock_before = [row.stock for row in selected_rows]

    response = _checkout(client, build["build_id"])
    assert response.status_code == 201, response.text
    snapshot = response.json()["items"][0]["configuration_snapshot"]
    assert snapshot["body_code"] == example["body_code"]
    assert {part["type"]: part["code"] for part in snapshot["components"]} == example["selections"]
    assert [row.stock for row in selected_rows] == [stock - 1 for stock in stock_before]
    assert catalog.build.status == "ordered"
    assert catalog.build.revision == build["revision"] + 1
    assert catalog.session.commit.call_count == 2


def test_legacy_catalog_and_drafts_keep_existing_contract(monkeypatch):
    fixture = catalog_fixture()
    catalog = CatalogDouble(fixture)
    client = _client(catalog, monkeypatch)
    body = next(iter(catalog.bodies.values()))
    selections = {
        category: next(
            row.code for row in catalog.components.values()
            if row.type == category and body.code in row.compatible_body_codes
        )
        for category in body.stage_requirements
    }

    response = client.get("/catalog/customizer")
    assert response.status_code == 200, response.text
    assert set(response.json()) == {"stage_order", "bodies", "components"}
    response = _draft(client, body.code, {})
    assert response.status_code == 422, response.text
    assert response.json()["error"]["code"] == "custom_build_missing_required_categories"
    response = _draft(client, body.code, selections)
    assert response.status_code == 201, response.text
