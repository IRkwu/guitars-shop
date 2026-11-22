from __future__ import annotations

from dataclasses import dataclass

from sqlalchemy import func
from sqlalchemy.orm import Session

from app.domain.catalog import stable_catalog_code_predicate
from app.models.guitar import Guitar
from app.models.wishlist import Wishlist


@dataclass(frozen=True, slots=True)
class WishlistAggregateRow:
    code: str
    display_name: str
    sale_price: object
    stock: int
    image_link: str | None
    is_active: bool
    is_custom: bool
    brand: str | None = None
    model: str | None = None


@dataclass(frozen=True, slots=True)
class WishlistPageResult:
    items: list[WishlistAggregateRow]
    total: int


def get_active_guitar_by_code(session: Session, *, code: str) -> Guitar | None:
    return (
        session.query(Guitar)
        .filter(
            Guitar.code == code,
            Guitar.is_active.is_(True),
            Guitar.is_custom.is_(False),
        )
        .first()
    )


def get_guitar_by_code(session: Session, *, code: str) -> Guitar | None:
    return session.query(Guitar).filter(Guitar.code == code).first()


def get_item_for_owner_and_guitar(
    session: Session,
    *,
    owner_id: int,
    guitar_id: int,
) -> Wishlist | None:
    return (
        session.query(Wishlist)
        .filter(
            Wishlist.user_id == owner_id,
            Wishlist.guitar_id == guitar_id,
        )
        .first()
    )


def create_item(
    session: Session,
    *,
    owner_id: int,
    guitar: Guitar,
) -> Wishlist:
    item = Wishlist(
        user_id=owner_id,
        guitar_id=guitar.id,
    )
    session.add(item)
    session.flush()
    return item


def delete_item(session: Session, *, item: Wishlist) -> None:
    session.delete(item)
    session.flush()


def display_name(model: object, brand: object) -> str:
    if isinstance(brand, str) and isinstance(model, str) and brand and model:
        return f"{brand} {model}"
    if isinstance(model, str) and model:
        return model
    if isinstance(brand, str) and brand:
        return brand
    return "Guitar"


def _aggregate_columns():
    return (
        Guitar.code,
        Guitar.model,
        Guitar.brand,
        Guitar.sale_price,
        Guitar.stock,
        Guitar.image_link,
        Guitar.is_active,
        Guitar.is_custom,
    )


def _valid_code_filters():
    return stable_catalog_code_predicate(Guitar.code)


def list_for_owner(
    session: Session,
    *,
    owner_id: int,
    page: int,
    page_size: int,
) -> WishlistPageResult:
    query = (
        session.query(*_aggregate_columns())
        .join(Wishlist, Wishlist.guitar_id == Guitar.id)
        .filter(Wishlist.user_id == owner_id, *_valid_code_filters())
    )
    total = (
        session.query(func.count(Wishlist.id))
        .join(Guitar, Guitar.id == Wishlist.guitar_id)
        .filter(Wishlist.user_id == owner_id, *_valid_code_filters())
        .scalar()
        or 0
    )
    rows = (
        query.order_by(Wishlist.created_at.asc(), Wishlist.id.asc())
        .offset((page - 1) * page_size)
        .limit(page_size)
        .all()
    )
    return WishlistPageResult(
        items=[
            WishlistAggregateRow(
                code=row.code,
                display_name=display_name(row.model, row.brand),
                sale_price=row.sale_price,
                stock=int(row.stock or 0),
                image_link=row.image_link,
                is_active=bool(row.is_active),
                is_custom=bool(row.is_custom),
                brand=row.brand,
                model=row.model,
            )
            for row in rows
        ],
        total=int(total),
    )
