from __future__ import annotations

from pydantic import BaseModel, StrictBool, StrictStr, conint, validator

from app.domain.money import CLP_MAX
from app.modules.catalog.schemas import validate_catalog_code

PositiveStrictInt = conint(strict=True, gt=0)
NonNegativeStrictInt = conint(strict=True, ge=0, le=CLP_MAX)


def validate_wishlist_code(value: object) -> str:
    try:
        return validate_catalog_code(value)
    except ValueError:
        raise ValueError("code must be lowercase kebab-case.") from None


class WishlistItemRead(BaseModel):
    code: StrictStr
    display_name: StrictStr
    brand: StrictStr | None = None
    model: StrictStr | None = None
    sale_price: NonNegativeStrictInt
    stock: NonNegativeStrictInt
    image_link: StrictStr | None = None
    available: StrictBool

    _validate_code = validator("code", pre=True, allow_reuse=True)(validate_wishlist_code)

    class Config:
        extra = "forbid"
        allow_mutation = False


class WishlistPage(BaseModel):
    items: list[WishlistItemRead]
    page: conint(strict=True, ge=1)
    page_size: conint(strict=True, ge=1, le=100)
    total: conint(strict=True, ge=0)

    class Config:
        extra = "forbid"
