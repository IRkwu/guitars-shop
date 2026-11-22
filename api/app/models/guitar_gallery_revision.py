from sqlalchemy import CheckConstraint, Column, ForeignKey, PrimaryKeyConstraint
from sqlalchemy.dialects.postgresql import JSONB
from sqlalchemy.dialects.postgresql import UUID as PostgreSQLUUID

from app.database.base import Base


class GuitarGalleryRevision(Base):
    __tablename__ = "catalog_guitar_gallery_revisions"

    __table_args__ = (
        PrimaryKeyConstraint("revision_id", name="pk_catalog_guitar_gallery_revisions"),
        CheckConstraint(
            "jsonb_typeof(gallery) = 'object'",
            name="ck_guitar_gallery_revision_object",
        ),
        CheckConstraint(
            "baseline_gallery IS NULL OR jsonb_typeof(baseline_gallery) = 'object'",
            name="ck_guitar_gallery_revision_baseline_object",
        ),
    )

    revision_id = Column(
        PostgreSQLUUID(as_uuid=True),
        ForeignKey(
            "catalog_revisions.id",
            name="fk_catalog_gallery_revisions_revision_id",
            ondelete="RESTRICT",
        ),
        nullable=False,
    )
    gallery = Column(JSONB, nullable=False)
    baseline_gallery = Column(JSONB(none_as_null=True), nullable=True)
