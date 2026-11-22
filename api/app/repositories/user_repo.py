from dataclasses import dataclass
from datetime import date

from sqlalchemy import or_
from sqlalchemy.orm import Session

from app.core.email import normalize_email_identity
from app.core.roles import UserRole
from app.models.user import User
from app.modules.users.schemas import AdminUserCreate, UserCreate


@dataclass(frozen=True, slots=True)
class UserListResult:
    items: list[User]
    total: int


def _storage_birth_date(value: date | str) -> date | str:
    return value.isoformat() if isinstance(value, date) else value


def create_user_by_admin(
    db: Session,
    user: AdminUserCreate,
    password_hash: str,
    role: str,
) -> User:
    normalized_email = normalize_email_identity(user.email)
    db_user = User(
        rut=user.rut,
        first_name=user.first_name,
        last_name=user.last_name,
        email=normalized_email,
        hashed_password=password_hash,
        phone=user.phone,
        birth_date=_storage_birth_date(user.birth_date),
        role=role,
        is_active=True,
    )
    db.add(db_user)
    db.flush()
    db.refresh(db_user)
    return db_user


def create_user(
    db: Session,
    user: UserCreate,
    password_hash: str,
) -> User:
    normalized_email = normalize_email_identity(user.email)
    db_user = User(
        rut=user.rut,
        first_name=user.first_name,
        last_name=user.last_name,
        email=normalized_email,
        hashed_password=password_hash,
        phone=user.phone,
        birth_date=_storage_birth_date(user.birth_date),
        role=UserRole.USER.value,
        is_active=True,
    )
    db.add(db_user)
    db.flush()
    db.refresh(db_user)
    return db_user


def get_user_by_rut(db: Session, user_rut: str) -> User | None:
    return db.query(User).filter(User.rut == user_rut).first()


def get_user_by_id(
    db: Session,
    user_id: int,
    *,
    populate_existing: bool = False,
) -> User | None:
    query = db.query(User).filter(User.id == user_id)
    if populate_existing:
        query = query.populate_existing()
    return query.first()


def count_active_admins(db: Session) -> int:
    return (
        db.query(User)
        .filter(User.role == UserRole.ADMIN.value, User.is_active.is_(True))
        .count()
    )


def get_active_user_by_id(
    db: Session, user_id: int, *, for_update: bool = False
) -> User | None:
    query = db.query(User).filter(User.id == user_id, User.is_active.is_(True))
    if for_update:
        query = query.populate_existing().with_for_update()
    return query.first()


def get_user_by_email(db: Session, email: str) -> User | None:
    normalized_email = normalize_email_identity(email)
    return db.query(User).filter(User.email == normalized_email).first()


def get_active_user_by_email(db: Session, email: str) -> User | None:
    normalized_email = normalize_email_identity(email)
    return db.query(User).filter(User.email == normalized_email, User.is_active.is_(True)).first()


def list_users_paginated(
    db: Session,
    *,
    page: int,
    limit: int,
    search: str | None = None,
) -> UserListResult:
    offset = (page - 1) * limit
    query = db.query(User)

    if search:
        search_term = f"%{search.strip()}%"
        query = query.filter(
            or_(
                User.first_name.ilike(search_term),
                User.last_name.ilike(search_term),
                User.email.ilike(search_term),
                User.rut.ilike(search_term),
            )
        )

    total = query.count()
    items = query.order_by(User.id.asc()).offset(offset).limit(limit).all()
    return UserListResult(items=items, total=total)


def update_user_fields(
    db: Session,
    *,
    user_id: int,
    values: dict[str, object],
) -> User | None:
    db_user = get_user_by_id(db, user_id)
    if db_user is None:
        return None

    for field_name, value in values.items():
        if field_name == "birth_date" and isinstance(value, date):
            value = value.isoformat()
        setattr(db_user, field_name, value)

    db.flush()
    db.refresh(db_user)
    return db_user
