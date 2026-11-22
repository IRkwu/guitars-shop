from typing import ClassVar

from app.core.errors import ApplicationError, JSONValue


class CatalogAdminError(ApplicationError):

    error_code: ClassVar[str]
    error_message: ClassVar[str]
    error_status_code: ClassVar[int]

    def __init__(self, details: dict[str, JSONValue] | None = None) -> None:
        super().__init__(
            code=self.error_code,
            message=self.error_message,
            status_code=self.error_status_code,
            details={} if details is None else details,
        )


class CatalogRevisionStaleError(CatalogAdminError):
    error_code = "catalog_revision_stale"
    error_message = "The catalog revision is stale; reload before saving."
    error_status_code = 409


class CatalogLiveConflictError(CatalogAdminError):
    error_code = "catalog_live_conflict"
    error_message = "The live catalog record changed; review and rebase the draft."
    error_status_code = 409


class CatalogStockConflictError(CatalogAdminError):
    error_code = "catalog_stock_conflict"
    error_message = "The live stock value changed; review the current inventory."
    error_status_code = 409


class CatalogIdentityConflictError(CatalogAdminError):
    error_code = "catalog_identity_conflict"
    error_message = "The catalog identity conflicts with an existing record or draft."
    error_status_code = 409


class CatalogRevisionClosedError(CatalogAdminError):
    error_code = "catalog_revision_closed"
    error_message = "The catalog revision is closed and cannot be changed."
    error_status_code = 409


class CatalogCompatibilityInvalidError(CatalogAdminError):
    error_code = "catalog_compatibility_invalid"
    error_message = "The catalog compatibility data is invalid."
    error_status_code = 422


class CatalogPayloadInvalidError(CatalogAdminError):
    error_code = "catalog_payload_invalid"
    error_message = "The catalog payload is incomplete or invalid."
    error_status_code = 422


class CatalogRequestTooLargeError(CatalogAdminError):
    error_code = "catalog_request_too_large"
    error_message = "The catalog request body exceeds the supported size."
    error_status_code = 413

    def __init__(self, limit: int) -> None:
        super().__init__({"limit_bytes": limit})


class CatalogBodyStageInUseError(CatalogAdminError):
    error_code = "catalog_body_stage_in_use"
    error_message = "The body stage is required by active compatible components."
    error_status_code = 409


class CatalogMediaUnavailableError(CatalogAdminError):
    error_code = "catalog_media_unavailable"
    error_message = "Catalog image storage is unavailable."
    error_status_code = 503


class CatalogImageInvalidError(CatalogAdminError):
    error_code = "catalog_image_invalid"
    error_message = "The uploaded image is invalid or unsupported."
    error_status_code = 422


class CatalogGalleryUpgradeRequiredError(CatalogAdminError):
    error_code = "catalog_gallery_upgrade_required"
    error_message = "Use the guitar gallery editor to change a multi-photo gallery."
    error_status_code = 409


class CatalogImageTooLargeError(CatalogAdminError):
    error_code = "catalog_image_too_large"
    error_message = "The uploaded image exceeds the supported size."
    error_status_code = 413


class CatalogUploadFailedError(CatalogAdminError):
    error_code = "catalog_upload_failed"
    error_message = "The catalog image upload could not be completed."
    error_status_code = 502


class CatalogPendingRevisionError(CatalogAdminError):
    error_code = "catalog_pending_revision"
    error_message = "Publish or discard the open draft before changing availability."
    error_status_code = 409
