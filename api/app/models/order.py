from sqlalchemy import (
    JSON,
    CheckConstraint,
    Column,
    Date,
    DateTime,
    ForeignKey,
    Index,
    Integer,
    Numeric,
    String,
    func,
    text,
)
from sqlalchemy.orm import relationship

from app.database.base import Base
from app.domain.commerce import OrderStatus


class Order(Base):
    __tablename__ = "orders"

    __table_args__ = (
        CheckConstraint(
            "status IN ('pending_payment', 'paid', 'processing', 'shipped', 'delivered', 'cancelled')",
            name="ck_orders_status_allowed",
        ),
        CheckConstraint(
            "subtotal >= 0",
            name="ck_orders_subtotal_non_negative",
        ),
        CheckConstraint(
            "discount >= 0",
            name="ck_orders_discount_non_negative",
        ),
        CheckConstraint(
            "shipping >= 0",
            name="ck_orders_shipping_non_negative",
        ),
        CheckConstraint(
            "tax >= 0",
            name="ck_orders_tax_non_negative",
        ),
        CheckConstraint(
            "total_price >= 0",
            name="ck_orders_total_price_non_negative",
        ),
        CheckConstraint(
            "currency = 'CLP'",
            name="ck_orders_currency_clp",
        ),
        CheckConstraint(
            "address_snapshot IS NOT NULL",
            name="ck_orders_address_snapshot_not_null",
        ),
        Index("ix_orders_user_created_at", "user_id", "created_at"),
    )

    id = Column(Integer, primary_key=True, index=True)
    order_date = Column(Date)
    subtotal = Column(Numeric(12, 0), nullable=False, default=0, server_default=text("0"))
    discount = Column(Numeric(12, 0), nullable=False, default=0, server_default=text("0"))
    shipping = Column(Numeric(12, 0), nullable=False, default=0, server_default=text("0"))
    tax = Column(Numeric(12, 0), nullable=False, default=0, server_default=text("0"))
    total_price = Column(Numeric(12, 0), nullable=False)
    currency = Column(
        String(3),
        nullable=False,
        default="CLP",
        server_default=text("'CLP'"),
    )
    address_snapshot = Column(JSON, nullable=False)
    status = Column(
        String,
        index=True,
        nullable=False,
        default=OrderStatus.PENDING_PAYMENT.value,
        server_default=OrderStatus.PENDING_PAYMENT.value,
    )
    user_id = Column(Integer, ForeignKey("users.id"), nullable=False, index=True)
    created_at = Column(DateTime(timezone=True), nullable=False, server_default=func.now())
    updated_at = Column(
        DateTime(timezone=True),
        nullable=False,
        server_default=func.now(),
        onupdate=func.now(),
    )

    user = relationship("User", back_populates="orders")
    shipment_details = relationship("ShipmentDetail", back_populates="order")
    order_details = relationship(
        "OrderDetail",
        back_populates="order",
        order_by="OrderDetail.id",
    )
