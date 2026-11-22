from __future__ import annotations

from collections.abc import Callable
from datetime import datetime, timezone
from decimal import Decimal
from typing import TypeVar

from sqlalchemy.exc import CompileError, IntegrityError
from sqlalchemy.orm import Session

from app.core.errors import (
    ConflictError,
    ResourceNotFoundError,
    ReviewDataConflictError,
    ReviewExistsError,
    ReviewNotEligibleError,
)
from app.core.integrity import is_expected_unique_violation
from app.database.session import rollback_safely
from app.models.review import Review
from app.modules.catalog.schemas import normalize_catalog_clp

from . import repository
from .schemas import (
    OwnerReviewPage,
    OwnerReviewRead,
    PublicReviewPage,
    PublicReviewRead,
    ReviewCreate,
    ReviewEligibilityRead,
    ReviewEligibilityStatus,
    ReviewGuitarSummary,
    ReviewPatch,
    ReviewRead,
    validate_review_code,
)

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
            constraint_name="uq_reviews_user_guitar",
            table_name="reviews",
        ):
            raise ReviewExistsError() from error
        raise ConflictError({"resource": "review", "reason": "data_conflict"}) from error
    finally:
        if not committed:
            rollback_safely(session)


def _validate_pagination(page: int, page_size: int) -> None:
    if page < 1:
        raise ValueError("page must be greater than or equal to 1")
    if not 1 <= page_size <= 100:
        raise ValueError("page_size must be between 1 and 100")


def _display_name(model: object, brand: object) -> str:
    if isinstance(brand, str) and isinstance(model, str) and brand and model:
        return f"{brand} {model}"
    if isinstance(model, str) and model:
        return model
    if isinstance(brand, str) and brand:
        return brand
    return "Guitar"


def _sale_price(value: object, *, code: str) -> int:
    try:
        normalized = normalize_catalog_clp(value)
        if not isinstance(normalized, int):
            raise TypeError("sale_price must be an integer")
        return normalized
    except (TypeError, ValueError):
        raise ConflictError({"resource": "review", "code": code}) from None


def _to_write_read(review: Review, *, code: str) -> ReviewRead:
    return ReviewRead(
        review_id=int(review.id),
        code=code,
        rating=int(review.rating),
        comment=review.comment,
        created_at=getattr(review, "created_at", None),
        updated_at=getattr(review, "updated_at", None),
    )


def _to_public_read(row: repository.PublicReviewRow) -> PublicReviewRead:
    return PublicReviewRead(
        review_id=row.review_id,
        code=row.code,
        rating=row.rating,
        comment=row.comment,
        created_at=row.created_at,
        updated_at=row.updated_at,
        author_display_name=row.author_display_name,
    )


def _to_owner_read(row: repository.OwnerReviewRow) -> OwnerReviewRead:
    return OwnerReviewRead(
        review_id=row.review_id,
        guitar=ReviewGuitarSummary(
            code=row.code,
            display_name=_display_name(row.model, row.brand),
            sale_price=_sale_price(row.sale_price, code=row.code),
            stock=row.stock,
            image_link=row.image_link,
            available=bool(row.is_active and not row.is_custom and row.stock > 0),
        ),
        rating=row.rating,
        comment=row.comment,
        created_at=row.created_at,
        updated_at=row.updated_at,
    )


def list_public_reviews(
    session: Session,
    *,
    guitar_code: str,
    page: int,
    page_size: int,
) -> PublicReviewPage:
    _validate_pagination(page, page_size)
    code = validate_review_code(guitar_code)
    guitar = repository.get_public_guitar_by_code(session, code=code)
    if guitar is None:
        raise ResourceNotFoundError("guitar")
    try:
        result = repository.list_public_reviews(
            session,
            guitar_id=guitar.id,
            page=page,
            page_size=page_size,
        )
    except CompileError as error:
        raise ConflictError(
            {"resource": "review", "reason": "catalog_code_data_conflict"}
        ) from error
    average = float(result.average_rating.quantize(Decimal("0.01")))
    return PublicReviewPage(
        items=[_to_public_read(item) for item in result.items],
        page=page,
        page_size=page_size,
        total=result.total,
        average_rating=average,
    )


def list_owner_reviews(
    session: Session,
    *,
    owner_id: int,
    page: int,
    page_size: int,
) -> OwnerReviewPage:
    _validate_pagination(page, page_size)
    try:
        result = repository.list_owner_reviews(
            session,
            owner_id=owner_id,
            page=page,
            page_size=page_size,
        )
    except CompileError as error:
        raise ConflictError(
            {"resource": "review", "reason": "catalog_code_data_conflict"}
        ) from error
    return OwnerReviewPage(
        items=[_to_owner_read(item) for item in result.items],
        page=page,
        page_size=page_size,
        total=result.total,
    )


def create_review(
    session: Session,
    *,
    owner_id: int,
    request: ReviewCreate,
) -> ReviewRead:
    code = validate_review_code(request.code)

    def operation() -> ReviewRead:
        guitar = repository.get_reviewable_guitar_by_code(session, code=code)
        if guitar is None:
            raise ResourceNotFoundError("guitar")
        existing = repository.get_review_by_owner_and_guitar(
            session,
            owner_id=owner_id,
            guitar_id=guitar.id,
        )
        if existing is not None:
            raise ReviewExistsError()
        if not repository.owner_has_delivered_guitar(
            session,
            owner_id=owner_id,
            guitar_code=code,
        ):
            raise ReviewNotEligibleError()
        review = repository.create_review(
            session,
            owner_id=owner_id,
            guitar=guitar,
            values=request.dict(exclude={"code"}),
        )
        return _to_write_read(review, code=code)

    return _run_write(session, operation)


def get_review_eligibility(
    session: Session,
    *,
    owner_id: int,
    guitar_code: str,
) -> ReviewEligibilityRead:
    code = validate_review_code(guitar_code)
    guitar = repository.get_public_guitar_by_code(session, code=code)
    if guitar is None:
        return ReviewEligibilityRead(status=ReviewEligibilityStatus.NOT_ELIGIBLE)

    existing = repository.get_review_by_owner_and_guitar(
        session,
        owner_id=owner_id,
        guitar_id=guitar.id,
    )
    if existing is not None:
        status = (
            ReviewEligibilityStatus.REVIEW_DELETED
            if existing.deleted_at is not None
            else ReviewEligibilityStatus.ALREADY_REVIEWED
        )
        return ReviewEligibilityRead(status=status)

    if repository.owner_has_delivered_guitar(
        session,
        owner_id=owner_id,
        guitar_code=code,
    ):
        return ReviewEligibilityRead(status=ReviewEligibilityStatus.ELIGIBLE)
    return ReviewEligibilityRead(status=ReviewEligibilityStatus.NOT_ELIGIBLE)


def _get_owner_entity(
    session: Session,
    *,
    owner_id: int,
    review_id: int,
) -> repository.ReviewEntityRow:
    entity = repository.get_review_entity_for_owner(
        session,
        owner_id=owner_id,
        review_id=review_id,
    )
    if entity is None:
        raise ResourceNotFoundError("review")
    try:
        persisted_code = getattr(getattr(entity, "guitar", None), "code", None)
        validate_review_code(persisted_code)
    except (TypeError, ValueError):
        raise ReviewDataConflictError() from None
    return entity


def get_owner_review(
    session: Session,
    *,
    owner_id: int,
    review_id: int,
) -> ReviewRead:
    entity = _get_owner_entity(session, owner_id=owner_id, review_id=review_id)
    return _to_write_read(entity.review, code=entity.guitar.code)


def update_review(
    session: Session,
    *,
    owner_id: int,
    review_id: int,
    request: ReviewPatch,
) -> ReviewRead:
    def operation() -> ReviewRead:
        entity = _get_owner_entity(session, owner_id=owner_id, review_id=review_id)
        updated = repository.update_review(
            session,
            review=entity.review,
            values=request.dict(exclude_unset=True),
        )
        return _to_write_read(updated, code=entity.guitar.code)

    return _run_write(session, operation)


def delete_review(
    session: Session,
    *,
    owner_id: int,
    review_id: int,
) -> None:
    def operation() -> None:
        entity = _get_owner_entity(session, owner_id=owner_id, review_id=review_id)
        repository.soft_delete_review(
            session,
            review=entity.review,
            deleted_at=datetime.now(timezone.utc),
        )

    _run_write(session, operation)
