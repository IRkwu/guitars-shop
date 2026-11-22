from uuid import UUID

from pydantic import BaseModel, Field, StrictStr, constr, root_validator, validator

from app.modules.catalog_admin.gallery_values import (
    asset_photo_id,
    is_legacy_photo_id,
    require_gallery_shape,
)

PhotoId = constr(strict=True, max_length=80)
AltText = constr(strict=True, max_length=200)


class GalleryStrictModel(BaseModel):
    class Config:
        extra = "forbid"


class PhotoWrite(GalleryStrictModel):
    id: PhotoId
    asset_id: UUID | None = Field(...)
    alt_text: AltText = ""

    @validator("asset_id", pre=True)
    def require_uuid_or_null(cls, value: object) -> object:
        if value is not None and type(value) is not str and not isinstance(value, UUID):
            raise ValueError("asset_id must be a UUID string or null.")
        return value

    @root_validator(skip_on_failure=True)
    def stable_id_matches_origin(cls, values: dict[str, object]) -> dict[str, object]:
        photo_id = values["id"]
        asset_id = values["asset_id"]
        if asset_id is None:
            if not is_legacy_photo_id(photo_id):
                raise ValueError("legacy photo id is invalid")
        elif photo_id != asset_photo_id(asset_id):
            raise ValueError("gallery photo id must match its asset")
        return values


class GalleryWrite(GalleryStrictModel):
    photos: list[PhotoWrite]
    cover_id: StrictStr | None = Field(...)

    @validator("photos", pre=True)
    def require_json_array(cls, value: object) -> object:
        if type(value) is not list:
            raise ValueError("gallery photos must be an array.")
        return value

    @root_validator(skip_on_failure=True)
    def validate_shape(cls, values: dict[str, object]) -> dict[str, object]:
        values["photos"] = require_gallery_shape(values["photos"], values["cover_id"])
        return values
