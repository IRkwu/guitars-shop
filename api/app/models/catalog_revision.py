from uuid import uuid4

from sqlalchemy import (
    CheckConstraint,
    Column,
    DateTime,
    ForeignKey,
    Index,
    Integer,
    PrimaryKeyConstraint,
    String,
    text,
)
from sqlalchemy.dialects.postgresql import JSONB
from sqlalchemy.dialects.postgresql import UUID as PostgreSQLUUID

from app.database.base import Base


class CatalogRevision(Base):
    __tablename__ = "catalog_revisions"

    __table_args__ = (
        CheckConstraint(
            "resource_kind IN ('guitar', 'body', 'component')",
            name="ck_catalog_revisions_resource_kind",
        ),
        CheckConstraint(
            "status IN ('open', 'published', 'discarded')",
            name="ck_catalog_revisions_status",
        ),
        CheckConstraint(
            "version >= 1",
            name="ck_catalog_revisions_version_positive",
        ),
        CheckConstraint(
            "code IS NULL OR code ~ '^[a-z0-9]+(-[a-z0-9]+)*$'",
            name="ck_catalog_revisions_code_lower_kebab",
        ),
        CheckConstraint(
            "baseline_stock IS NULL OR baseline_stock >= 0",
            name="ck_catalog_revisions_baseline_stock_non_negative",
        ),
        CheckConstraint(
            "(guitar_id IS NULL AND body_id IS NULL AND component_id IS NULL) OR "
            "(resource_kind = 'guitar' AND guitar_id IS NOT NULL "
            "AND body_id IS NULL AND component_id IS NULL) OR "
            "(resource_kind = 'body' AND guitar_id IS NULL "
            "AND body_id IS NOT NULL AND component_id IS NULL) OR "
            "(resource_kind = 'component' AND guitar_id IS NULL "
            "AND body_id IS NULL AND component_id IS NOT NULL)",
            name="ck_catalog_revisions_canonical_reference",
        ),
        CheckConstraint(
            "status <> 'published' OR "
            "((resource_kind = 'guitar' AND guitar_id IS NOT NULL "
            "AND body_id IS NULL AND component_id IS NULL) OR "
            "(resource_kind = 'body' AND guitar_id IS NULL "
            "AND body_id IS NOT NULL AND component_id IS NULL) OR "
            "(resource_kind = 'component' AND guitar_id IS NULL "
            "AND body_id IS NULL AND component_id IS NOT NULL)) "
            "AND publication_result IS NOT NULL",
            name="ck_catalog_revisions_published_reference",
        ),
        PrimaryKeyConstraint("id", name="pk_catalog_revisions"),
        Index(
            "uq_catalog_revisions_open_guitar",
            "guitar_id",
            unique=True,
            postgresql_where=text("status = 'open' AND guitar_id IS NOT NULL"),
        ),
        Index(
            "uq_catalog_revisions_open_body",
            "body_id",
            unique=True,
            postgresql_where=text("status = 'open' AND body_id IS NOT NULL"),
        ),
        Index(
            "uq_catalog_revisions_open_component",
            "component_id",
            unique=True,
            postgresql_where=text("status = 'open' AND component_id IS NOT NULL"),
        ),
        Index(
            "uq_catalog_revisions_open_kind_code",
            "resource_kind",
            "code",
            unique=True,
            postgresql_where=text("status = 'open' AND code IS NOT NULL"),
        ),
    )

    id = Column(
        PostgreSQLUUID(as_uuid=True),
        primary_key=True,
        default=uuid4,
    )
    resource_kind = Column(String(16), nullable=False)
    code = Column(String(100), nullable=True)
    guitar_id = Column(
        Integer,
        ForeignKey(
            "guitars.id",
            name="fk_catalog_revisions_guitar_id_guitars",
            ondelete="RESTRICT",
        ),
        nullable=True,
    )
    body_id = Column(
        Integer,
        ForeignKey(
            "bodies.id",
            name="fk_catalog_revisions_body_id_bodies",
            ondelete="RESTRICT",
        ),
        nullable=True,
    )
    component_id = Column(
        Integer,
        ForeignKey(
            "components.id",
            name="fk_catalog_revisions_component_id_components",
            ondelete="RESTRICT",
        ),
        nullable=True,
    )
    payload = Column(
        JSONB,
        nullable=False,
        default=dict,
        server_default=text("'{}'::jsonb"),
    )
    initial_request_hash = Column(String(64), nullable=True)
    baseline_data = Column(JSONB, nullable=True)
    baseline_stock = Column(Integer, nullable=True)
    version = Column(Integer, nullable=False, default=1, server_default=text("1"))
    status = Column(
        String(16),
        nullable=False,
        default="open",
        server_default=text("'open'"),
    )
    primary_asset_id = Column(PostgreSQLUUID(as_uuid=True), nullable=True)
    created_by = Column(
        Integer,
        ForeignKey(
            "users.id",
            name="fk_catalog_revisions_created_by_users",
            ondelete="RESTRICT",
        ),
        nullable=False,
    )
    updated_by = Column(
        Integer,
        ForeignKey(
            "users.id",
            name="fk_catalog_revisions_updated_by_users",
            ondelete="RESTRICT",
        ),
        nullable=False,
    )
    created_at = Column(
        DateTime(timezone=True),
        nullable=False,
        server_default=text("now()"),
    )
    updated_at = Column(
        DateTime(timezone=True),
        nullable=False,
        server_default=text("now()"),
    )
    publication_result = Column(JSONB, nullable=True)
