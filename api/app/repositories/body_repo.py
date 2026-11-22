from __future__ import annotations

from collections.abc import Mapping

from sqlalchemy.orm import Session

from app.domain.commerce import CustomBuildStatus
from app.models.body import Body


def get_body_by_code(
    db: Session,
    *,
    code: str,
    for_update: bool = False,
) -> Body | None:
    query = db.query(Body).filter(Body.code == code)
    if for_update:
        query = query.with_for_update()
    return query.first()


def get_public_body_by_code(
    db: Session,
    *,
    code: str,
    for_update: bool = False,
) -> Body | None:
    query = db.query(Body).filter(
        Body.code == code,
        Body.is_active.is_(True),
    )
    if for_update:
        query = query.with_for_update().populate_existing()
    return query.first()


def list_public_bodies(db: Session) -> list[Body]:
    return (
        db.query(Body)
        .filter(Body.is_active.is_(True))
        .order_by(Body.code.asc(), Body.id.asc())
        .all()
    )


def create_body_with_code(
    db: Session,
    *,
    values: Mapping[str, object],
) -> Body:
    db_body = Body(**dict(values))
    db.add(db_body)
    db.flush()
    db.refresh(db_body)
    return db_body


def update_body_by_code(
    db: Session,
    *,
    code: str,
    values: Mapping[str, object],
) -> Body | None:
    db_body = get_body_by_code(db, code=code, for_update=True)
    if db_body is None:
        return None
    for field_name, value in values.items():
        setattr(db_body, field_name, value)
    db.flush()
    db.refresh(db_body)
    return db_body


def deactivate_body_by_code(db: Session, *, code: str) -> bool:
    db_body = get_body_by_code(db, code=code, for_update=True)
    if db_body is None:
        return False
    db_body.is_active = False
    db.flush()
    db.refresh(db_body)
    return True


def has_active_draft_reference(db: Session, *, body_id: int) -> bool:

    from app.models.custom_guitar import CustomGuitar

    body_id_column = getattr(CustomGuitar, "body_id", None)
    if body_id_column is None:
        return False
    return (
        db.query(CustomGuitar.id)
        .filter(
            body_id_column == body_id,
            CustomGuitar.status == CustomBuildStatus.DRAFT.value,
        )
        .first()
        is not None
    )
