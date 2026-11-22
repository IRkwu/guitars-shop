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
    text,
)

from app.database.base import Base


class CatalogRevisionEvent(Base):
    __tablename__ = "catalog_revision_events"

    __table_args__ = (
        CheckConstraint(
            "event_kind IN ('created', 'saved', 'published', 'discarded', "
            "'restored', 'rebased', 'image_uploaded')",
            name="ck_catalog_revision_events_event_kind",
        ),
        CheckConstraint(
            "revision_version >= 1",
            name="ck_catalog_revision_events_revision_version_positive",
        ),
        Index("ix_catalog_revision_events_revision_id", "revision_id"),
        PrimaryKeyConstraint("id", name="pk_catalog_revision_events"),
    )

    id = Column(BigInteger, primary_key=True, autoincrement=True)
    revision_id = Column(
        "revision_id",
        ForeignKey(
            "catalog_revisions.id",
            name="fk_catalog_revision_events_revision_id_catalog_revisions",
            ondelete="RESTRICT",
        ),
        nullable=False,
    )
    actor_id = Column(
        Integer,
        ForeignKey(
            "users.id",
            name="fk_catalog_revision_events_actor_id_users",
            ondelete="RESTRICT",
        ),
        nullable=False,
    )
    event_kind = Column(String(16), nullable=False)
    revision_version = Column(Integer, nullable=False)
    created_at = Column(
        DateTime(timezone=True),
        nullable=False,
        server_default=text("now()"),
    )
