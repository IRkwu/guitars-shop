from sqlalchemy import Column, ForeignKey, Integer
from sqlalchemy.orm import relationship

from app.database.base import Base


class ShipmentDetail(Base):
    __tablename__ = "shipment_details"

    shipment_id = Column(
        Integer,
        ForeignKey("shipments.id", ondelete="RESTRICT"),
        primary_key=True,
    )
    order_id = Column(
        Integer,
        ForeignKey("orders.id", ondelete="RESTRICT"),
        primary_key=True,
    )

    order = relationship("Order", back_populates="shipment_details")
    shipment = relationship("Shipment", back_populates="shipment_details")
