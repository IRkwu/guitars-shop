from __future__ import annotations

import json
import re
from collections.abc import Mapping
from datetime import datetime, timezone
from uuid import UUID

from pydantic import ValidationError
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session

from app.core.errors import ConflictError, ResourceNotFoundError
from app.core.integrity import is_expected_unique_violation
from app.models.body import Body
from app.models.catalog_revision import CatalogRevision
from app.models.component import Component
from app.models.guitar import Guitar
from app.models.user import User
from app.modules.catalog.persistence import (
    metadata_token,
    persist_catalog_record,
    reviewed_live_token,
    snapshot_catalog_record,
)
from app.modules.catalog_admin.compatibility import (
    CanonicalRecord,
    CompatibilitySnapshotChanged,
    lock_publication_inventory,
    validate_publication_compatibility,
)
from app.modules.catalog_admin.errors import (
    CatalogIdentityConflictError,
    CatalogImageInvalidError,
    CatalogLiveConflictError,
    CatalogMediaUnavailableError,
    CatalogPayloadInvalidError,
    CatalogRevisionClosedError,
    CatalogRevisionStaleError,
    CatalogStockConflictError,
)
from app.modules.catalog_admin.media_settings import validate_public_base_url
from app.modules.catalog_admin.payloads import (
    validate_draft_payload,
    validate_preserved_image_link,
    validate_publish_payload,
)
from app.modules.catalog_admin.schemas import (
    PublicationRead,
    ResourceKind,
)
from app.modules.catalog_admin.transactions import run_revision_transaction
from app.repositories import (
    catalog_media_repository,
    catalog_revision_repository,
    guitar_gallery_repository,
)

_RESOURCE_MODELS: dict[ResourceKind, type[CanonicalRecord]] = {
    "guitar": Guitar,
    "body": Body,
    "component": Component,
}
_REVISION_REFERENCE_FIELDS: dict[ResourceKind, str] = {
    "guitar": "guitar_id",
    "body": "body_id",
    "component": "component_id",
}
_PAYLOAD_FIELDS: dict[ResourceKind, frozenset[str]] = {
    "guitar": frozenset(
        {
            "code",
            "model",
            "brand",
            "description",
            "purchase_price",
            "sale_price",
            "liquidation_price",
            "purchase_date",
            "wood_type",
            "image_link",
            "color",
            "stock",
            "is_custom",
            "is_active",
            "fret_count",
        }
    ),
    "body": frozenset(
        {
            "code",
            "name",
            "description",
            "sale_price",
            "stock",
            "image_link",
            "is_active",
            "stage_requirements",
        }
    ),
    "component": frozenset(
        {
            "code",
            "name",
            "type",
            "subtype",
            "purchase_price",
            "sale_price",
            "stock",
            "description",
            "purchase_date",
            "brand",
            "material",
            "image_link",
            "is_active",
            "compatible_body_codes",
        }
    ),
}
_SAFE_RULE = re.compile(r"^[a-z0-9_.-]{1,80}$")


def resolve_publish_stock(
    *,
    baseline_stock: int,
    draft_stock: int,
    live_stock: int,
) -> int:
    if draft_stock == baseline_stock:
        return live_stock
    if live_stock != baseline_stock:
        raise CatalogStockConflictError()
    return draft_stock


def _actor_id(actor: User) -> int:
    actor_id = getattr(actor, "id", None)
    if type(actor_id) is not int or actor_id < 1:
        raise ValueError("actor must be a persisted user.")
    return actor_id


def _kind(revision: CatalogRevision) -> ResourceKind:
    if type(revision.resource_kind) is not str or revision.resource_kind not in _RESOURCE_MODELS:
        raise CatalogIdentityConflictError(
            {"field": "resource_kind", "reason": "invalid_persisted_revision_kind"}
        )
    return revision.resource_kind  # type: ignore[return-value]


def _revision_payload(revision: CatalogRevision, kind: ResourceKind) -> dict[str, object]:
    try:
        return validate_draft_payload(kind, revision.payload)
    except ValidationError as error:
        raise CatalogPayloadInvalidError(_safe_validation_details(kind, error)) from error
    except (TypeError, ValueError):
        raise CatalogIdentityConflictError(
            {"field": "data", "reason": "invalid_persisted_revision_payload"}
        ) from None


def _safe_validation_details(
    kind: ResourceKind,
    error: ValidationError,
) -> dict[str, object]:
    safe_fields: set[tuple[str, str]] = set()
    known_fields = _PAYLOAD_FIELDS[kind]
    for issue in error.errors():
        location = issue.get("loc", ())
        field = next(
            (part for part in location if type(part) is str and part in known_fields),
            "data",
        )
        raw_rule = issue.get("type")
        rule = raw_rule if type(raw_rule) is str and _SAFE_RULE.fullmatch(raw_rule) else "invalid"
        safe_fields.add((field, rule))
    if not safe_fields:
        safe_fields.add(("data", "invalid"))
    return {
        "reason": "invalid_payload",
        "fields": [{"field": field, "rule": rule} for field, rule in sorted(safe_fields)],
    }


def _require_revision_reference(revision: CatalogRevision, kind: ResourceKind) -> int | None:
    expected_field = _REVISION_REFERENCE_FIELDS[kind]
    fields = tuple(_REVISION_REFERENCE_FIELDS.values())
    references = {name: getattr(revision, name) for name in fields}
    present = {name: value for name, value in references.items() if value is not None}
    if len(present) > 1 or (present and expected_field not in present):
        raise CatalogIdentityConflictError(
            {"field": "resource_kind", "reason": "invalid_canonical_reference"}
        )
    canonical_id = present.get(expected_field)
    if canonical_id is not None and (type(canonical_id) is not int or canonical_id < 1):
        raise CatalogIdentityConflictError(
            {"field": "canonical_id", "reason": "invalid_canonical_reference"}
        )
    return canonical_id


def _load_canonical(
    db: Session,
    *,
    kind: ResourceKind,
    canonical_id: int | None,
) -> CanonicalRecord | None:
    if canonical_id is None:
        return None
    model = _RESOURCE_MODELS[kind]
    canonical = db.query(model).filter(model.id == canonical_id).populate_existing().first()
    if canonical is None:
        raise CatalogIdentityConflictError(
            {"resource": kind, "field": "code", "reason": "canonical_identity_missing"}
        )
    if kind == "guitar" and isinstance(canonical, Guitar) and canonical.is_custom is True:
        raise CatalogIdentityConflictError(
            {
                "resource": "guitar",
                "field": "is_custom",
                "reason": "custom_guitars_are_not_managed_catalog_records",
            }
        )
    return canonical


def _require_version(revision: CatalogRevision, expected_version: int) -> None:
    if type(expected_version) is not int or expected_version < 1:
        raise ValueError("expected_version must be a positive integer.")
    if revision.version != expected_version:
        raise CatalogRevisionStaleError({"latest_revision_version": revision.version})


def _closed_revision(revision: CatalogRevision) -> CatalogRevisionClosedError:
    return CatalogRevisionClosedError(
        {
            "status": revision.status,
            "latest_revision_version": revision.version,
        }
    )


def _field_differences(
    baseline: Mapping[str, object] | None,
    current: Mapping[str, object],
) -> list[str]:
    before = {} if baseline is None else baseline
    return sorted(key for key in set(before) | set(current) if before.get(key) != current.get(key))


def _live_conflict_from_snapshot(
    revision: CatalogRevision,
    *,
    baseline: Mapping[str, object] | None,
    current: dict[str, object],
    proposed: Mapping[str, object],
) -> CatalogLiveConflictError:
    current_token = reviewed_live_token(current)
    return CatalogLiveConflictError(
        {
            "latest_revision_version": revision.version,
            "current_live_token": current_token,
            "current_live_data": current,
            "changed_fields": _field_differences(baseline, current),
            "proposed_data": dict(proposed),
        }
    )


def _stock_conflict(
    revision: CatalogRevision,
    *,
    baseline: Mapping[str, object],
    current: dict[str, object],
    proposed: Mapping[str, object],
) -> CatalogStockConflictError:
    return CatalogStockConflictError(
        {
            "latest_revision_version": revision.version,
            "current_live_token": reviewed_live_token(current),
            "current_live_data": current,
            "changed_fields": _field_differences(baseline, current),
            "proposed_data": dict(proposed),
        }
    )


def _raise_live_conflict(
    db: Session,
    revision: CatalogRevision,
    *,
    kind: ResourceKind,
    canonical: CanonicalRecord,
    proposed: Mapping[str, object],
) -> None:
    current = snapshot_catalog_record(db, resource_kind=kind, canonical=canonical)
    raise _live_conflict_from_snapshot(
        revision,
        baseline=revision.baseline_data,
        current=current,
        proposed=proposed,
    )


def _ensure_code_available(
    db: Session,
    *,
    revision: CatalogRevision,
    kind: ResourceKind,
    code: str,
    canonical: CanonicalRecord | None,
) -> None:
    model = _RESOURCE_MODELS[kind]
    existing = db.query(model).filter(model.code == code).populate_existing().first()
    if existing is not None and (canonical is None or existing.id != canonical.id):
        raise CatalogIdentityConflictError(
            {"resource": kind, "field": "code", "reason": "canonical_identity_exists"}
        )
    other_open = catalog_revision_repository.find_open_revision(db, kind, code)
    if other_open is not None and other_open.id != revision.id:
        raise CatalogIdentityConflictError(
            {
                "resource": "catalog_revision",
                "field": "code",
                "reason": "open_revision_reserves_code",
            }
        )


def _is_canonical_code_violation(error: IntegrityError, kind: ResourceKind) -> bool:
    table_name = {"guitar": "guitars", "body": "bodies", "component": "components"}[kind]
    return is_expected_unique_violation(
        error,
        constraint_name=f"ix_{table_name}_code",
        table_name=table_name,
        sqlite_columns=("code",),
    )


def _published_result(revision: CatalogRevision) -> PublicationRead:
    result = revision.publication_result
    if not isinstance(result, dict):
        raise CatalogIdentityConflictError(
            {"resource": "catalog_revision", "field": "publication_result", "reason": "missing"}
        )
    try:
        publication = PublicationRead.parse_obj(result)
    except ValidationError:
        raise CatalogIdentityConflictError(
            {"resource": "catalog_revision", "field": "publication_result", "reason": "invalid"}
        ) from None
    if (
        revision.status != "published"
        or publication.revision_id != revision.id
        or publication.revision_version != revision.version
        or publication.resource_kind != revision.resource_kind
        or publication.code != revision.code
        or publication.publication_state != "published"
    ):
        raise CatalogIdentityConflictError(
            {
                "resource": "catalog_revision",
                "field": "publication_result",
                "reason": "inconsistent",
            }
        )
    return publication


def _public_media_url(asset_id: UUID) -> str:
    from app.core.config import get_settings

    settings = get_settings()
    base = getattr(settings, "catalog_media_public_base_url", None)
    configured_base = validate_public_base_url(
        base,
        app_env=getattr(settings, "app_env", None),
    )
    public_url = f"{configured_base.rstrip('/')}/api/v1/catalog/media/{asset_id}"
    if len(public_url) > 8192:
        raise CatalogMediaUnavailableError({"reason": "configuration_invalid"})
    return public_url


def _resolve_publication_image(
    db: Session,
    revision: CatalogRevision,
    *,
    kind: ResourceKind,
    canonical: CanonicalRecord | None,
    data: dict[str, object],
) -> tuple[str, UUID | None, str | None]:

    asset_id = revision.primary_asset_id
    if asset_id is None:
        if data.get("image_link") is None:
            return "remove", None, None
        return "keep", None, None

    asset = catalog_media_repository.get_asset(db, asset_id, for_update=True)
    if asset is None or asset.ready is not True:
        raise CatalogImageInvalidError({"field": "primary_asset_id", "reason": "asset_not_ready"})
    if asset.revision_id != revision.id:
        if canonical is None or revision.baseline_data is None:
            raise CatalogImageInvalidError(
                {"field": "primary_asset_id", "reason": "asset_not_owned_by_revision"}
            )
        binding = catalog_media_repository.get_binding(db, kind, canonical.id, for_update=True)
        baseline_image = revision.baseline_data.get("image_link")
        if (
            binding is None
            or binding.asset_id != asset.id
            or binding.public_url != baseline_image
            or data.get("image_link") != baseline_image
        ):
            raise CatalogImageInvalidError(
                {
                    "field": "primary_asset_id",
                    "reason": "historical_asset_requires_explicit_resolution",
                }
            )
        return "keep", asset.id, binding.public_url

    public_url = _public_media_url(asset.id)
    data["image_link"] = public_url
    return "upsert", asset.id, public_url


def _apply_binding_change(
    db: Session,
    *,
    action: str,
    kind: ResourceKind,
    canonical: CanonicalRecord,
    asset_id: UUID | None,
    public_url: str | None,
) -> None:
    if action == "upsert":
        if asset_id is None or public_url is None:
            raise AssertionError("An asset binding requires an asset and public URL.")
        catalog_media_repository.upsert_binding(
            db,
            kind,
            canonical.id,
            asset_id,
            public_url,
        )
    elif action == "remove":
        catalog_media_repository.remove_binding(db, kind, canonical.id)


def publish_revision(
    db: Session,
    actor: User,
    revision_id: UUID,
    expected_version: int,
) -> PublicationRead:
    actor_id = _actor_id(actor)

    def operation() -> PublicationRead:
        revision = catalog_revision_repository.get_revision(db, revision_id, for_update=True)
        if revision is None:
            raise ResourceNotFoundError("catalog_revision")
        if revision.status == "published":
            return _published_result(revision)
        if revision.status != "open":
            raise _closed_revision(revision)
        _require_version(revision, expected_version)

        kind = _kind(revision)
        canonical_id = _require_revision_reference(revision, kind)
        canonical_before_lock = _load_canonical(db, kind=kind, canonical_id=canonical_id)
        raw_payload = _revision_payload(revision, kind)
        baseline = revision.baseline_data
        if baseline is not None and type(baseline) is not dict:
            raise CatalogIdentityConflictError(
                {"field": "baseline_data", "reason": "invalid_persisted_baseline"}
            )
        if baseline is None and revision.baseline_stock is not None:
            raise CatalogIdentityConflictError(
                {"field": "baseline_stock", "reason": "invalid_persisted_baseline"}
            )
        if baseline is not None and revision.baseline_stock is None:
            raise CatalogIdentityConflictError(
                {"field": "baseline_stock", "reason": "invalid_persisted_baseline"}
            )
        if baseline is not None and (
            type(revision.baseline_stock) is not int or revision.baseline_stock < 0
        ):
            raise CatalogIdentityConflictError(
                {"field": "baseline_stock", "reason": "invalid_persisted_baseline"}
            )

        if baseline is None:
            if "stock" not in raw_payload:
                raise CatalogPayloadInvalidError(
                    {
                        "reason": "invalid_payload",
                        "fields": [{"field": "stock", "rule": "value_error.missing"}],
                    }
                )
            candidate_data = dict(raw_payload)
        else:
            if (
                type(baseline.get("stock")) is not int
                or baseline.get("stock") != revision.baseline_stock
            ):
                raise CatalogIdentityConflictError(
                    {"field": "baseline_stock", "reason": "baseline_stock_mismatch"}
                )
            candidate_data = {**baseline, **raw_payload}
            if "stock" not in raw_payload:
                candidate_data["stock"] = revision.baseline_stock

        try:
            proposed = validate_publish_payload(kind, candidate_data)
        except ValidationError as error:
            raise CatalogPayloadInvalidError(_safe_validation_details(kind, error)) from error
        code = proposed.get("code")
        if type(code) is not str:
            raise CatalogPayloadInvalidError(
                {
                    "reason": "invalid_payload",
                    "fields": [{"field": "code", "rule": "value_error.missing"}],
                }
            )
        if canonical_before_lock is None and revision.code != code:
            raise CatalogIdentityConflictError(
                {"resource": kind, "field": "code", "reason": "revision_code_mismatch"}
            )
        _ensure_code_available(
            db,
            revision=revision,
            kind=kind,
            code=code,
            canonical=canonical_before_lock,
        )

        try:
            locks = lock_publication_inventory(
                db,
                resource_kind=kind,
                canonical=canonical_before_lock,
                proposed=proposed,
            )
        except CompatibilitySnapshotChanged as error:
            _raise_live_conflict(
                db,
                revision,
                kind=kind,
                canonical=error.canonical,
                proposed=proposed,
            )
        canonical = locks.canonical

        gallery_service = None
        gallery_state = None
        live_gallery_snapshot: dict[str, object] | None = None
        baseline_gallery_snapshot: dict[str, object] | None = None
        resolved_gallery: dict[str, object] | None = None
        if kind == "guitar":
            from app.modules.catalog_admin import gallery_service as gallery_tools

            gallery_service = gallery_tools
            empty_gallery: dict[str, object] = {"photos": [], "cover_id": None}
            if canonical is None:
                live_gallery_snapshot = empty_gallery
            else:
                live_gallery = gallery_service.read_live_gallery(
                    db,
                    canonical,
                    for_update=True,
                )
                if live_gallery is None:
                    raise CatalogIdentityConflictError(
                        {
                            "resource": "guitar_gallery_photo",
                            "field": "gallery",
                            "reason": "unavailable",
                        }
                    )
                live_gallery_snapshot = gallery_service.gallery_snapshot(live_gallery)
            gallery_state = gallery_service.read_draft_gallery(
                db,
                revision,
                for_update=True,
            )
            if gallery_state is None:
                raise CatalogIdentityConflictError(
                    {
                        "resource": "catalog_guitar_gallery_revision",
                        "field": "gallery",
                        "reason": "unavailable",
                    }
                )
            baseline_gallery_snapshot = gallery_state.baseline_snapshot

        if canonical is not None:
            if kind == "guitar" and isinstance(canonical, Guitar) and canonical.is_custom is True:
                raise CatalogIdentityConflictError(
                    {
                        "resource": "guitar",
                        "field": "is_custom",
                        "reason": "custom_guitars_are_not_managed_catalog_records",
                    }
                )
            current = snapshot_catalog_record(db, resource_kind=kind, canonical=canonical)
            if baseline is None:
                raise CatalogIdentityConflictError(
                    {"resource": kind, "field": "baseline_data", "reason": "missing"}
                )
            if gallery_service is not None:
                if baseline_gallery_snapshot is None:
                    raise CatalogIdentityConflictError(
                        {
                            "resource": "catalog_guitar_gallery_revision",
                            "field": "baseline_gallery",
                            "reason": "missing",
                        }
                    )
                assert live_gallery_snapshot is not None
                baseline_comparison = gallery_service.comparison_snapshot(
                    baseline,
                    baseline_gallery_snapshot,
                )
                current_comparison = gallery_service.comparison_snapshot(
                    current,
                    live_gallery_snapshot,
                )
                if metadata_token(baseline_comparison) != metadata_token(current_comparison):
                    current_live = gallery_service.live_comparison_snapshot(
                        current,
                        live_gallery_snapshot,
                    )
                    proposed_live = gallery_service.live_comparison_snapshot(
                        proposed,
                        gallery_state.gallery_snapshot,
                    )
                    raise CatalogLiveConflictError(
                        {
                            "latest_revision_version": revision.version,
                            "current_live_token": reviewed_live_token(current_live),
                            "current_live_data": current_live,
                            "changed_fields": gallery_service.changed_fields(
                                baseline,
                                baseline_gallery_snapshot,
                                current,
                                live_gallery_snapshot,
                            ),
                            "proposed_data": proposed_live,
                        }
                    )
            elif metadata_token(baseline) != metadata_token(current):
                raise _live_conflict_from_snapshot(
                    revision,
                    baseline=baseline,
                    current=current,
                    proposed=proposed,
                )
            if canonical.code != revision.code or proposed.get("code") != canonical.code:
                raise CatalogIdentityConflictError(
                    {"resource": kind, "field": "code", "reason": "canonical_code_changed"}
                )
            if type(proposed.get("stock")) is not int or type(current.get("stock")) is not int:
                raise CatalogIdentityConflictError(
                    {"resource": kind, "field": "stock", "reason": "invalid_persisted_stock"}
                )
            try:
                proposed["stock"] = resolve_publish_stock(
                    baseline_stock=revision.baseline_stock,
                    draft_stock=proposed["stock"],
                    live_stock=current["stock"],
                )
            except CatalogStockConflictError:
                raise _stock_conflict(
                    revision,
                    baseline=baseline,
                    current=current,
                    proposed=proposed,
                ) from None
        elif baseline is not None:
            raise CatalogIdentityConflictError(
                {"resource": kind, "field": "canonical_reference", "reason": "missing"}
            )

        try:
            validate_publication_compatibility(
                db,
                resource_kind=kind,
                canonical=canonical,
                proposed=proposed,
            )
        except CompatibilitySnapshotChanged as error:
            _raise_live_conflict(
                db,
                revision,
                kind=kind,
                canonical=error.canonical,
                proposed=proposed,
            )

        code = proposed.get("code")
        if type(code) is not str:
            raise CatalogPayloadInvalidError(
                {
                    "reason": "invalid_payload",
                    "fields": [{"field": "code", "rule": "value_error.missing"}],
                }
            )
        _ensure_code_available(
            db,
            revision=revision,
            kind=kind,
            code=code,
            canonical=canonical,
        )

        if gallery_service is not None:
            assert gallery_state is not None
            assert live_gallery_snapshot is not None
            baseline_for_resolution = (
                {"photos": [], "cover_id": None}
                if baseline_gallery_snapshot is None
                else baseline_gallery_snapshot
            )
            proposal = gallery_service.proposal_from_snapshot(gallery_state.gallery_snapshot)
            resolved_gallery = gallery_service.resolve_gallery_write(
                db,
                revision,
                proposal,
                baseline_for_resolution,
                live_gallery_snapshot,
                persisted_draft=(
                    gallery_state.gallery_snapshot if gallery_state.sidecar_exists else None
                ),
            )
            cover = gallery_service.cover_projection(resolved_gallery)
            proposed["image_link"] = cover["image_link"]
            asset_id = cover.get("primary_asset_id")
            public_url = cover.get("image_link")
            image_action = "upsert" if asset_id is not None else "remove"
        else:
            validate_preserved_image_link(proposed, baseline)
            image_action, asset_id, public_url = _resolve_publication_image(
                db,
                revision,
                kind=kind,
                canonical=canonical,
                data=proposed,
            )
        try:
            persisted = persist_catalog_record(
                db,
                resource_kind=kind,
                canonical=canonical,
                validated_data=proposed,
            )
        except IntegrityError as error:
            if _is_canonical_code_violation(error, kind):
                raise CatalogIdentityConflictError(
                    {"resource": kind, "field": "code", "reason": "canonical_identity_exists"}
                ) from error
            raise
        except ConflictError as error:
            if (
                getattr(error, "code", None) == "conflict"
                and getattr(error, "details", {}).get("field") == "code"
            ):
                raise CatalogIdentityConflictError(
                    {"resource": kind, "field": "code", "reason": "canonical_identity_exists"}
                ) from error
            raise

        _apply_binding_change(
            db,
            action=image_action,
            kind=kind,
            canonical=persisted,
            asset_id=asset_id,
            public_url=public_url,
        )

        if resolved_gallery is not None:
            cover_id = resolved_gallery["cover_id"]
            photos = resolved_gallery["photos"]
            assert isinstance(photos, list)
            guitar_gallery_repository.replace_photos(
                db,
                persisted.id,
                [
                    {
                        "photo_id": photo["id"],
                        "position": index,
                        "asset_id": None if photo["asset_id"] is None else UUID(photo["asset_id"]),
                        "legacy_url": photo["legacy_url"],
                        "alt_text": photo["alt_text"],
                        "is_cover": photo["id"] == cover_id,
                    }
                    for index, photo in enumerate(photos)
                ],
            )

        publication_time = datetime.now(timezone.utc)
        revision.payload = proposed
        revision.code = code
        reference_field = _REVISION_REFERENCE_FIELDS[kind]
        for field in _REVISION_REFERENCE_FIELDS.values():
            setattr(revision, field, persisted.id if field == reference_field else None)
        revision.status = "published"
        revision.version += 1
        revision.updated_by = actor_id
        revision.updated_at = publication_time
        publication = PublicationRead(
            revision_id=revision.id,
            revision_version=revision.version,
            resource_kind=kind,
            code=code,
            publication_state="published",
            published_at=publication_time,
        )
        revision.publication_result = json.loads(publication.json())
        catalog_revision_repository.append_revision_event(
            db,
            {
                "revision_id": revision.id,
                "actor_id": actor_id,
                "event_kind": "published",
                "revision_version": revision.version,
            },
        )
        if resolved_gallery is not None:
            guitar_gallery_repository.write_revision_gallery(
                db,
                revision.id,
                resolved_gallery,
                baseline_gallery_snapshot,
            )
        return publication

    return run_revision_transaction(db, operation)
