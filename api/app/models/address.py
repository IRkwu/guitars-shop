from sqlalchemy import (
    Boolean,
    CheckConstraint,
    Column,
    DateTime,
    ForeignKey,
    Index,
    Integer,
    String,
    func,
    text,
)
from sqlalchemy.orm import relationship

from app.database.base import Base


class Address(Base):
    __tablename__ = "addresses"

    __table_args__ = (
        CheckConstraint(
            "archived_at IS NULL OR is_active IS FALSE",
            name="ck_addresses_archived_not_default",
        ),
        Index(
            "uq_addresses_one_default_per_user",
            "user_id",
            unique=True,
            postgresql_where=text("is_active IS TRUE AND archived_at IS NULL"),
        ),
        Index("ix_addresses_user_created_at", "user_id", "created_at"),
    )

    id = Column(Integer, primary_key=True, index=True)
    street_name = Column(String, nullable=False, index=True)
    region = Column(String, nullable=False, index=True)
    commune = Column(String, nullable=False, index=True)
    directions = Column(String, nullable=True)
    address_type = Column(String, nullable=False)
    is_active = Column(
        Boolean,
        nullable=False,
        default=False,
        server_default=text("false"),
    )
    archived_at = Column(DateTime(timezone=True), nullable=True)
    created_at = Column(DateTime(timezone=True), nullable=False, server_default=func.now())
    updated_at = Column(
        DateTime(timezone=True),
        nullable=False,
        server_default=func.now(),
        onupdate=func.now(),
    )
    user_id = Column(
        Integer,
        ForeignKey("users.id", ondelete="RESTRICT"),
        nullable=False,
        index=True,
    )

    user = relationship("User", back_populates="addresses")
