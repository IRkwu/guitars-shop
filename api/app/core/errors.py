from dataclasses import dataclass, field
from typing import TypeAlias

JSONScalar: TypeAlias = str | int | float | bool | None
JSONValue: TypeAlias = JSONScalar | list["JSONValue"] | dict[str, "JSONValue"]


@dataclass(slots=True)
class ApplicationError(Exception):
    code: str
    message: str
    status_code: int
    details: dict[str, JSONValue] = field(default_factory=dict)


class AuthenticationRequiredError(ApplicationError):
    def __init__(self, details: dict[str, JSONValue] | None = None) -> None:
        super().__init__(
            code="authentication_required",
            message="Authentication is required.",
            status_code=401,
            details={} if details is None else details,
        )


class InvalidCredentialsError(ApplicationError):
    def __init__(self) -> None:
        super().__init__(
            code="invalid_credentials",
            message="Invalid email or password.",
            status_code=401,
        )


class InvalidCurrentPasswordError(ApplicationError):
    def __init__(self) -> None:
        super().__init__(
            code="invalid_current_password",
            message="The current password is incorrect.",
            status_code=422,
            details={"field": "current_password"},
        )


class UnsupportedEmailIdentityError(ApplicationError):
    def __init__(self) -> None:
        super().__init__(
            code="unsupported_email_identity",
            message="Email identity uses an unsupported format.",
            status_code=422,
            details={"field": "email", "reason": "unsupported_format"},
        )


class PermissionDeniedError(ApplicationError):
    def __init__(self, details: dict[str, JSONValue] | None = None) -> None:
        super().__init__(
            code="permission_denied",
            message="You do not have permission.",
            status_code=403,
            details={} if details is None else details,
        )


class ResourceNotFoundError(ApplicationError):
    def __init__(self, resource: str) -> None:
        super().__init__(
            code=f"{resource}_not_found",
            message=f"The requested {resource} was not found.",
            status_code=404,
        )


class ConflictError(ApplicationError):
    def __init__(self, details: dict[str, JSONValue] | None = None) -> None:
        super().__init__(
            code="conflict",
            message="The resource conflicts with existing data.",
            status_code=409,
            details={} if details is None else details,
        )


class AddressLimitReachedError(ApplicationError):
    def __init__(self, limit: int) -> None:
        super().__init__(
            code="address_limit_reached",
            message="The saved address limit has been reached.",
            status_code=409,
            details={"limit": limit},
        )


class AddressDefaultConflictError(ApplicationError):
    def __init__(self) -> None:
        super().__init__(
            code="address_default_conflict",
            message="The address default invariant conflicts with existing data.",
            status_code=409,
        )


class WishlistExistsError(ApplicationError):
    def __init__(self) -> None:
        super().__init__(
            code="wishlist_exists",
            message="This guitar is already in the wishlist.",
            status_code=409,
        )


class ReviewExistsError(ApplicationError):
    def __init__(self) -> None:
        super().__init__(
            code="review_exists",
            message="A review for this guitar already exists.",
            status_code=409,
        )


class ReviewDataConflictError(ApplicationError):
    def __init__(self, reason: str = "invalid_persisted_catalog_code") -> None:
        super().__init__(
            code="review_data_conflict",
            message="The persisted review data cannot be represented safely.",
            status_code=409,
            details={"reason": reason},
        )


class ReviewNotEligibleError(ApplicationError):
    def __init__(self) -> None:
        super().__init__(
            code="review_not_eligible",
            message="A review requires a delivered guitar order.",
            status_code=403,
        )


class IdempotencyConflictError(ApplicationError):
    def __init__(self) -> None:
        super().__init__(
            code="idempotency_conflict",
            message="The idempotency key was already used for another request.",
            status_code=409,
        )


class InsufficientStockError(ApplicationError):
    def __init__(self, items: list[dict[str, JSONValue]]) -> None:
        super().__init__(
            code="insufficient_stock",
            message="One or more requested items are not available in sufficient stock.",
            status_code=409,
            details={"items": items},
        )


class CustomBuildNotOrderableError(ApplicationError):
    def __init__(self, current_status: str) -> None:
        super().__init__(
            code="custom_build_not_orderable",
            message="Only draft custom builds can be checked out.",
            status_code=409,
            details={"status": current_status},
        )


class CatalogPriceUnavailableError(ApplicationError):
    def __init__(self, catalog_code: str) -> None:
        super().__init__(
            code="catalog_price_unavailable",
            message="A current catalog sale price is unavailable.",
            status_code=409,
            details={"catalog_code": catalog_code},
        )


class CheckoutAmountOutOfRangeError(ApplicationError):
    def __init__(self) -> None:
        super().__init__(
            code="checkout_amount_out_of_range",
            message="The checkout amount exceeds the supported CLP range.",
            status_code=409,
        )


class ShipmentNotFoundError(ResourceNotFoundError):
    def __init__(self) -> None:
        super().__init__("shipment")


class ShipmentInvalidTransitionError(ApplicationError):
    def __init__(self, current_status: str, target_status: str) -> None:
        super().__init__(
            code="shipment_invalid_transition",
            message="The shipment cannot make that status transition.",
            status_code=409,
            details={
                "current_status": current_status,
                "target_status": target_status,
            },
        )


class ShipmentOrderStateConflictError(ApplicationError):
    def __init__(
        self,
        *,
        order_status: str,
        shipment_status: str,
        target_status: str,
    ) -> None:
        super().__init__(
            code="shipment_order_state_conflict",
            message="The shipment and order states are not compatible.",
            status_code=409,
            details={
                "order_status": order_status,
                "shipment_status": shipment_status,
                "target_status": target_status,
            },
        )


class ShipmentLinkAmbiguousError(ApplicationError):
    def __init__(self) -> None:
        super().__init__(
            code="shipment_link_ambiguous",
            message="The shipment has more than one valid order link.",
            status_code=409,
        )


class CatalogBodyInUseError(ApplicationError):
    def __init__(self, body_code: str) -> None:
        super().__init__(
            code="catalog_body_in_use",
            message="The body is referenced by active compatibility rules or a draft custom build.",
            status_code=409,
            details={"body_code": body_code},
        )


class CustomBuildNotFoundError(ApplicationError):
    def __init__(self) -> None:
        super().__init__(
            code="custom_build_not_found",
            message="The requested custom build was not found.",
            status_code=404,
        )


class StaleCustomBuildError(ApplicationError):
    def __init__(self, expected_revision: int, current_revision: int | None = None) -> None:
        details: dict[str, JSONValue] = {"expected_revision": expected_revision}
        if current_revision is not None:
            details["current_revision"] = current_revision
        super().__init__(
            code="stale_custom_build",
            message="The custom build revision is stale; reload before updating.",
            status_code=409,
            details=details,
        )


class CustomBuildSelectionError(ApplicationError):
    def __init__(
        self,
        *,
        code: str,
        message: str,
        details: dict[str, JSONValue] | None = None,
    ) -> None:
        super().__init__(
            code=code,
            message=message,
            status_code=422,
            details={} if details is None else details,
        )


class CustomBuildNotEditableError(ApplicationError):
    def __init__(self, status: str) -> None:
        super().__init__(
            code="custom_build_not_editable",
            message="Only draft custom builds can be edited.",
            status_code=409,
            details={"status": status},
        )


class CustomBuildInvalidTransitionError(ApplicationError):
    def __init__(self, current_status: str, target_status: str) -> None:
        super().__init__(
            code="custom_build_invalid_transition",
            message="The custom build cannot make that status transition.",
            status_code=409,
            details={"current_status": current_status, "target_status": target_status},
        )


class CustomBuildPriceUnavailableError(CustomBuildSelectionError):
    def __init__(self, catalog_code: str) -> None:
        super().__init__(
            code="custom_build_price_unavailable",
            message="A current sell price is unavailable for the selected catalog item.",
            details={"catalog_code": catalog_code},
        )


class DatabaseUnavailableError(ApplicationError):
    def __init__(self) -> None:
        super().__init__(
            code="database_unavailable",
            message="The persistence service is unavailable.",
            status_code=503,
        )


class TooManyRequestsError(ApplicationError):
    def __init__(self, retry_after_seconds: int) -> None:
        super().__init__(
            code="too_many_requests",
            message="Too many attempts. Try again later.",
            status_code=429,
            details={"retry_after_seconds": retry_after_seconds},
        )
