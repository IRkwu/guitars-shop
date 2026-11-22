from sqlalchemy import (
    CheckConstraint,
    Column,
    DateTime,
    ForeignKey,
    Integer,
    Numeric,
    String,
    func,
    text,
)
from sqlalchemy.orm import relationship

from app.database.base import Base
from app.domain.commerce import CustomBuildStatus
from app.models.body import Body


class CustomGuitar(Base):
    __tablename__ = "custom_guitars"

    __table_args__ = (
        CheckConstraint(
            "status IN ('draft', 'ordered', 'archived')",
            name="ck_custom_guitars_status_allowed",
        ),
        CheckConstraint(
            "total_price >= 0",
            name="ck_custom_guitars_total_price_non_negative",
        ),
        CheckConstraint(
            "revision > 0",
            name="ck_custom_guitars_revision_positive",
        ),
    )

    id = Column(Integer, primary_key=True, index=True)
    body_id = Column(
        Integer,
        ForeignKey("bodies.id", ondelete="RESTRICT"),
        nullable=False,
    )
    user_id = Column(
        Integer,
        ForeignKey("users.id", ondelete="RESTRICT"),
        nullable=False,
    )
    total_price = Column(Numeric(12, 0), nullable=False, default=0, server_default=text("0"))
    display_name = Column(String(length=200), nullable=True)
    revision = Column(
        Integer,
        nullable=False,
        default=1,
        server_default=text("1"),
    )
    status = Column(
        String,
        index=True,
        nullable=False,
        default=CustomBuildStatus.DRAFT.value,
        server_default=CustomBuildStatus.DRAFT.value,
    )
    created_at = Column(DateTime(timezone=True), nullable=False, server_default=func.now())
    updated_at = Column(
        DateTime(timezone=True),
        nullable=False,
        server_default=func.now(),
        onupdate=func.now(),
    )

    body = relationship(Body)
    component_details = relationship("ComponentDetail", back_populates="custom_guitar")
    user = relationship("User", back_populates="custom_guitars")
    order_details = relationship("OrderDetail", back_populates="custom_guitar")
