from __future__ import annotations

from collections.abc import Callable, Iterable
from datetime import datetime, timezone
from typing import TypeVar

from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session

from app.core.errors import (
    AddressDefaultConflictError,
    AddressLimitReachedError,
    ConflictError,
    ResourceNotFoundError,
)
from app.core.integrity import is_expected_unique_violation
from app.database.session import rollback_safely
from app.models.address import Address

from . import repository
from .schemas import (
    PAGE_SIZE_MAX,
    AddressCreate,
    AddressPage,
    AddressPatch,
    AddressRead,
)

WriteResult = TypeVar("WriteResult")
MAX_SAVED_ADDRESSES = 5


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
            constraint_name="uq_addresses_one_default_per_user",
            table_name="addresses",
            sqlite_columns=("user_id",),
        ):
            raise AddressDefaultConflictError() from error
        raise ConflictError({"resource": "address", "reason": "data_conflict"}) from error
    finally:
        if not committed:
            rollback_safely(session)


def _validate_pagination(page: int, page_size: int) -> None:
    if page < 1:
        raise ValueError("page must be greater than or equal to 1")
    if not 1 <= page_size <= PAGE_SIZE_MAX:
        raise ValueError("page_size must be between 1 and 100")


def _address_sort_key(address: Address) -> tuple[int, float, int]:
    created_at = getattr(address, "created_at", None)
    if isinstance(created_at, datetime):
        return (0, created_at.timestamp(), int(getattr(address, "id", 0) or 0))
    return (1, 0.0, int(getattr(address, "id", 0) or 0))


def _default_candidate(addresses: Iterable[Address]) -> Address | None:
    ordered = sorted(addresses, key=_address_sort_key)
    if not ordered:
        return None

    defaults = [address for address in ordered if bool(address.is_active)]
    return min(defaults or ordered, key=_address_sort_key)


def _clear_defaults(session: Session, addresses: Iterable[Address]) -> None:
    for address in addresses:
        address.is_active = False
    session.flush()


def _promote_default(
    session: Session,
    addresses: list[Address],
    target: Address | None,
) -> Address | None:
    _clear_defaults(session, addresses)
    if target is None:
        return None
    if getattr(target, "archived_at", None) is not None:
        raise ConflictError({"resource": "address", "reason": "archived_default"})
    target.is_active = True
    session.flush()
    return target


def _ensure_default_invariant(
    session: Session,
    addresses: list[Address],
) -> Address | None:
    if not addresses:
        return None
    defaults = [address for address in addresses if bool(address.is_active)]
    if len(defaults) == 1:
        return defaults[0]
    return _promote_default(session, addresses, _default_candidate(addresses))


def _to_read(address: Address) -> AddressRead:
    return AddressRead(
        address_id=int(address.id),
        street_name=address.street_name,
        region=address.region,
        commune=address.commune,
        directions=address.directions,
        address_type=address.address_type,
        is_default=bool(address.is_active),
        created_at=getattr(address, "created_at", None),
        updated_at=getattr(address, "updated_at", None),
    )


def list_addresses(
    session: Session,
    *,
    owner_id: int,
    page: int,
    page_size: int,
) -> AddressPage:
    _validate_pagination(page, page_size)
    result = repository.list_owner_addresses(
        session,
        owner_id=owner_id,
        page=page,
        page_size=page_size,
    )
    return AddressPage(
        items=[_to_read(address) for address in result.items],
        page=page,
        page_size=page_size,
        total=result.total,
    )


def get_address(
    session: Session,
    *,
    owner_id: int,
    address_id: int,
) -> AddressRead:
    address = repository.get_address_for_owner(
        session,
        owner_id=owner_id,
        address_id=address_id,
    )
    if address is None:
        raise ResourceNotFoundError("address")
    return _to_read(address)


def _lock_owner_addresses(session: Session, *, owner_id: int) -> list[Address]:
    if repository.lock_user(session, owner_id=owner_id) is None:
        raise ResourceNotFoundError("user")
    return repository.lock_owner_addresses(session, owner_id=owner_id)


def create_address(
    session: Session,
    *,
    owner_id: int,
    request: AddressCreate,
) -> AddressRead:
    def operation() -> AddressRead:
        addresses = _lock_owner_addresses(session, owner_id=owner_id)
        if len(addresses) >= MAX_SAVED_ADDRESSES:
            raise AddressLimitReachedError(MAX_SAVED_ADDRESSES)
        current_default = _ensure_default_invariant(session, addresses)
        request_values = request.dict(exclude={"is_default"})
        requested_default = bool(request.is_default)
        must_be_default = not addresses or requested_default
        if must_be_default and current_default is not None:
            _clear_defaults(session, addresses)
        address = repository.create_address(
            session,
            owner_id=owner_id,
            values=request_values,
            is_default=False,
        )
        if must_be_default:
            _promote_default(session, addresses + [address], address)
        return _to_read(address)

    return _run_write(session, operation)


def update_address(
    session: Session,
    *,
    owner_id: int,
    address_id: int,
    request: AddressPatch,
    make_default: bool = False,
) -> AddressRead:
    def operation() -> AddressRead:
        addresses = _lock_owner_addresses(session, owner_id=owner_id)
        target = next((address for address in addresses if address.id == address_id), None)
        if target is None:
            raise ResourceNotFoundError("address")
        _ensure_default_invariant(session, addresses)
        updated = repository.update_address(
            session,
            address=target,
            values=request.dict(exclude_unset=True),
        )
        if make_default:
            _promote_default(session, addresses, target)
        return _to_read(updated)

    return _run_write(session, operation)


def set_default_address(
    session: Session,
    *,
    owner_id: int,
    address_id: int,
) -> AddressRead:
    def operation() -> AddressRead:
        addresses = _lock_owner_addresses(session, owner_id=owner_id)
        target = next((address for address in addresses if address.id == address_id), None)
        if target is None:
            raise ResourceNotFoundError("address")
        _promote_default(session, addresses, target)
        return _to_read(target)

    return _run_write(session, operation)


def archive_address(
    session: Session,
    *,
    owner_id: int,
    address_id: int,
) -> None:
    def operation() -> None:
        addresses = _lock_owner_addresses(session, owner_id=owner_id)
        target = next((address for address in addresses if address.id == address_id), None)
        if target is None:
            raise ResourceNotFoundError("address")

        _ensure_default_invariant(session, addresses)
        was_default = bool(target.is_active)
        remaining = [address for address in addresses if address is not target]
        if was_default:
            _clear_defaults(session, addresses)
        repository.archive_address(
            session,
            address=target,
            archived_at=datetime.now(timezone.utc),
        )
        if remaining and (was_default or not any(address.is_active for address in remaining)):
            _promote_default(session, remaining, _default_candidate(remaining))

    _run_write(session, operation)


def get_default_address(
    session: Session,
    *,
    owner_id: int,
) -> AddressRead | None:
    address = repository.get_default_address(session, owner_id=owner_id)
    return None if address is None else _to_read(address)
