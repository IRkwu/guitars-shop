from sqlalchemy import (
    JSON,
    Boolean,
    CheckConstraint,
    Column,
    Integer,
    Numeric,
    String,
    text,
)

from app.database.base import Base


class Body(Base):
    __tablename__ = "bodies"

    __table_args__ = (
        CheckConstraint(
            "code ~ '^[a-z0-9]+(-[a-z0-9]+)*$'",
            name="ck_bodies_code_lower_kebab",
        ),
        CheckConstraint(
            "stock >= 0",
            name="ck_bodies_stock_non_negative",
        ),
        CheckConstraint(
            "sale_price >= 0",
            name="ck_bodies_sale_price_non_negative",
        ),
        CheckConstraint(
            "stage_requirements IS NOT NULL",
            name="ck_bodies_stage_requirements_not_null",
        ),
    )

    id = Column(Integer, primary_key=True, index=True)
    code = Column(String(100), unique=True, index=True, nullable=False)
    name = Column(String(200), nullable=False)
    description = Column(String(500), nullable=True)
    sale_price = Column(Numeric(12, 0), nullable=False)
    stock = Column(Integer, nullable=False)
    image_link = Column(String, nullable=True)
    is_active = Column(
        Boolean,
        default=True,
        server_default=text("true"),
        nullable=False,
    )
    stage_requirements = Column(
        JSON,
        default=dict,
        server_default=text("'{}'"),
        nullable=False,
    )
