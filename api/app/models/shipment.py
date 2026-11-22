from sqlalchemy import (
    Boolean,
    CheckConstraint,
    Column,
    Date,
    DateTime,
    ForeignKey,
    Integer,
    Numeric,
    String,
    func,
)
from sqlalchemy.orm import relationship

from app.database.base import Base
from app.domain.commerce import ShipmentStatus


class Shipment(Base):
    __tablename__ = "shipments"

    __table_args__ = (
        CheckConstraint(
            "tracking_status IN ('pending', 'preparing', 'shipped', 'delivered', 'cancelled')",
            name="ck_shipments_tracking_status_allowed",
        ),
        CheckConstraint(
            "price >= 0",
            name="ck_shipments_price_non_negative",
        ),
    )

    id = Column(Integer, primary_key=True, index=True)
    shipment_date = Column(Date)
    tracking_status = Column(
        String,
        index=True,
        nullable=False,
        default=ShipmentStatus.PENDING.value,
        server_default=ShipmentStatus.PENDING.value,
    )
    delivery_date = Column(Date, nullable=True)
    price = Column(Numeric(12, 0), nullable=False)
    shipping_provider = Column(String, index=True)
    is_immediate_delivery = Column(Boolean, nullable=True, default=None)
    user_id = Column(
        Integer,
        ForeignKey("users.id", ondelete="RESTRICT"),
        nullable=False,
        index=True,
    )
    created_at = Column(DateTime(timezone=True), nullable=False, server_default=func.now())
    updated_at = Column(
        DateTime(timezone=True),
        nullable=False,
        server_default=func.now(),
        onupdate=func.now(),
    )

    user = relationship("User", back_populates="shipments")
    shipment_details = relationship("ShipmentDetail", back_populates="shipment")
