from __future__ import annotations

from collections.abc import Mapping
from dataclasses import dataclass

from sqlalchemy import func
from sqlalchemy.orm import Session

from app.models.address import Address
from app.models.user import User


@dataclass(frozen=True, slots=True)
class AddressListResult:
    items: list[Address]
    total: int


def lock_user(session: Session, *, owner_id: int) -> User | None:
    return session.query(User).filter(User.id == owner_id).with_for_update().first()


def lock_owner_addresses(session: Session, *, owner_id: int) -> list[Address]:
    return (
        session.query(Address)
        .filter(
            Address.user_id == owner_id,
            Address.archived_at.is_(None),
        )
        .order_by(Address.created_at.asc().nulls_last(), Address.id.asc())
        .with_for_update()
        .all()
    )


def list_owner_addresses(
    session: Session,
    *,
    owner_id: int,
    page: int,
    page_size: int,
) -> AddressListResult:
    query = session.query(Address).filter(
        Address.user_id == owner_id,
        Address.archived_at.is_(None),
    )
    total = (
        session.query(func.count(Address.id))
        .filter(
            Address.user_id == owner_id,
            Address.archived_at.is_(None),
        )
        .scalar()
        or 0
    )
    items = (
        query.order_by(Address.created_at.asc().nulls_last(), Address.id.asc())
        .offset((page - 1) * page_size)
        .limit(page_size)
        .all()
    )
    return AddressListResult(items=items, total=int(total))


def get_address_for_owner(
    session: Session,
    *,
    owner_id: int,
    address_id: int,
    for_update: bool = False,
) -> Address | None:
    query = session.query(Address).filter(
        Address.id == address_id,
        Address.user_id == owner_id,
        Address.archived_at.is_(None),
    )
    if for_update:
        query = query.with_for_update()
    return query.first()


def get_default_address(session: Session, *, owner_id: int) -> Address | None:
    return (
        session.query(Address)
        .filter(
            Address.user_id == owner_id,
            Address.archived_at.is_(None),
            Address.is_active.is_(True),
        )
        .order_by(Address.created_at.asc().nulls_last(), Address.id.asc())
        .first()
    )


def create_address(
    session: Session,
    *,
    owner_id: int,
    values: Mapping[str, object],
    is_default: bool,
) -> Address:
    address = Address(
        user_id=owner_id,
        is_active=is_default,
        **dict(values),
    )
    session.add(address)
    session.flush()
    return address


def update_address(
    session: Session,
    *,
    address: Address,
    values: Mapping[str, object],
) -> Address:
    for field_name, value in values.items():
        setattr(address, field_name, value)
    session.flush()
    return address


def archive_address(session: Session, *, address: Address, archived_at: object) -> None:
    address.is_active = False
    address.archived_at = archived_at
    session.flush()
