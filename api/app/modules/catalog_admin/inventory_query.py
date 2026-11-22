from __future__ import annotations

from sqlalchemy import (
    BigInteger,
    Integer,
    String,
    and_,
    case,
    cast,
    func,
    literal,
    or_,
    select,
    union_all,
)
from sqlalchemy.orm import Session

from app.models.body import Body
from app.models.catalog_revision import CatalogRevision
from app.models.component import Component
from app.models.guitar import Guitar
from app.modules.catalog_admin.schemas import InventoryQuery


def _payload_text(field: str):
    return CatalogRevision.payload[field].astext


def _latest_revision_timestamps(resource_kind: str):
    canonical_id_column = {
        "guitar": CatalogRevision.guitar_id,
        "body": CatalogRevision.body_id,
        "component": CatalogRevision.component_id,
    }[resource_kind]
    return (
        select(
            canonical_id_column.label("canonical_id"),
            func.max(CatalogRevision.updated_at).label("updated_at"),
        )
        .where(
            CatalogRevision.resource_kind == resource_kind,
            canonical_id_column.is_not(None),
        )
        .group_by(canonical_id_column)
        .subquery(f"latest_{resource_kind}_revision")
    )


def _guitar_rows():
    latest_revisions = _latest_revision_timestamps("guitar")
    revision_join = and_(
        CatalogRevision.resource_kind == "guitar",
        CatalogRevision.status == "open",
        CatalogRevision.guitar_id == Guitar.id,
    )
    return (
        select(
            literal("guitar", type_=String).label("resource_kind"),
            Guitar.code.label("code"),
            Guitar.model.label("name"),
            literal("guitar", type_=String).label("category"),
            Guitar.brand.label("brand"),
            cast(Guitar.sale_price, BigInteger).label("sale_price"),
            Guitar.stock.label("stock"),
            Guitar.image_link.label("image_link"),
            case(
                (Guitar.is_active.is_(True), "published"),
                else_="inactive",
            ).label("publication_state"),
            Guitar.is_active.label("published"),
            literal(False).label("draft"),
            CatalogRevision.id.is_not(None).label("has_pending_changes"),
            CatalogRevision.id.label("revision_id"),
            CatalogRevision.version.label("revision_version"),
            latest_revisions.c.updated_at.label("updated_at"),
            Guitar.code.label("stable_key"),
        )
        .select_from(Guitar)
        .outerjoin(CatalogRevision, revision_join)
        .outerjoin(latest_revisions, latest_revisions.c.canonical_id == Guitar.id)
        .where(Guitar.is_custom.is_(False))
    )


def _body_rows():
    latest_revisions = _latest_revision_timestamps("body")
    revision_join = and_(
        CatalogRevision.resource_kind == "body",
        CatalogRevision.status == "open",
        CatalogRevision.body_id == Body.id,
    )
    return (
        select(
            literal("body", type_=String).label("resource_kind"),
            Body.code.label("code"),
            Body.name.label("name"),
            literal("body", type_=String).label("category"),
            cast(literal(None), String).label("brand"),
            cast(Body.sale_price, BigInteger).label("sale_price"),
            Body.stock.label("stock"),
            Body.image_link.label("image_link"),
            case(
                (Body.is_active.is_(True), "published"),
                else_="inactive",
            ).label("publication_state"),
            Body.is_active.label("published"),
            literal(False).label("draft"),
            CatalogRevision.id.is_not(None).label("has_pending_changes"),
            CatalogRevision.id.label("revision_id"),
            CatalogRevision.version.label("revision_version"),
            latest_revisions.c.updated_at.label("updated_at"),
            Body.code.label("stable_key"),
        )
        .select_from(Body)
        .outerjoin(CatalogRevision, revision_join)
        .outerjoin(latest_revisions, latest_revisions.c.canonical_id == Body.id)
    )


def _component_rows():
    latest_revisions = _latest_revision_timestamps("component")
    revision_join = and_(
        CatalogRevision.resource_kind == "component",
        CatalogRevision.status == "open",
        CatalogRevision.component_id == Component.id,
    )
    return (
        select(
            literal("component", type_=String).label("resource_kind"),
            Component.code.label("code"),
            Component.name.label("name"),
            Component.type.label("category"),
            Component.brand.label("brand"),
            cast(Component.sale_price, BigInteger).label("sale_price"),
            Component.stock.label("stock"),
            Component.image_link.label("image_link"),
            case(
                (Component.is_active.is_(True), "published"),
                else_="inactive",
            ).label("publication_state"),
            Component.is_active.label("published"),
            literal(False).label("draft"),
            CatalogRevision.id.is_not(None).label("has_pending_changes"),
            CatalogRevision.id.label("revision_id"),
            CatalogRevision.version.label("revision_version"),
            latest_revisions.c.updated_at.label("updated_at"),
            Component.code.label("stable_key"),
        )
        .select_from(Component)
        .outerjoin(CatalogRevision, revision_join)
        .outerjoin(latest_revisions, latest_revisions.c.canonical_id == Component.id)
    )


def _new_draft_rows(resource_kind: str, canonical_id_column, *, name_field: str):
    name = _payload_text(name_field).label("name")
    if resource_kind == "body":
        category = literal("body", type_=String).label("category")
        brand = cast(literal(None), String).label("brand")
    elif resource_kind == "guitar":
        category = literal("guitar", type_=String).label("category")
        brand = _payload_text("brand").label("brand")
    else:
        category = _payload_text("type").label("category")
        brand = _payload_text("brand").label("brand")

    return select(
        literal(resource_kind, type_=String).label("resource_kind"),
        CatalogRevision.code.label("code"),
        name,
        category,
        brand,
        cast(_payload_text("sale_price"), BigInteger).label("sale_price"),
        cast(_payload_text("stock"), Integer).label("stock"),
        _payload_text("image_link").label("image_link"),
        literal("draft", type_=String).label("publication_state"),
        literal(False).label("published"),
        literal(True).label("draft"),
        literal(False).label("has_pending_changes"),
        CatalogRevision.id.label("revision_id"),
        CatalogRevision.version.label("revision_version"),
        CatalogRevision.updated_at.label("updated_at"),
        func.coalesce(
            CatalogRevision.code,
            cast(CatalogRevision.id, String),
        ).label("stable_key"),
    ).where(
        CatalogRevision.resource_kind == resource_kind,
        CatalogRevision.status == "open",
        canonical_id_column.is_(None),
    )


def _inventory_source(section: str):
    if section == "guitars":
        statements = (
            _guitar_rows(),
            _new_draft_rows("guitar", CatalogRevision.guitar_id, name_field="model"),
        )
    else:
        statements = (
            _body_rows(),
            _component_rows(),
            _new_draft_rows("body", CatalogRevision.body_id, name_field="name"),
            _new_draft_rows(
                "component",
                CatalogRevision.component_id,
                name_field="name",
            ),
        )
    return union_all(*statements).subquery("catalog_inventory")


def _literal_search(value: str) -> str:
    return value.replace("\\", "\\\\").replace("%", "\\%").replace("_", "\\_")


def filtered_inventory_query(query: InventoryQuery):
    source = _inventory_source(query.section)
    filters = []
    if query.publication != "all":
        filters.append(source.c.publication_state == query.publication)
    if query.category is not None:
        if query.category == "body":
            filters.append(source.c.resource_kind == "body")
        elif query.category == "guitar":
            filters.append(source.c.resource_kind == "guitar")
        else:
            filters.extend(
                (
                    source.c.resource_kind == "component",
                    source.c.category == query.category,
                )
            )
    if query.search:
        pattern = f"%{_literal_search(query.search)}%"
        filters.append(
            or_(
                source.c.code.ilike(pattern, escape="\\"),
                source.c.name.ilike(pattern, escape="\\"),
                source.c.brand.ilike(pattern, escape="\\"),
                source.c.category.ilike(pattern, escape="\\"),
            )
        )
    return select(source).where(*filters).subquery("filtered_inventory")


def inventory_page_rows(db: Session, query: InventoryQuery):
    filtered = filtered_inventory_query(query)
    total = db.execute(select(func.count()).select_from(filtered)).scalar_one()

    if query.sort == "updated":
        primary_sort = filtered.c.updated_at.desc().nullslast()
    elif query.sort == "price_asc":
        primary_sort = filtered.c.sale_price.asc().nullslast()
    elif query.sort == "price_desc":
        primary_sort = filtered.c.sale_price.desc().nullslast()
    else:
        primary_sort = func.lower(filtered.c.name).asc().nullslast()

    rows = (
        db.execute(
            select(filtered)
            .order_by(
                primary_sort,
                filtered.c.resource_kind.asc(),
                filtered.c.stable_key.asc(),
            )
            .offset((query.page - 1) * 20)
            .limit(20)
        )
        .mappings()
        .all()
    )
    return rows, total
