from collections.abc import Mapping
from dataclasses import dataclass

from sqlalchemy import cast
from sqlalchemy.dialects.postgresql import JSONB
from sqlalchemy.orm import Session

from app.models.component import Component


@dataclass(frozen=True, slots=True)
class ComponentListResult:
    items: list[Component]
    total: int

    @property
    def components(self) -> list[Component]:
        return self.items


def get_component_by_code(
    db: Session,
    *,
    code: str,
    for_update: bool = False,
) -> Component | None:
    query = db.query(Component).filter(Component.code == code)
    if for_update:
        query = query.with_for_update()
    return query.first()


def get_public_component_by_code(
    db: Session,
    *,
    code: str,
) -> Component | None:
    return (
        db.query(Component)
        .filter(
            Component.code == code,
            Component.is_active.is_(True),
        )
        .first()
    )


def create_component_with_code(
    db: Session,
    *,
    values: Mapping[str, object],
) -> Component:
    db_component = Component(**dict(values))
    db.add(db_component)
    db.flush()
    db.refresh(db_component)
    return db_component


def update_component_by_code(
    db: Session,
    *,
    code: str,
    values: Mapping[str, object],
) -> Component | None:
    db_component = get_component_by_code(db, code=code, for_update=True)
    if db_component is None:
        return None
    for field_name, value in values.items():
        setattr(db_component, field_name, value)
    db.flush()
    db.refresh(db_component)
    return db_component


def deactivate_component_by_code(db: Session, *, code: str) -> bool:
    db_component = get_component_by_code(db, code=code, for_update=True)
    if db_component is None:
        return False
    db_component.is_active = False
    db.flush()
    db.refresh(db_component)
    return True


def has_active_compatible_body_reference(
    db: Session,
    *,
    body_code: str,
) -> bool:
    reference = (
        db.query(Component.id)
        .filter(
            Component.is_active.is_(True),
            cast(Component.compatible_body_codes, JSONB).contains([body_code]),
        )
        .order_by(Component.id.asc())
        .first()
    )
    return reference is not None


def list_components(
    db: Session,
    *,
    page: int,
    page_size: int,
    component_type: str | None = None,
    body_code: str | None = None,
    active_only: bool = True,
    subtype: str | None = None,
) -> ComponentListResult:
    offset = (page - 1) * page_size
    query = db.query(Component).filter(Component.code.is_not(None))
    if active_only:
        query = query.filter(Component.is_active.is_(True))
    if component_type:
        query = query.filter(Component.type == component_type)
    if body_code:
        query = query.filter(cast(Component.compatible_body_codes, JSONB).contains([body_code]))
    if subtype:
        query = query.filter(Component.subtype == subtype)

    total = query.count()
    items = (
        query.order_by(Component.code.asc(), Component.id.asc())
        .offset(offset)
        .limit(page_size)
        .all()
    )
    return ComponentListResult(items=items, total=total)
