from sqlalchemy import (
    Boolean,
    CheckConstraint,
    Column,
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


class GuitarGalleryPhoto(Base):
    __tablename__ = "guitar_gallery_photos"

    __table_args__ = (
        PrimaryKeyConstraint("guitar_id", "photo_id", name="pk_guitar_gallery_photos"),
        CheckConstraint(
            "position >= 0 AND position < 8",
            name="ck_guitar_gallery_photos_position_range",
        ),
        CheckConstraint(
            "(asset_id IS NOT NULL AND legacy_url IS NULL) OR "
            "(asset_id IS NULL AND legacy_url IS NOT NULL)",
            name="ck_guitar_gallery_photos_origin_xor",
        ),
        UniqueConstraint(
            "guitar_id",
            "position",
            name="uq_guitar_gallery_photos_guitar_position",
        ),
        Index(
            "uq_guitar_gallery_photos_guitar_asset_id",
            "guitar_id",
            "asset_id",
            unique=True,
            postgresql_where=text("asset_id IS NOT NULL"),
        ),
        Index(
            "uq_guitar_gallery_photos_single_cover",
            "guitar_id",
            unique=True,
            postgresql_where=text("is_cover"),
        ),
    )

    guitar_id = Column(
        Integer,
        ForeignKey(
            "guitars.id",
            name="fk_guitar_gallery_photos_guitar_id_guitars",
            ondelete="RESTRICT",
        ),
        nullable=False,
    )
    photo_id = Column(String(80), nullable=False)
    position = Column(Integer, nullable=False)
    asset_id = Column(
        PostgreSQLUUID(as_uuid=True),
        ForeignKey(
            "catalog_media_assets.id",
            name="fk_guitar_gallery_photos_asset_id_catalog_media_assets",
            ondelete="RESTRICT",
        ),
        nullable=True,
    )
    legacy_url = Column(Text, nullable=True)
    alt_text = Column(String(200), nullable=False, server_default=text("''"))
    is_cover = Column(Boolean, nullable=False)
