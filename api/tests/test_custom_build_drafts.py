from __future__ import annotations

import asyncio
from datetime import datetime, timezone
from decimal import Decimal
from types import SimpleNamespace

import pytest
from fastapi import FastAPI
from httpx import ASGITransport, AsyncClient
from sqlalchemy.sql import operators

import app.models.address  # noqa: F401
import app.models.review  # noqa: F401
import app.models.wishlist  # noqa: F401
from app.api.dependencies import get_current_user
from app.core.error_handlers import register_error_handlers
from app.database.session import get_db
from app.domain.commerce import CustomBuildStatus
from app.modules.custom_builds.router import router as custom_builds_router


class MemoryQuery:

    def __init__(self, rows):
        self.rows = list(rows)
        self.ordering = ()
        self.start = 0
        self.max_rows = None

    def filter(self, *criteria):
        for criterion in criteria:
            field = criterion.left.key
            value = criterion.right.value
            if criterion.operator is not operators.eq:
                raise AssertionError(f"Unsupported query operator: {criterion.operator}")
            self.rows = [row for row in self.rows if getattr(row, field) == value]
        return self

    def options(self, *_options):
        return self

    def count(self):
        return len(self.rows)

    def order_by(self, *ordering):
        self.ordering = ordering
        return self

    def offset(self, start):
        self.start = start
        return self

    def limit(self, max_rows):
        self.max_rows = max_rows
        return self

    def _page(self):
        rows = list(self.rows)
        for order in reversed(self.ordering):
            column = getattr(order, "element", order)
            descending = getattr(getattr(order, "modifier", None), "__name__", "") == "desc_op"
            rows.sort(key=lambda row: getattr(row, column.key), reverse=descending)
        stop = None if self.max_rows is None else self.start + self.max_rows
        return rows[self.start:stop]

    def all(self):
        return self._page()

    def first(self):
        page = self._page()
        return page[0] if page else None


class MemorySession:
    def __init__(self, rows):
        self.rows = rows

    def query(self, _model):
        return MemoryQuery(self.rows)


def _build(build_id: int, owner_id: int, status: str, updated_at: datetime):
    return SimpleNamespace(
        id=build_id,
        user_id=owner_id,
        status=status,
        updated_at=updated_at,
        created_at=updated_at,
        revision=1,
        display_name=f"Build {build_id}",
        body=SimpleNamespace(code="test-body", sale_price=Decimal("1000")),
        component_details=[],
    )


@pytest.fixture
def custom_builds_app():
    same_date = datetime(2026, 11, 10, 12, tzinfo=timezone.utc)
    rows = [
        _build(12, 1, CustomBuildStatus.DRAFT.value, same_date),
        _build(9, 1, CustomBuildStatus.DRAFT.value, datetime(2026, 11, 9, tzinfo=timezone.utc)),
        _build(7, 1, CustomBuildStatus.DRAFT.value, same_date),
        _build(2, 1, CustomBuildStatus.DRAFT.value, datetime(2026, 11, 11, tzinfo=timezone.utc)),
        _build(3, 1, CustomBuildStatus.DRAFT.value, datetime(2026, 11, 8, tzinfo=timezone.utc)),
        _build(1, 1, CustomBuildStatus.ORDERED.value, datetime(2026, 11, 12, tzinfo=timezone.utc)),
        _build(4, 1, CustomBuildStatus.ARCHIVED.value, datetime(2026, 11, 12, tzinfo=timezone.utc)),
        _build(20, 2, CustomBuildStatus.DRAFT.value, datetime(2026, 11, 13, tzinfo=timezone.utc)),
        _build(21, 2, CustomBuildStatus.ORDERED.value, same_date),
        _build(22, 2, CustomBuildStatus.ARCHIVED.value, same_date),
    ]
    session = MemorySession(rows)
    identity = SimpleNamespace(id=1)
    app = FastAPI()
    app.include_router(custom_builds_router, prefix="/api/v1")
    register_error_handlers(app)
    app.dependency_overrides[get_db] = lambda: session
    app.dependency_overrides[get_current_user] = lambda: identity
    return app


def _get(app, path: str):
    async def request():
        async with AsyncClient(
            transport=ASGITransport(app=app),
            base_url="http://testserver",
        ) as client:
            return await client.get(path)

    return asyncio.run(request())


def test_drafts_only_filters_to_owner_and_paginates_by_recent_update(custom_builds_app):
    page_one = _get(
        custom_builds_app,
        "/api/v1/custom-builds?drafts_only=true&page=1&page_size=3"
    )
    assert page_one.status_code == 200, page_one.text
    first_page = page_one.json()
    assert [item["build_id"] for item in first_page["items"]] == [2, 12, 7]
    assert first_page["page"] == 1
    assert first_page["page_size"] == 3
    assert first_page["total"] == 5

    page_two = _get(
        custom_builds_app,
        "/api/v1/custom-builds?drafts_only=true&page=2&page_size=3"
    )
    assert page_two.status_code == 200, page_two.text
    second_page = page_two.json()
    assert [item["build_id"] for item in second_page["items"]] == [9, 3]
    assert second_page["total"] == 5


def test_default_list_keeps_owner_scope_and_id_ascending_order(custom_builds_app):
    response = _get(custom_builds_app, "/api/v1/custom-builds?page=1&page_size=3")

    assert response.status_code == 200, response.text
    payload = response.json()
    assert [item["build_id"] for item in payload["items"]] == [1, 2, 3]
    assert payload["total"] == 7


def test_foreign_build_detail_matches_unknown_build(custom_builds_app):
    foreign = _get(custom_builds_app, "/api/v1/custom-builds/20")
    unknown = _get(custom_builds_app, "/api/v1/custom-builds/9999")

    assert foreign.status_code == unknown.status_code == 404
    assert foreign.json() == unknown.json()
