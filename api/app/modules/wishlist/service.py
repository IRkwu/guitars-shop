from __future__ import annotations

from collections.abc import Callable
from typing import TypeVar

from sqlalchemy.exc import CompileError, IntegrityError
from sqlalchemy.orm import Session

from app.core.errors import (
    ConflictError,
    ResourceNotFoundError,
    WishlistExistsError,
)
from app.core.integrity import is_expected_unique_violation
from app.database.session import rollback_safely
from app.modules.catalog.schemas import normalize_catalog_clp

from . import repository
from .schemas import WishlistItemRead, WishlistPage, validate_wishlist_code

WriteResult = TypeVar("WriteResult")


def _run_write(
    session: Session,
    operation: Callable[[], WriteResult],
) -> WriteResult:
    committed = False
    try:
        result = operation()
        session.commit()
        committed = True
        return result
    except IntegrityError as error:
        if is_expected_unique_violation(
            error,
            constraint_name="uq_wishlists_user_guitar",
            table_name="wishlists",
        ):
            raise WishlistExistsError() from error
        raise ConflictError({"resource": "wishlist", "reason": "data_conflict"}) from error
    finally:
        if not committed:
            rollback_safely(session)


def _validate_pagination(page: int, page_size: int) -> None:
    if page < 1:
        raise ValueError("page must be greater than or equal to 1")
    if not 1 <= page_size <= 100:
        raise ValueError("page_size must be between 1 and 100")


def _sale_price(value: object, *, code: str) -> int:
    try:
        normalized = normalize_catalog_clp(value)
        if not isinstance(normalized, int):
            raise TypeError("sale_price must be an integer")
        return normalized
    except (TypeError, ValueError):
        raise ConflictError({"resource": "wishlist", "code": code}) from None


def _to_item(row: repository.WishlistAggregateRow) -> WishlistItemRead:
    return WishlistItemRead(
        code=row.code,
        display_name=row.display_name,
        brand=row.brand,
        model=row.model,
        sale_price=_sale_price(row.sale_price, code=row.code),
        stock=row.stock,
        image_link=row.image_link,
        available=bool(row.is_active and not row.is_custom and row.stock > 0),
    )


def list_wishlist(
    session: Session,
    *,
    owner_id: int,
    page: int,
    page_size: int,
) -> WishlistPage:
    _validate_pagination(page, page_size)
    try:
        result = repository.list_for_owner(
            session,
            owner_id=owner_id,
            page=page,
            page_size=page_size,
        )
    except CompileError as error:
        raise ConflictError(
            {"resource": "wishlist", "reason": "catalog_code_data_conflict"}
        ) from error
    return WishlistPage(
        items=[_to_item(item) for item in result.items],
        page=page,
        page_size=page_size,
        total=result.total,
    )


def add_to_wishlist(
    session: Session,
    *,
    owner_id: int,
    guitar_code: str,
) -> WishlistItemRead:
    code = validate_wishlist_code(guitar_code)

    def operation() -> WishlistItemRead:
        guitar = repository.get_active_guitar_by_code(session, code=code)
        if guitar is None:
            raise ResourceNotFoundError("guitar")
        if (
            repository.get_item_for_owner_and_guitar(
                session,
                owner_id=owner_id,
                guitar_id=guitar.id,
            )
            is not None
        ):
            raise WishlistExistsError()
        repository.create_item(session, owner_id=owner_id, guitar=guitar)
        row = repository.WishlistAggregateRow(
            code=guitar.code,
            display_name=repository.display_name(guitar.model, guitar.brand),
            sale_price=guitar.sale_price,
            stock=int(guitar.stock or 0),
            image_link=guitar.image_link,
            is_active=bool(guitar.is_active),
            is_custom=bool(guitar.is_custom),
            brand=guitar.brand,
            model=guitar.model,
        )
        return _to_item(row)

    return _run_write(session, operation)


def remove_from_wishlist(
    session: Session,
    *,
    owner_id: int,
    guitar_code: str,
) -> None:
    code = validate_wishlist_code(guitar_code)

    def operation() -> None:
        guitar = repository.get_guitar_by_code(session, code=code)
        if guitar is None:
            raise ResourceNotFoundError("guitar")
        item = repository.get_item_for_owner_and_guitar(
            session,
            owner_id=owner_id,
            guitar_id=guitar.id,
        )
        if item is None:
            raise ResourceNotFoundError("wishlist")
        repository.delete_item(session, item=item)

    _run_write(session, operation)
