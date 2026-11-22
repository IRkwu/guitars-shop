from __future__ import annotations

from collections.abc import Mapping, Sequence
from dataclasses import dataclass
from decimal import Decimal

from sqlalchemy import func, update
from sqlalchemy.orm import Session, joinedload

from app.domain.commerce import CustomBuildStatus
from app.domain.money import as_clp
from app.models.component_detail import ComponentDetail
from app.models.custom_guitar import CustomGuitar


@dataclass(frozen=True, slots=True)
class CustomBuildListResult:
    items: list[CustomGuitar]
    total: int


def _with_customer_details(query):
    return query.options(
        joinedload(CustomGuitar.body),
        joinedload(CustomGuitar.component_details).joinedload(ComponentDetail.component),
    )


def get_custom_build_for_owner(
    session: Session,
    *,
    owner_id: int,
    build_id: int,
    for_update: bool = False,
) -> CustomGuitar | None:
    query = session.query(CustomGuitar).filter(
        CustomGuitar.id == build_id,
        CustomGuitar.user_id == owner_id,
    )
    if for_update:
        return query.with_for_update().first()
    return _with_customer_details(query).first()


def list_custom_builds_for_owner(
    session: Session,
    *,
    owner_id: int,
    page: int,
    page_size: int,
    drafts_only: bool = False,
) -> CustomBuildListResult:
    query = session.query(CustomGuitar).filter(CustomGuitar.user_id == owner_id)
    order = (CustomGuitar.id.asc(),)
    if drafts_only:
        query = query.filter(CustomGuitar.status == CustomBuildStatus.DRAFT.value)
        order = (CustomGuitar.updated_at.desc(), CustomGuitar.id.desc())
    total = query.count()
    items = (
        _with_customer_details(query)
        .order_by(*order)
        .offset((page - 1) * page_size)
        .limit(page_size)
        .all()
    )
    return CustomBuildListResult(items=items, total=total)


def create_custom_build(
    session: Session,
    *,
    owner_id: int,
    body_id: int,
    display_name: str | None,
    total_price: Decimal,
    status: str,
    revision: int,
) -> CustomGuitar:
    build = CustomGuitar(
        body_id=body_id,
        user_id=owner_id,
        display_name=display_name,
        total_price=as_clp(total_price),
        status=status,
        revision=revision,
    )
    session.add(build)
    session.flush()
    return build


def replace_component_details(
    session: Session,
    *,
    build_id: int,
    selections: Sequence[tuple[int, Decimal]],
) -> None:
    existing_details = (
        session.query(ComponentDetail).filter(ComponentDetail.custom_guitar_id == build_id).all()
    )
    for detail in existing_details:
        session.delete(detail)
    session.flush()

    for component_id, unit_price in selections:
        session.add(
            ComponentDetail(
                custom_guitar_id=build_id,
                component_id=component_id,
                quantity=1,
                unit_price=as_clp(unit_price),
            )
        )
    session.flush()


def update_custom_build_if_revision(
    session: Session,
    *,
    owner_id: int,
    build_id: int,
    expected_revision: int,
    expected_status: str,
    values: Mapping[str, object],
) -> CustomGuitar | None:
    update_values = dict(values)
    if "total_price" in update_values:
        update_values["total_price"] = as_clp(update_values["total_price"])
    update_values["revision"] = expected_revision + 1
    update_values["updated_at"] = func.now()

    result = session.execute(
        update(CustomGuitar)
        .where(
            CustomGuitar.id == build_id,
            CustomGuitar.user_id == owner_id,
            CustomGuitar.revision == expected_revision,
            CustomGuitar.status == expected_status,
        )
        .values(**update_values)
    )
    if result.rowcount != 1:
        return None

    session.flush()
    query = session.query(CustomGuitar).filter(
        CustomGuitar.id == build_id,
        CustomGuitar.user_id == owner_id,
    )
    return _with_customer_details(query).populate_existing().first()


def archive_custom_build_for_owner(
    session: Session,
    *,
    owner_id: int,
    build_id: int,
    expected_revision: int,
    expected_status: str,
    status: str,
) -> CustomGuitar | None:
    result = session.execute(
        update(CustomGuitar)
        .where(
            CustomGuitar.id == build_id,
            CustomGuitar.user_id == owner_id,
            CustomGuitar.revision == expected_revision,
            CustomGuitar.status == expected_status,
        )
        .values(
            status=status,
            revision=expected_revision + 1,
            updated_at=func.now(),
        )
    )
    session.flush()
    if result.rowcount != 1:
        return None

    query = session.query(CustomGuitar).filter(
        CustomGuitar.id == build_id,
        CustomGuitar.user_id == owner_id,
    )
    return _with_customer_details(query).populate_existing().first()
