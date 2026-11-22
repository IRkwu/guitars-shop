from sqlalchemy import Boolean, CheckConstraint, Column, Integer, String
from sqlalchemy.ext.hybrid import hybrid_property
from sqlalchemy.orm import relationship

from app.core.roles import UserRole
from app.database.base import Base

from app.models.order import Order  # noqa: F401
from app.models.order_detail import OrderDetail  # noqa: F401
from app.models.shipment import Shipment  # noqa: F401
from app.models.shipment_detail import ShipmentDetail  # noqa: F401


class User(Base):
    __tablename__ = "users"

    __table_args__ = (
        CheckConstraint(
            "email IS NOT NULL "
            "AND char_length(email) > 0 "
            "AND octet_length(email) = char_length(email) "
            "AND email COLLATE \"C\" !~ '[[:space:][:cntrl:]]' "
            'AND email COLLATE "C" = lower(email COLLATE "C")',
            name="ck_users_email_canonical",
        ),
        CheckConstraint(
            "role IN ('user','catalog_manager','admin')",
            name="ck_users_role",
        ),
    )

    id = Column(Integer, primary_key=True, index=True)
    rut = Column(String, unique=True, index=True, nullable=False)
    first_name = Column(String, nullable=False)
    last_name = Column(String, nullable=False)
    email = Column(String, unique=True, index=True, nullable=False)
    hashed_password = Column(String, nullable=False)
    phone = Column(String, nullable=False)
    birth_date = Column(String, nullable=False)
    role = Column(
        String(24),
        default=UserRole.USER.value,
        server_default=UserRole.USER.value,
        nullable=False,
    )
    is_active = Column(Boolean, default=True, nullable=False)

    @hybrid_property
    def is_admin(self) -> bool:
        return self.role == UserRole.ADMIN.value

    @is_admin.setter
    def is_admin(self, value: bool) -> None:
        self.role = UserRole.ADMIN.value if value else UserRole.USER.value

    @is_admin.expression
    def is_admin(cls):
        return cls.role == UserRole.ADMIN.value

    addresses = relationship("Address", back_populates="user")
    orders = relationship("Order", back_populates="user")
    shipments = relationship("Shipment", back_populates="user")
    custom_guitars = relationship("CustomGuitar", back_populates="user")
    reviews = relationship("Review", back_populates="user")
    wishlists = relationship("Wishlist", back_populates="user")
