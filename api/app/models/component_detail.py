from sqlalchemy import CheckConstraint, Column, ForeignKey, Integer, Numeric, text
from sqlalchemy.orm import relationship

from app.database.base import Base


class ComponentDetail(Base):
    __tablename__ = "component_details"

    __table_args__ = (
        CheckConstraint(
            "unit_price >= 0",
            name="ck_component_details_unit_price_non_negative",
        ),
    )

    component_id = Column(Integer, ForeignKey("components.id"), primary_key=True)
    custom_guitar_id = Column(
        Integer,
        ForeignKey("custom_guitars.id", ondelete="RESTRICT"),
        primary_key=True,
    )
    quantity = Column(Integer, nullable=False, default=1)
    unit_price = Column(
        Numeric(12, 0),
        nullable=False,
        default=0,
        server_default=text("0"),
    )

    component = relationship("Component", back_populates="component_details")
    custom_guitar = relationship("CustomGuitar", back_populates="component_details")
