from datetime import datetime
from typing import Literal
from uuid import UUID

from pydantic import (
    BaseModel,
    Field,
    StrictBool,
    StrictStr,
    conint,
    constr,
    root_validator,
    validator,
)

from app.domain.catalog import CUSTOMIZER_COMPONENT_TYPES
from app.domain.money import CLP_MAX
from app.modules.catalog_admin.gallery_schemas import GalleryWrite
from app.modules.catalog_admin.gallery_values import (
    asset_photo_id,
    is_asset_photo_id,
    is_legacy_photo_id,
    require_gallery_shape,
)

ResourceKind = Literal["guitar", "body", "component"]
RevisionStatus = Literal["open", "published", "discarded"]
PublicationState = Literal["draft", "published", "inactive"]
CatalogCategory = Literal[
    "guitar",
    "body",
    "neck",
    "headstock",
    "frets",
    "pickup",
    "electronics",
    "potentiometer",
    "jack",
    "bridge",
]
ComponentType = Literal[
    "neck",
    "headstock",
    "frets",
    "pickup",
    "electronics",
    "potentiometer",
    "jack",
    "bridge",
]
RevisionVersion = conint(strict=True, ge=1)
StockValue = conint(strict=True, ge=0, le=2_147_483_647)
CLPValue = conint(strict=True, ge=0, le=CLP_MAX)
PageNumber = conint(ge=1)
PageSize = conint(ge=1)
CatalogCode = constr(
    strict=True,
    min_length=1,
    max_length=100,
    regex=r"^[a-z0-9]+(-[a-z0-9]+)*\Z",
)
ImageLink = constr(strict=True, max_length=8192)
ComponentName = constr(strict=True, min_length=2, max_length=100)
BodyName = constr(strict=True, min_length=2, max_length=200)


class StrictModel(BaseModel):
    class Config:
        extra = "forbid"


class ExpectedVersion(StrictModel):
    expected_version: RevisionVersion


class SaveRevision(ExpectedVersion):
    data: dict[str, object]
    primary_asset_id: UUID | None = None
    gallery: GalleryWrite | None = None

    @root_validator(pre=True)
    def reject_explicit_null_gallery(cls, values: object) -> object:
        if isinstance(values, dict) and "gallery" in values and values["gallery"] is None:
            raise ValueError("gallery must be omitted or an object, not null.")
        return values


class MediaUploadQuery(StrictModel):
    expected_version: conint(strict=True, ge=1, le=2_147_483_647)

    @validator("expected_version", pre=True)
    def parse_query_version(cls, value: object) -> int:
        if (
            type(value) is not str
            or not value
            or len(value) > 10
            or not value.isascii()
            or not value.isdigit()
        ):
            raise ValueError("expected_version must be a positive integer.")
        return int(value)


class CreateRevision(StrictModel):
    revision_id: UUID
    resource_kind: ResourceKind
    data: dict[str, object]

    @root_validator(skip_on_failure=True)
    def validate_draft_data(cls, values: dict[str, object]) -> dict[str, object]:
        from app.modules.catalog_admin.payloads import validate_draft_payload

        values["data"] = validate_draft_payload(
            values["resource_kind"],
            values["data"],
        )
        return values


class OpenRevisionRequest(StrictModel):
    pass


class AvailabilityRequest(StrictModel):

    is_active: StrictBool


class PublishRevision(ExpectedVersion):
    pass


class DiscardRevision(ExpectedVersion):
    pass


class RestoreRevision(ExpectedVersion):
    pass


class RebaseRevision(ExpectedVersion):
    reviewed_live_token: StrictStr
    resolved_data: dict[str, object]
    primary_asset_id: UUID | None = None
    gallery: GalleryWrite | None = None

    @root_validator(pre=True)
    def reject_explicit_null_gallery(cls, values: object) -> object:
        if isinstance(values, dict) and "gallery" in values and values["gallery"] is None:
            raise ValueError("gallery must be omitted or an object, not null.")
        return values


class InventoryQuery(StrictModel):
    section: Literal["guitars", "components"]
    page: PageNumber = 1
    page_size: PageSize = 20
    search: constr(strict=True, max_length=100) | None = None
    publication: Literal["all", "draft", "published", "inactive"] = "all"
    category: CatalogCategory | None = None
    sort: Literal["name", "updated", "price_asc", "price_desc"] = "name"

    @validator("page_size")
    def fixed_page_size(cls, value: int) -> int:
        if value != 20:
            raise ValueError("page_size must be 20.")
        return value

    @root_validator(skip_on_failure=True)
    def category_matches_section(cls, values: dict[str, object]) -> dict[str, object]:
        section = values.get("section")
        category = values.get("category")
        if section == "guitars" and category not in (None, "guitar"):
            raise ValueError("category must match the guitars section.")
        if section == "components" and category == "guitar":
            raise ValueError("category must match the components section.")
        return values


class BodyOptionsQuery(StrictModel):
    page: PageNumber = 1
    page_size: PageSize = 20
    search: constr(strict=True, max_length=100) | None = None
    category: ComponentType | None = None

    @validator("page_size")
    def fixed_page_size(cls, value: int) -> int:
        if value != 20:
            raise ValueError("page_size must be 20.")
        return value


class AssetRead(StrictModel):
    id: UUID
    revision_id: UUID
    mime_type: Literal["image/jpeg", "image/png", "image/webp"]
    byte_size: conint(strict=True, ge=1, le=5_242_880)
    width: conint(strict=True, ge=1)
    height: conint(strict=True, ge=1)
    preview_path: StrictStr

    @root_validator
    def image_pixels_within_limit(cls, values: dict[str, object]) -> dict[str, object]:
        width = values.get("width")
        height = values.get("height")
        if isinstance(width, int) and isinstance(height, int) and width * height > 16_000_000:
            raise ValueError("Image dimensions exceed the supported pixel count.")
        return values


class PublicationRead(StrictModel):
    revision_id: UUID
    revision_version: RevisionVersion
    resource_kind: ResourceKind
    code: CatalogCode
    publication_state: Literal["published"]
    published_at: datetime


class RevisionRead(StrictModel):
    id: UUID
    resource_kind: ResourceKind
    code: CatalogCode | None = None
    status: RevisionStatus
    version: RevisionVersion
    data: dict[str, object]
    baseline_data: dict[str, object] | None = None
    baseline_stock: StockValue | None = None
    primary_asset: AssetRead | None = None
    created_at: datetime
    updated_at: datetime
    publication_result: PublicationRead | None = None

    @root_validator(skip_on_failure=True)
    def validate_kind_payloads(cls, values: dict[str, object]) -> dict[str, object]:
        from app.modules.catalog_admin.payloads import (
            validate_draft_payload,
            validate_publish_payload,
        )

        resource_kind = values["resource_kind"]
        if values["status"] == "published":
            if values.get("code") is None or values.get("publication_result") is None:
                raise ValueError("Published revisions require a code and publication result.")
            values["data"] = validate_publish_payload(resource_kind, values["data"])
        else:
            values["data"] = validate_draft_payload(resource_kind, values["data"])
        baseline_data = values.get("baseline_data")
        if baseline_data is not None:
            values["baseline_data"] = validate_draft_payload(
                resource_kind,
                baseline_data,
            )
        primary_asset = values.get("primary_asset")
        if (
            primary_asset is not None
            and primary_asset.revision_id != values["id"]
            and resource_kind != "guitar"
        ):
            baseline_data = values.get("baseline_data")
            data = values["data"]
            if baseline_data is None or data.get("image_link") != baseline_data.get("image_link"):
                raise ValueError("A historical primary_asset must retain its baseline image link.")
        publication_result = values.get("publication_result")
        if publication_result is not None and (
            publication_result.revision_id != values["id"]
            or publication_result.revision_version != values["version"]
            or publication_result.resource_kind != resource_kind
            or publication_result.code != values.get("code")
        ):
            raise ValueError("publication_result must describe this revision.")
        return values


class ResourceDetail(StrictModel):
    resource_kind: ResourceKind
    code: CatalogCode
    live_data: dict[str, object]
    open_revision: RevisionRead | None = None
    current_live_token: StrictStr

    @root_validator(skip_on_failure=True)
    def validate_live_payload(cls, values: dict[str, object]) -> dict[str, object]:
        from app.modules.catalog_admin.payloads import validate_publish_payload

        values["live_data"] = validate_publish_payload(
            values["resource_kind"],
            values["live_data"],
        )
        open_revision = values.get("open_revision")
        if open_revision is not None and (
            open_revision.status != "open"
            or open_revision.resource_kind != values["resource_kind"]
            or open_revision.code != values["code"]
        ):
            raise ValueError("open_revision must describe this catalog identity.")
        return values


GalleryPhotoId = constr(strict=True, max_length=80)
GalleryAltText = constr(strict=True, max_length=200)
GalleryPhotoURL = constr(strict=True, min_length=1, max_length=8192)


class AdminGalleryPhotoRead(StrictModel):
    id: GalleryPhotoId
    asset: AssetRead | None = Field(...)
    image_link: ImageLink | None = Field(...)
    alt_text: GalleryAltText

    @property
    def asset_id(self) -> UUID | None:

        return None if self.asset is None else self.asset.id

    @root_validator(skip_on_failure=True)
    def require_one_origin(cls, values: dict[str, object]) -> dict[str, object]:
        photo_id = values["id"]
        asset = values["asset"]
        image_link = values["image_link"]
        if asset is not None:
            if image_link is not None or photo_id != asset_photo_id(asset.id):
                raise ValueError("managed gallery photos require only their matching asset origin.")
        elif image_link is None or not is_legacy_photo_id(photo_id):
            raise ValueError("legacy gallery photos require a valid ID and image link.")
        return values


class AdminGalleryRead(StrictModel):
    photos: list[AdminGalleryPhotoRead]
    cover_id: StrictStr | None = Field(...)

    @validator("photos", pre=True)
    def require_photo_array(cls, value: object) -> object:
        if type(value) is not list:
            raise ValueError("gallery photos must be an array.")
        return value

    @root_validator(skip_on_failure=True)
    def validate_shape(cls, values: dict[str, object]) -> dict[str, object]:
        values["photos"] = require_gallery_shape(values["photos"], values["cover_id"])
        return values


class PublicGalleryPhotoRead(StrictModel):
    id: GalleryPhotoId
    url: GalleryPhotoURL
    alt_text: GalleryAltText

    @validator("id")
    def require_stable_photo_id(cls, value: str) -> str:
        if not is_asset_photo_id(value) and not is_legacy_photo_id(value):
            raise ValueError("gallery photo id is invalid.")
        return value

    @property
    def asset_id(self) -> UUID | None:
        return UUID(self.id.removeprefix("asset:")) if self.id.startswith("asset:") else None


class PublicGalleryRead(StrictModel):
    photos: list[PublicGalleryPhotoRead]
    cover_id: StrictStr | None = Field(...)

    @validator("photos", pre=True)
    def require_photo_array(cls, value: object) -> object:
        if type(value) is not list:
            raise ValueError("gallery photos must be an array.")
        return value

    @root_validator(skip_on_failure=True)
    def validate_shape(cls, values: dict[str, object]) -> dict[str, object]:
        values["photos"] = require_gallery_shape(values["photos"], values["cover_id"])
        return values


class GalleryRevisionRead(RevisionRead):

    gallery_available: StrictBool = False
    gallery: AdminGalleryRead | None = None
    baseline_gallery: AdminGalleryRead | None = None

    @root_validator(skip_on_failure=True)
    def validate_gallery_projection(cls, values: dict[str, object]) -> dict[str, object]:
        available = values["gallery_available"]
        gallery = values["gallery"]
        resource_kind = values["resource_kind"]
        baseline_gallery = values["baseline_gallery"]
        if available != (gallery is not None):
            raise ValueError("gallery must be an object exactly when it is available.")
        if available and resource_kind != "guitar":
            raise ValueError("galleries are available only for guitars.")
        if resource_kind != "guitar" and baseline_gallery is not None:
            raise ValueError("only guitar revisions have a baseline gallery.")
        baseline_data = values.get("baseline_data")
        if resource_kind == "guitar" and baseline_data is None and baseline_gallery is not None:
            raise ValueError("a new guitar revision cannot have a baseline gallery.")
        if resource_kind == "guitar" and available and baseline_data is not None and baseline_gallery is None:
            raise ValueError("an existing guitar revision requires a baseline gallery.")
        if resource_kind == "guitar" and available:
            primary_asset = values.get("primary_asset")
            if primary_asset is not None and primary_asset.revision_id != values["id"]:
                gallery_photos = gallery.photos if gallery is not None else []
                cover = next(
                    (photo for photo in gallery_photos if photo.id == gallery.cover_id),
                    None,
                )
                if cover is None or cover.asset is None or cover.asset.id != primary_asset.id:
                    raise ValueError("A historical guitar asset must be the validated gallery cover.")
        return values


class ResourceGalleryDetail(ResourceDetail):

    open_revision: GalleryRevisionRead | None = None
    gallery_available: StrictBool = False
    live_gallery: AdminGalleryRead | None = None

    @root_validator(skip_on_failure=True)
    def validate_gallery_projection(cls, values: dict[str, object]) -> dict[str, object]:
        available = values["gallery_available"]
        live_gallery = values["live_gallery"]
        if available != (live_gallery is not None):
            raise ValueError("live_gallery must be an object exactly when it is available.")
        if available and values["resource_kind"] != "guitar":
            raise ValueError("galleries are available only for guitars.")
        return values


class InventoryItem(StrictModel):
    resource_kind: ResourceKind
    code: CatalogCode | None = None
    name: constr(strict=True, min_length=2, max_length=200) | None = None
    category: CatalogCategory | None = None
    brand: constr(strict=True, min_length=2, max_length=50) | None = None
    sale_price: CLPValue | None = None
    stock: StockValue | None = None
    image_link: ImageLink | None = None
    publication_state: PublicationState
    published: StrictBool
    draft: StrictBool
    has_pending_changes: StrictBool
    revision_id: UUID | None = None
    revision_version: RevisionVersion | None = None
    updated_at: datetime | None = None


class InventoryPage(StrictModel):
    items: list[InventoryItem]
    page: PageNumber
    page_size: PageSize
    total: conint(strict=True, ge=0)

    @root_validator(skip_on_failure=True)
    def paired_revision_fields(cls, values: dict[str, object]) -> dict[str, object]:
        for item in values["items"]:
            if (item.revision_id is None) != (item.revision_version is None):
                raise ValueError("revision_id and revision_version must be present together.")
        return values


class BodyOption(StrictModel):
    code: CatalogCode
    name: BodyName
    is_active: StrictBool
    stage_requirements: dict[StrictStr, Literal["required", "optional"]]

    @validator("stage_requirements", pre=True)
    def validate_stage_requirements(
        cls,
        value: object,
    ) -> dict[str, str]:
        if type(value) is not dict:
            raise ValueError("stage_requirements must be an object.")
        permitted_types = set(CUSTOMIZER_COMPONENT_TYPES)
        if any(type(key) is not str or key not in permitted_types for key in value):
            raise ValueError("stage_requirements contains an unsupported component type.")
        if any(type(requirement) is not str for requirement in value.values()):
            raise ValueError("stage_requirements values must be strings.")
        return value


class BodyOptionPage(StrictModel):
    items: list[BodyOption]
    page: PageNumber
    page_size: PageSize
    total: conint(strict=True, ge=0)


class MediaCapabilities(StrictModel):
    available: StrictBool
    provider: StrictStr | None
    reason: Literal[
        "disabled",
        "configuration_missing",
        "dependencies_missing",
        "available",
    ]
    max_bytes: Literal[5_242_880]
    max_pixels: Literal[16_000_000]
    allowed_mime_types: list[Literal["image/jpeg", "image/png", "image/webp"]]

    @validator("allowed_mime_types")
    def validate_allowed_mime_types(
        cls,
        value: list[str],
    ) -> list[str]:
        if value != ["image/jpeg", "image/png", "image/webp"]:
            raise ValueError("allowed_mime_types must use the supported ordered list.")
        return value
