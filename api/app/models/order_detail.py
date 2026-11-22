from sqlalchemy import JSON, CheckConstraint, Column, ForeignKey, Index, Integer, Numeric, String
from sqlalchemy.orm import relationship

from app.database.base import Base


class OrderDetail(Base):
    __tablename__ = "order_details"

    id = Column(Integer, primary_key=True, autoincrement=True)
    order_id = Column(
        Integer,
        ForeignKey("orders.id", ondelete="RESTRICT"),
        nullable=False,
    )

    guitar_id = Column(Integer, ForeignKey("guitars.id", ondelete="SET NULL"), nullable=True)
    custom_guitar_id = Column(
        Integer,
        ForeignKey("custom_guitars.id", ondelete="SET NULL"),
        nullable=True,
    )

    item_type = Column(String(32), nullable=False)
    item_code = Column(String(100), nullable=False)
    item_name = Column(String(200), nullable=False)
    quantity = Column(Integer, nullable=False, default=1)
    unit_price = Column(Numeric(12, 0), nullable=False)
    line_total = Column(Numeric(12, 0), nullable=False)
    total_price = Column(Numeric(12, 0), nullable=False)
    configuration_snapshot = Column(JSON, nullable=True)

    __table_args__ = (
        Index("ix_order_details_order_id", "order_id"),
        Index("ix_order_details_item_code", "item_code"),
        CheckConstraint(
            "item_type IN ('guitar', 'custom_build')",
            name="ck_order_details_item_type_allowed",
        ),
        CheckConstraint(
            "quantity >= 1 AND quantity <= 99",
            name="ck_order_details_quantity_range",
        ),
        CheckConstraint(
            "unit_price >= 0",
            name="ck_order_details_unit_price_non_negative",
        ),
        CheckConstraint(
            "line_total >= 0",
            name="ck_order_details_line_total_non_negative",
        ),
        CheckConstraint(
            "total_price >= 0",
            name="ck_order_details_total_price_non_negative",
        ),
        CheckConstraint(
            "NOT (guitar_id IS NOT NULL AND custom_guitar_id IS NOT NULL)",
            name="ck_order_details_one_legacy_reference",
        ),
    )

    guitar = relationship("Guitar", back_populates="order_details")
    custom_guitar = relationship("CustomGuitar", back_populates="order_details")
    order = relationship("Order", back_populates="order_details")
