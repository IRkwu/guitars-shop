from __future__ import annotations

from datetime import datetime
from enum import Enum

from pydantic import BaseModel, Field, StrictBool, StrictStr, conint, root_validator, validator

from app.domain.money import CLP_MAX
from app.modules.catalog.schemas import validate_catalog_code

PositiveStrictInt = conint(strict=True, gt=0)
RatingInt = conint(strict=True, ge=1, le=5)
NonNegativeStrictInt = conint(strict=True, ge=0, le=CLP_MAX)


def validate_review_code(value: object) -> str:
    try:
        return validate_catalog_code(value)
    except ValueError:
        raise ValueError("code must be lowercase kebab-case.") from None


def normalize_comment(value: object) -> str | None:
    if value is None:
        return None
    if not isinstance(value, str):
        raise ValueError("comment must be a string or null.")
    normalized = " ".join(value.strip().split())
    return normalized or None


def reject_null_rating(value: object) -> object:
    if value is None:
        raise ValueError("rating cannot be null.")
    return value


class ReviewCreate(BaseModel):
    code: StrictStr = Field(..., min_length=1, max_length=100)
    rating: RatingInt
    comment: StrictStr | None = Field(None, max_length=2000)

    _validate_code = validator("code", pre=True, allow_reuse=True)(validate_review_code)
    _normalize_comment = validator("comment", pre=True, allow_reuse=True)(normalize_comment)

    class Config:
        extra = "forbid"


class ReviewPatch(BaseModel):
    rating: RatingInt | None = None
    comment: StrictStr | None = Field(None, max_length=2000)

    @root_validator(pre=True)
    def reject_empty_patch(cls, values: object) -> object:
        if not isinstance(values, dict) or not values:
            raise ValueError("PATCH body must contain at least one field.")
        return values

    _reject_null_rating = validator("rating", pre=True, allow_reuse=True)(reject_null_rating)
    _normalize_comment = validator("comment", pre=True, allow_reuse=True)(normalize_comment)

    class Config:
        extra = "forbid"
        schema_extra = {"minProperties": 1}


class ReviewRead(BaseModel):
    review_id: PositiveStrictInt
    code: StrictStr
    rating: RatingInt
    comment: StrictStr | None = None
    created_at: datetime | None = None
    updated_at: datetime | None = None

    _validate_code = validator("code", pre=True, allow_reuse=True)(validate_review_code)

    class Config:
        extra = "forbid"
        allow_mutation = False


class ReviewEligibilityStatus(str, Enum):
    ELIGIBLE = "eligible"
    NOT_ELIGIBLE = "not_eligible"
    ALREADY_REVIEWED = "already_reviewed"
    REVIEW_DELETED = "review_deleted"


class ReviewEligibilityRead(BaseModel):
    status: ReviewEligibilityStatus

    class Config:
        extra = "forbid"
        allow_mutation = False


class PublicReviewRead(ReviewRead):
    author_display_name: StrictStr


class PublicReviewPage(BaseModel):
    items: list[PublicReviewRead]
    page: conint(strict=True, ge=1)
    page_size: conint(strict=True, ge=1, le=100)
    total: conint(strict=True, ge=0)
    average_rating: float = Field(..., ge=0, le=5)

    class Config:
        extra = "forbid"


class ReviewGuitarSummary(BaseModel):
    code: StrictStr
    display_name: StrictStr
    sale_price: NonNegativeStrictInt
    stock: NonNegativeStrictInt
    image_link: StrictStr | None = None
    available: StrictBool

    _validate_code = validator("code", pre=True, allow_reuse=True)(validate_review_code)

    class Config:
        extra = "forbid"
        allow_mutation = False


class OwnerReviewRead(BaseModel):
    review_id: PositiveStrictInt
    guitar: ReviewGuitarSummary
    rating: RatingInt
    comment: StrictStr | None = None
    created_at: datetime | None = None
    updated_at: datetime | None = None

    class Config:
        extra = "forbid"
        allow_mutation = False


class OwnerReviewPage(BaseModel):
    items: list[OwnerReviewRead]
    page: conint(strict=True, ge=1)
    page_size: conint(strict=True, ge=1, le=100)
    total: conint(strict=True, ge=0)

    class Config:
        extra = "forbid"
