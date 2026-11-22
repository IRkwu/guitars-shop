from __future__ import annotations

from collections.abc import Mapping
from dataclasses import dataclass
from decimal import Decimal

from sqlalchemy import exists, func, select
from sqlalchemy.orm import Session

from app.domain.catalog import stable_catalog_code_predicate
from app.domain.commerce import OrderStatus
from app.models.guitar import Guitar
from app.models.order import Order
from app.models.order_detail import OrderDetail
from app.models.review import Review
from app.models.user import User


@dataclass(frozen=True, slots=True)
class PublicReviewRow:
    review_id: int
    guitar_id: int
    code: str
    rating: int
    comment: str | None
    created_at: object
    updated_at: object
    author_display_name: str


@dataclass(frozen=True, slots=True)
class OwnerReviewRow:
    review_id: int
    guitar_id: int
    code: str
    model: str | None
    brand: str | None
    sale_price: object
    stock: int
    image_link: str | None
    is_active: bool
    is_custom: bool
    rating: int
    comment: str | None
    created_at: object
    updated_at: object


@dataclass(frozen=True, slots=True)
class PublicReviewPageResult:
    items: list[PublicReviewRow]
    total: int
    average_rating: Decimal


@dataclass(frozen=True, slots=True)
class OwnerReviewPageResult:
    items: list[OwnerReviewRow]
    total: int


@dataclass(frozen=True, slots=True)
class ReviewEntityRow:
    review: Review
    guitar: Guitar
    author_display_name: str


def _author_display_name(first_name: object, _last_name: object) -> str:
    display_name = first_name.strip() if isinstance(first_name, str) else ""
    return display_name or "Customer"


def _valid_guitar_code_filters():
    return stable_catalog_code_predicate(Guitar.code)


def get_reviewable_guitar_by_code(session: Session, *, code: str) -> Guitar | None:
    return (
        session.query(Guitar)
        .filter(
            Guitar.code == code,
            Guitar.is_custom.is_(False),
        )
        .first()
    )


def get_public_guitar_by_code(session: Session, *, code: str) -> Guitar | None:
    return (
        session.query(Guitar)
        .filter(
            Guitar.code == code,
            Guitar.is_active.is_(True),
            Guitar.is_custom.is_(False),
        )
        .first()
    )


def get_review_by_owner_and_guitar(
    session: Session,
    *,
    owner_id: int,
    guitar_id: int,
) -> Review | None:
    return (
        session.query(Review)
        .filter(
            Review.user_id == owner_id,
            Review.guitar_id == guitar_id,
        )
        .first()
    )


def owner_has_delivered_guitar(
    session: Session,
    *,
    owner_id: int,
    guitar_code: str,
) -> bool:
    delivered_line = exists(
        select(1)
        .select_from(OrderDetail)
        .join(Order, Order.id == OrderDetail.order_id)
        .where(
            Order.user_id == owner_id,
            Order.status == OrderStatus.DELIVERED.value,
            OrderDetail.item_type == "guitar",
            OrderDetail.item_code == guitar_code,
        )
    )
    return bool(session.query(delivered_line).scalar())


def create_review(
    session: Session,
    *,
    owner_id: int,
    guitar: Guitar,
    values: Mapping[str, object],
) -> Review:
    review = Review(
        user_id=owner_id,
        guitar_id=guitar.id,
        **dict(values),
    )
    session.add(review)
    session.flush()
    return review


def get_review_entity_for_owner(
    session: Session,
    *,
    owner_id: int,
    review_id: int,
    include_deleted: bool = False,
) -> ReviewEntityRow | None:
    query = (
        session.query(Review, Guitar, User.first_name, User.last_name)
        .join(Guitar, Guitar.id == Review.guitar_id)
        .join(User, User.id == Review.user_id)
        .filter(
            Review.id == review_id,
            Review.user_id == owner_id,
        )
    )
    if not include_deleted:
        query = query.filter(Review.deleted_at.is_(None))
    row = query.first()
    if row is None:
        return None
    review, guitar, first_name, last_name = row
    return ReviewEntityRow(
        review=review,
        guitar=guitar,
        author_display_name=_author_display_name(first_name, last_name),
    )


def update_review(
    session: Session,
    *,
    review: Review,
    values: Mapping[str, object],
) -> Review:
    for field_name, value in values.items():
        setattr(review, field_name, value)
    session.flush()
    return review


def soft_delete_review(session: Session, *, review: Review, deleted_at: object) -> None:
    review.deleted_at = deleted_at
    session.flush()


def list_public_reviews(
    session: Session,
    *,
    guitar_id: int,
    page: int,
    page_size: int,
) -> PublicReviewPageResult:
    filters = (
        Review.guitar_id == guitar_id,
        Review.is_visible.is_(True),
        Review.deleted_at.is_(None),
    )
    total, average = (
        session.query(
            func.count(Review.id),
            func.avg(Review.rating),
        )
        .join(Guitar, Guitar.id == Review.guitar_id)
        .filter(*filters, *_valid_guitar_code_filters())
        .one()
    )
    rows = (
        session.query(
            Review.id,
            Review.guitar_id,
            Guitar.code,
            Review.rating,
            Review.comment,
            Review.created_at,
            Review.updated_at,
            User.first_name,
            User.last_name,
        )
        .join(Guitar, Guitar.id == Review.guitar_id)
        .join(User, User.id == Review.user_id)
        .filter(*filters, *_valid_guitar_code_filters())
        .order_by(Review.created_at.desc(), Review.id.desc())
        .offset((page - 1) * page_size)
        .limit(page_size)
        .all()
    )
    return PublicReviewPageResult(
        items=[
            PublicReviewRow(
                review_id=row.id,
                guitar_id=row.guitar_id,
                code=row.code,
                rating=row.rating,
                comment=row.comment,
                created_at=row.created_at,
                updated_at=row.updated_at,
                author_display_name=_author_display_name(
                    row.first_name,
                    row.last_name,
                ),
            )
            for row in rows
        ],
        total=int(total or 0),
        average_rating=Decimal("0") if average is None else Decimal(str(average)),
    )


def list_owner_reviews(
    session: Session,
    *,
    owner_id: int,
    page: int,
    page_size: int,
) -> OwnerReviewPageResult:
    query = (
        session.query(
            Review.id,
            Review.guitar_id,
            Guitar.code,
            Guitar.model,
            Guitar.brand,
            Guitar.sale_price,
            Guitar.stock,
            Guitar.image_link,
            Guitar.is_active,
            Guitar.is_custom,
            Review.rating,
            Review.comment,
            Review.created_at,
            Review.updated_at,
        )
        .join(Guitar, Guitar.id == Review.guitar_id)
        .filter(
            Review.user_id == owner_id,
            Review.deleted_at.is_(None),
            *_valid_guitar_code_filters(),
        )
    )
    total = (
        session.query(func.count(Review.id))
        .join(Guitar, Guitar.id == Review.guitar_id)
        .filter(
            Review.user_id == owner_id,
            Review.deleted_at.is_(None),
            *_valid_guitar_code_filters(),
        )
        .scalar()
        or 0
    )
    rows = (
        query.order_by(Review.created_at.desc(), Review.id.desc())
        .offset((page - 1) * page_size)
        .limit(page_size)
        .all()
    )
    return OwnerReviewPageResult(
        items=[
            OwnerReviewRow(
                review_id=row.id,
                guitar_id=row.guitar_id,
                code=row.code,
                model=row.model,
                brand=row.brand,
                sale_price=row.sale_price,
                stock=int(row.stock or 0),
                image_link=row.image_link,
                is_active=bool(row.is_active),
                is_custom=bool(row.is_custom),
                rating=row.rating,
                comment=row.comment,
                created_at=row.created_at,
                updated_at=row.updated_at,
            )
            for row in rows
        ],
        total=int(total),
    )
