from uuid import uuid4

from sqlalchemy import (
    BigInteger,
    Boolean,
    CheckConstraint,
    Column,
    DateTime,
    ForeignKey,
    Index,
    Integer,
    PrimaryKeyConstraint,
    String,
    Text,
    UniqueConstraint,
    text,
)
from sqlalchemy.dialects.postgresql import UUID as PostgreSQLUUID

from app.database.base import Base


class CatalogMediaAsset(Base):
    __tablename__ = "catalog_media_assets"

    __table_args__ = (
        UniqueConstraint("object_key", name="uq_catalog_media_assets_object_key"),
        CheckConstraint(
            "mime_type IN ('image/jpeg', 'image/png', 'image/webp')",
            name="ck_catalog_media_assets_mime_type",
        ),
        CheckConstraint(
            "byte_size BETWEEN 1 AND 5242880",
            name="ck_catalog_media_assets_byte_size_range",
        ),
        CheckConstraint(
            "width > 0",
            name="ck_catalog_media_assets_width_positive",
        ),
        CheckConstraint(
            "height > 0",
            name="ck_catalog_media_assets_height_positive",
        ),
        CheckConstraint(
            "width::bigint * height::bigint <= 16000000",
            name="ck_catalog_media_assets_pixels_limit",
        ),
        Index("ix_catalog_media_assets_revision_id", "revision_id"),
        PrimaryKeyConstraint("id", name="pk_catalog_media_assets"),
    )

    id = Column(PostgreSQLUUID(as_uuid=True), primary_key=True, default=uuid4)
    revision_id = Column(
        PostgreSQLUUID(as_uuid=True),
        ForeignKey(
            "catalog_revisions.id",
            name="fk_catalog_media_assets_revision_id_catalog_revisions",
            ondelete="RESTRICT",
        ),
        nullable=False,
    )
    object_key = Column(Text, nullable=False)
    mime_type = Column(String(64), nullable=False)
    byte_size = Column(BigInteger, nullable=False)
    width = Column(Integer, nullable=False)
    height = Column(Integer, nullable=False)
    ready = Column(
        Boolean,
        nullable=False,
        default=False,
        server_default=text("false"),
    )
    created_by = Column(
        Integer,
        ForeignKey(
            "users.id",
            name="fk_catalog_media_assets_created_by_users",
            ondelete="RESTRICT",
        ),
        nullable=False,
    )
    created_at = Column(
        DateTime(timezone=True),
        nullable=False,
        server_default=text("now()"),
    )
