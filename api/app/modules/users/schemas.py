from __future__ import annotations

from datetime import date

from pydantic import BaseModel, EmailStr, Field, root_validator, validator

from app.core.roles import UserRole, normalize_legacy_admin_role_input
from app.core.utils import (
    validate_birth_date,
    validate_birth_date_admin,
    validate_email_length,
    validate_person_name,
    validate_phone_number,
    validate_rut,
)


def _validate_password_bytes(password: str | None) -> str | None:
    if password is not None and len(password.encode("utf-8")) > 72:
        raise ValueError("Password must not exceed 72 UTF-8 bytes")
    return password


def _validate_customer_birth_date(value: date) -> date:
    validate_birth_date(value.isoformat())
    return value


def _validate_admin_birth_date(value: date) -> date:
    validate_birth_date_admin(value.isoformat())
    return value


def _validate_patch_body(
    values: object,
    *,
    non_nullable_fields: tuple[str, ...],
) -> object:
    if not isinstance(values, dict) or not values:
        raise ValueError("PATCH body must contain at least one field.")
    null_fields = [
        field_name
        for field_name in non_nullable_fields
        if field_name in values and values[field_name] is None
    ]
    if null_fields:
        raise ValueError("PATCH fields cannot be null: " + ", ".join(sorted(null_fields)))
    return values


class UserCreate(BaseModel):
    first_name: str = Field(..., min_length=2, max_length=50)
    last_name: str = Field(..., min_length=2, max_length=50)
    email: EmailStr
    phone: str
    birth_date: date
    rut: str
    password: str = Field(..., min_length=8, max_length=128)

    _validate_password = validator("password", allow_reuse=True)(_validate_password_bytes)
    _validate_rut = validator("rut", allow_reuse=True)(validate_rut)
    _validate_phone = validator("phone", allow_reuse=True)(validate_phone_number)
    _validate_first_name = validator("first_name", allow_reuse=True)(validate_person_name)
    _validate_last_name = validator("last_name", allow_reuse=True)(validate_person_name)
    _validate_email_length = validator("email", allow_reuse=True, pre=True)(validate_email_length)
    _validate_birth_date = validator("birth_date", allow_reuse=True)(_validate_customer_birth_date)

    class Config:
        extra = "forbid"


class UserUpdate(BaseModel):
    first_name: str | None = Field(None, min_length=2, max_length=50)
    last_name: str | None = Field(None, min_length=2, max_length=50)
    email: EmailStr | None = None
    phone: str | None = None
    password: str | None = Field(None, min_length=8, max_length=128)
    current_password: str | None = Field(None, min_length=1, max_length=72, repr=False)

    _validate_password = validator("password", allow_reuse=True)(_validate_password_bytes)
    _validate_phone = validator("phone", allow_reuse=True)(validate_phone_number)
    _validate_first_name = validator("first_name", allow_reuse=True)(validate_person_name)
    _validate_last_name = validator("last_name", allow_reuse=True)(validate_person_name)
    _validate_email_length = validator("email", allow_reuse=True, pre=True)(validate_email_length)

    @root_validator(pre=True)
    def _validate_patch(cls, values: dict[str, object]) -> dict[str, object]:
        _validate_patch_body(
            values,
            non_nullable_fields=(
                "first_name",
                "last_name",
                "email",
                "phone",
                "password",
                "current_password",
            ),
        )
        if "current_password" not in values:
            raise ValueError("Provide the current password to update the profile.")
        if len(values) == 1:
            raise ValueError("PATCH body must contain at least one field to update.")
        return values

    class Config:
        extra = "forbid"
        schema_extra = {"minProperties": 1}


class AdminUserCreate(UserCreate):
    role: UserRole = UserRole.USER

    _validate_birth_date = validator("birth_date", allow_reuse=True)(_validate_admin_birth_date)
    @root_validator(pre=True)
    def _normalize_role_input(cls, values: object) -> object:
        return normalize_legacy_admin_role_input(values)

    class Config:
        extra = "forbid"


class AdminUserUpdate(BaseModel):
    first_name: str | None = Field(None, min_length=2, max_length=50)
    last_name: str | None = Field(None, min_length=2, max_length=50)
    email: EmailStr | None = None
    phone: str | None = None
    birth_date: date | None = None
    rut: str | None = None
    password: str | None = Field(None, min_length=8, max_length=128)
    role: UserRole | None = None
    is_active: bool | None = None

    _validate_password = validator("password", allow_reuse=True)(_validate_password_bytes)
    _validate_rut = validator("rut", allow_reuse=True)(validate_rut)
    _validate_phone = validator("phone", allow_reuse=True)(validate_phone_number)
    _validate_first_name = validator("first_name", allow_reuse=True)(validate_person_name)
    _validate_last_name = validator("last_name", allow_reuse=True)(validate_person_name)
    _validate_email_length = validator("email", allow_reuse=True, pre=True)(validate_email_length)
    _validate_birth_date = validator("birth_date", allow_reuse=True)(_validate_admin_birth_date)

    @root_validator(pre=True)
    def _validate_patch(cls, values: object) -> object:
        normalized = normalize_legacy_admin_role_input(values)
        return _validate_patch_body(
            normalized,
            non_nullable_fields=(
                "first_name",
                "last_name",
                "email",
                "phone",
                "birth_date",
                "rut",
                "password",
                "role",
                "is_active",
            ),
        )

    class Config:
        extra = "forbid"
        schema_extra = {"minProperties": 1}


class UserRead(BaseModel):
    id: int
    first_name: str
    last_name: str
    email: EmailStr
    phone: str
    birth_date: date
    rut: str
    role: UserRole

    class Config:
        orm_mode = True


class AdminUserRead(UserRead):
    is_admin: bool
    is_active: bool


class UserPage(BaseModel):
    items: list[AdminUserRead]
    page: int
    limit: int
    total: int
