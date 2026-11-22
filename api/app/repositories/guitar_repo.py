from collections.abc import Mapping
from dataclasses import dataclass

from sqlalchemy.orm import Session

from app.models.guitar import Guitar


@dataclass(frozen=True, slots=True)
class GuitarListResult:
    items: list[Guitar]
    total: int


def get_guitar_by_code(
    db: Session,
    *,
    code: str,
    for_update: bool = False,
) -> Guitar | None:
    query = db.query(Guitar).filter(Guitar.code == code)
    if for_update:
        query = query.with_for_update()
    return query.first()


def get_public_guitar_by_code(
    db: Session,
    *,
    code: str,
    for_update: bool = False,
) -> Guitar | None:
    query = db.query(Guitar).filter(
        Guitar.code == code,
        Guitar.is_active.is_(True),
        Guitar.is_custom.is_(False),
    )
    if for_update:
        query = query.with_for_update()
    return query.first()


def list_public_guitars(
    db: Session,
    *,
    page: int,
    page_size: int,
) -> GuitarListResult:
    offset = (page - 1) * page_size
    query = db.query(Guitar).filter(
        Guitar.code.is_not(None),
        Guitar.is_active.is_(True),
        Guitar.is_custom.is_(False),
    )
    total = query.count()
    items = query.order_by(Guitar.code.asc(), Guitar.id.asc()).offset(offset).limit(page_size).all()
    return GuitarListResult(items=items, total=total)


def create_guitar_with_code(
    db: Session,
    *,
    values: Mapping[str, object],
) -> Guitar:
    db_guitar = Guitar(**dict(values))
    db.add(db_guitar)
    db.flush()
    db.refresh(db_guitar)
    return db_guitar


def update_guitar_by_code(
    db: Session,
    *,
    code: str,
    values: Mapping[str, object],
) -> Guitar | None:
    db_guitar = get_guitar_by_code(db, code=code, for_update=True)
    if db_guitar is None:
        return None
    for field_name, value in values.items():
        setattr(db_guitar, field_name, value)
    db.flush()
    db.refresh(db_guitar)
    return db_guitar


def deactivate_guitar_by_code(db: Session, *, code: str) -> bool:
    db_guitar = get_guitar_by_code(db, code=code, for_update=True)
    if db_guitar is None:
        return False
    db_guitar.is_active = False
    db.flush()
    db.refresh(db_guitar)
    return True
