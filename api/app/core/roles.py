from enum import Enum


class UserRole(str, Enum):
    USER = "user"
    CATALOG_MANAGER = "catalog_manager"
    ADMIN = "admin"


def can_manage_catalog(role: str) -> bool:
    return role in {UserRole.ADMIN.value, UserRole.CATALOG_MANAGER.value}


def normalize_legacy_admin_role_input(values: object) -> object:

    if not isinstance(values, dict):
        return values

    normalized = dict(values)
    has_role = "role" in normalized
    has_legacy_flag = "is_admin" in normalized
    if has_role and has_legacy_flag:
        raise ValueError("Specify either role or is_admin, not both.")
    if has_role and normalized["role"] is None:
        raise ValueError("role cannot be null.")
    if has_legacy_flag:
        legacy_value = normalized.pop("is_admin")
        if type(legacy_value) is not bool:
            raise ValueError("is_admin must be a boolean.")
        normalized["role"] = (
            UserRole.ADMIN.value if legacy_value else UserRole.USER.value
        )
    return normalized
