from sqlalchemy import (
    BigInteger,
    CheckConstraint,
    Column,
    DateTime,
    ForeignKey,
    Index,
    Integer,
    PrimaryKeyConstraint,
    String,
    Text,
    text,
)
from sqlalchemy.dialects.postgresql import UUID as PostgreSQLUUID

from app.database.base import Base


class CatalogMediaBinding(Base):
    __tablename__ = "catalog_media_bindings"

    __table_args__ = (
        CheckConstraint(
            "resource_kind IN ('guitar', 'body', 'component')",
            name="ck_catalog_media_bindings_resource_kind",
        ),
        CheckConstraint(
            "(resource_kind = 'guitar' AND guitar_id IS NOT NULL "
            "AND body_id IS NULL AND component_id IS NULL) OR "
            "(resource_kind = 'body' AND guitar_id IS NULL "
            "AND body_id IS NOT NULL AND component_id IS NULL) OR "
            "(resource_kind = 'component' AND guitar_id IS NULL "
            "AND body_id IS NULL AND component_id IS NOT NULL)",
            name="ck_catalog_media_bindings_canonical_reference",
        ),
        Index("ix_catalog_media_bindings_asset_id", "asset_id"),
        Index(
            "uq_catalog_media_bindings_guitar_id",
            "guitar_id",
            unique=True,
            postgresql_where=text("guitar_id IS NOT NULL"),
        ),
        Index(
            "uq_catalog_media_bindings_body_id",
            "body_id",
            unique=True,
            postgresql_where=text("body_id IS NOT NULL"),
        ),
        Index(
            "uq_catalog_media_bindings_component_id",
            "component_id",
            unique=True,
            postgresql_where=text("component_id IS NOT NULL"),
        ),
        PrimaryKeyConstraint("id", name="pk_catalog_media_bindings"),
    )

    id = Column(BigInteger, primary_key=True, autoincrement=True)
    resource_kind = Column(String(16), nullable=False)
    guitar_id = Column(
        Integer,
        ForeignKey(
            "guitars.id",
            name="fk_catalog_media_bindings_guitar_id_guitars",
            ondelete="RESTRICT",
        ),
        nullable=True,
    )
    body_id = Column(
        Integer,
        ForeignKey(
            "bodies.id",
            name="fk_catalog_media_bindings_body_id_bodies",
            ondelete="RESTRICT",
        ),
        nullable=True,
    )
    component_id = Column(
        Integer,
        ForeignKey(
            "components.id",
            name="fk_catalog_media_bindings_component_id_components",
            ondelete="RESTRICT",
        ),
        nullable=True,
    )
    asset_id = Column(
        PostgreSQLUUID(as_uuid=True),
        ForeignKey(
            "catalog_media_assets.id",
            name="fk_catalog_media_bindings_asset_id_catalog_media_assets",
            ondelete="RESTRICT",
        ),
        nullable=False,
    )
    public_url = Column(Text, nullable=False)
    updated_at = Column(
        DateTime(timezone=True),
        nullable=False,
        server_default=text("now()"),
    )
