from sqlalchemy import (
    JSON,
    Boolean,
    CheckConstraint,
    Column,
    Date,
    Index,
    Integer,
    Numeric,
    String,
    text,
)
from sqlalchemy.orm import relationship

from app.database.base import Base


class Component(Base):
    __tablename__ = "components"

    __table_args__ = (
        CheckConstraint(
            "code ~ '^[a-z0-9]+(-[a-z0-9]+)*$'",
            name="ck_components_code_lower_kebab",
        ),
        CheckConstraint(
            "compatible_body_codes IS NOT NULL",
            name="ck_components_compatible_body_codes_not_null",
        ),
        CheckConstraint(
            "stock >= 0",
            name="ck_components_stock_non_negative",
        ),
        CheckConstraint(
            "purchase_price IS NULL OR purchase_price >= 0",
            name="ck_components_purchase_price_non_negative",
        ),
        CheckConstraint(
            "sale_price >= 0",
            name="ck_components_sale_price_non_negative",
        ),
        CheckConstraint(
            "net_price IS NULL OR net_price >= 0",
            name="ck_components_net_price_non_negative",
        ),
        Index("ix_components_type_subtype", "type", "subtype"),
        Index(
            "ix_components_type_subtype_active_stock",
            "type",
            "subtype",
            "is_active",
            "stock",
        ),
    )

    id = Column(Integer, primary_key=True, index=True)
    code = Column(String(100), unique=True, index=True, nullable=False)
    name = Column(String, nullable=False)
    type = Column(String, nullable=False)
    subtype = Column(String, nullable=True)
    purchase_price = Column(Numeric(12, 0), nullable=True)
    sale_price = Column(Numeric(12, 0), nullable=False)
    net_price = Column(Numeric(12, 0), nullable=True)
    stock = Column(Integer, nullable=False)
    description = Column(String, nullable=True)
    purchase_date = Column(Date, nullable=True)
    brand = Column(String, nullable=True)
    material = Column(String, nullable=True)
    image_link = Column(String, nullable=True)
    is_active = Column(
        Boolean,
        default=True,
        server_default=text("true"),
        nullable=False,
    )
    compatible_body_codes = Column(
        JSON,
        default=list,
        server_default=text("'[]'"),
        nullable=False,
    )

    component_details = relationship("ComponentDetail", back_populates="component")
