from sqlalchemy import (
    Boolean,
    CheckConstraint,
    Column,
    Date,
    Integer,
    Numeric,
    String,
    text,
)
from sqlalchemy.orm import relationship

from app.database.base import Base


class Guitar(Base):
    __tablename__ = "guitars"

    __table_args__ = (
        CheckConstraint(
            "code ~ '^[a-z0-9]+(-[a-z0-9]+)*$'",
            name="ck_guitars_code_lower_kebab",
        ),
        CheckConstraint(
            "stock >= 0",
            name="ck_guitars_stock_non_negative",
        ),
        CheckConstraint(
            "is_custom IS NOT NULL",
            name="ck_guitars_is_custom_not_null",
        ),
        CheckConstraint(
            "purchase_price IS NULL OR purchase_price >= 0",
            name="ck_guitars_purchase_price_non_negative",
        ),
        CheckConstraint(
            "sale_price >= 0",
            name="ck_guitars_sale_price_non_negative",
        ),
        CheckConstraint(
            "net_price IS NULL OR net_price >= 0",
            name="ck_guitars_net_price_non_negative",
        ),
        CheckConstraint(
            "iva IS NULL OR iva >= 0",
            name="ck_guitars_iva_non_negative",
        ),
        CheckConstraint(
            "liquidation_price IS NULL OR liquidation_price >= 0",
            name="ck_guitars_liquidation_price_non_negative",
        ),
    )

    id = Column(Integer, primary_key=True, index=True)
    code = Column(String(100), unique=True, index=True, nullable=False)
    model = Column(String, index=True, nullable=False)
    brand = Column(String, index=True, nullable=False)
    description = Column(String, nullable=True)
    purchase_price = Column(Numeric(12, 0), nullable=True)
    sale_price = Column(Numeric(12, 0), nullable=False)
    net_price = Column(Numeric(12, 0), nullable=True)
    iva = Column(Numeric(12, 0), nullable=True)
    liquidation_price = Column(Numeric(12, 0), nullable=True)
    purchase_date = Column(Date, nullable=True)
    wood_type = Column(String, nullable=True)
    image_link = Column(String, nullable=True)
    color = Column(String, nullable=True)
    stock = Column(Integer, nullable=False)
    is_custom = Column(
        Boolean,
        nullable=False,
        default=False,
        server_default=text("false"),
    )
    is_active = Column(
        Boolean,
        default=True,
        server_default=text("true"),
        nullable=False,
    )
    fret_count = Column(Integer, nullable=True)

    order_details = relationship("OrderDetail", back_populates="guitar")
    reviews = relationship("Review", back_populates="guitar")
    wishlists = relationship("Wishlist", back_populates="guitar")
