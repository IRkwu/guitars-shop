from __future__ import annotations

import hashlib
import json
from dataclasses import dataclass
from typing import Literal
from uuid import UUID

from sqlalchemy import func
from sqlalchemy.orm import Session

from app.core.errors import ResourceNotFoundError
from app.models.body import Body
from app.models.catalog_media_asset import CatalogMediaAsset
from app.models.catalog_revision import CatalogRevision
from app.models.component import Component
from app.models.guitar import Guitar
from app.models.user import User
from app.modules.catalog.persistence import reviewed_live_token, snapshot_catalog_record
from app.modules.catalog_admin.errors import (
    CatalogIdentityConflictError,
    CatalogImageInvalidError,
    CatalogLiveConflictError,
    CatalogRevisionClosedError,
    CatalogRevisionStaleError,
)
from app.modules.catalog_admin.payloads import (
    validate_draft_payload,
    validate_preserved_image_link,
)
from app.modules.catalog_admin.schemas import (
    CreateRevision,
    DiscardRevision,
    GalleryRevisionRead,
    PublicationRead,
    RebaseRevision,
    ResourceKind,
    RestoreRevision,
    RevisionRead,
    SaveRevision,
)
from app.modules.catalog_admin.transactions import run_revision_transaction
from app.repositories import (
    catalog_media_repository,
    catalog_revision_repository,
    guitar_gallery_repository,
)

CanonicalRecord = Guitar | Body | Component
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
_CANONICAL_LOCK_ORDER: tuple[ResourceKind, ...] = ("body", "component", "guitar")
_UNSET = object()


@dataclass(frozen=True)
class _RevisionCreationOutcome:
    revision: RevisionRead
    created: bool


def _actor_id(actor: User) -> int:
    actor_id = getattr(actor, "id", None)
    if type(actor_id) is not int or actor_id < 1:
        raise ValueError("actor must be a persisted user.")
    return actor_id


def _identity_conflict(
    *,
    field: str = "code",
    reason: str = "already_reserved",
    resource: str = "catalog_revision",
) -> None:
    raise CatalogIdentityConflictError({"resource": resource, "field": field, "reason": reason})


def _require_kind(value: object) -> ResourceKind:
    if type(value) is not str or value not in _RESOURCE_MODELS:
        raise ValueError("resource_kind must be guitar, body, or component.")
    return value  # type: ignore[return-value]


def _canonical_by_code(
    db: Session,
    kind: ResourceKind,
    code: str,
) -> CanonicalRecord | None:
    model = _RESOURCE_MODELS[kind]
    return db.query(model).filter(model.code == code).populate_existing().with_for_update().first()


def _canonical_by_id(
    db: Session,
    kind: ResourceKind,
    canonical_id: int,
) -> CanonicalRecord | None:
    if kind not in _CANONICAL_LOCK_ORDER:
        raise ValueError("Unsupported canonical lock kind.")
    model = _RESOURCE_MODELS[kind]
    return (
        db.query(model)
        .filter(model.id == canonical_id)
        .populate_existing()
        .with_for_update()
        .first()
    )


def _reject_custom_guitar(kind: ResourceKind, canonical: CanonicalRecord) -> None:
    if kind == "guitar" and isinstance(canonical, Guitar) and canonical.is_custom is True:
        _identity_conflict(
            field="is_custom",
            reason="custom_guitars_are_not_managed_catalog_records",
            resource="guitar",
        )


def _canonical_reference_id(revision: CatalogRevision) -> int | None:
    kind = _require_kind(revision.resource_kind)
    expected_field = _REVISION_REFERENCE_FIELDS[kind]
    references = {
        field_name: getattr(revision, field_name)
        for field_name in _REVISION_REFERENCE_FIELDS.values()
    }
    present = {name: value for name, value in references.items() if value is not None}
    if len(present) > 1 or (present and expected_field not in present):
        _identity_conflict(
            field="resource_kind",
            reason="invalid_canonical_reference",
        )
    return present.get(expected_field)


def _ensure_code_available(
    db: Session,
    *,
    kind: ResourceKind,
    code: str | None,
    allowed_canonical_id: int | None = None,
    excluded_revision_id: UUID | None = None,
) -> None:
    if code is None:
        return
    canonical = _canonical_by_code(db, kind, code)
    if canonical is not None and canonical.id != allowed_canonical_id:
        _identity_conflict(reason="canonical_identity_exists")

    open_revision = catalog_revision_repository.find_open_revision(db, kind, code)
    if open_revision is not None and open_revision.id != excluded_revision_id:
        _identity_conflict(reason="open_revision_reserves_code")


def _fingerprint(kind: ResourceKind, data: dict[str, object]) -> str:
    canonical_request = json.dumps(
        {"resource_kind": kind, "data": data},
        sort_keys=True,
        separators=(",", ":"),
        ensure_ascii=False,
    )
    return hashlib.sha256(canonical_request.encode("utf-8")).hexdigest()


def _revision_payload(revision: CatalogRevision) -> dict[str, object]:
    try:
        payload = validate_draft_payload(revision.resource_kind, revision.payload)
    except (TypeError, ValueError):
        _identity_conflict(
            field="data",
            reason="invalid_persisted_revision_payload",
        )
    return payload


def _revision_asset(
    db: Session,
    revision: CatalogRevision,
) -> CatalogMediaAsset | None:
    if revision.primary_asset_id is None:
        return None
    asset = catalog_media_repository.get_asset(db, revision.primary_asset_id)
    if asset is None or asset.ready is not True:
        _identity_conflict(
            field="primary_asset_id",
            reason="attached_asset_is_unavailable",
            resource="catalog_media_asset",
        )
    return asset


def _revision_read(
    db: Session,
    revision: CatalogRevision,
    *,
    include_gallery: bool = False,
) -> RevisionRead:
    primary_asset = _revision_asset(db, revision)
    gallery_state = None
    if include_gallery and revision.resource_kind == "guitar":
        from app.modules.catalog_admin import gallery_service

        gallery_state = gallery_service.read_draft_gallery(db, revision)

    asset_read = None
    if primary_asset is not None:
        historical_guitar_asset = (
            revision.resource_kind == "guitar"
            and primary_asset.revision_id != revision.id
        )
        if not historical_guitar_asset or gallery_state is not None:
            asset_read = {
                "id": primary_asset.id,
                "revision_id": primary_asset.revision_id,
                "mime_type": primary_asset.mime_type,
                "byte_size": primary_asset.byte_size,
                "width": primary_asset.width,
                "height": primary_asset.height,
                "preview_path": f"/api/v1/admin/catalog/media/{primary_asset.id}",
            }
    publication_result = revision.publication_result
    values = dict(
        id=revision.id,
        resource_kind=revision.resource_kind,
        code=revision.code,
        status=revision.status,
        version=revision.version,
        data=revision.payload,
        baseline_data=revision.baseline_data,
        baseline_stock=revision.baseline_stock,
        primary_asset=asset_read,
        created_at=revision.created_at,
        updated_at=revision.updated_at,
        publication_result=(
            None if publication_result is None else PublicationRead.parse_obj(publication_result)
        ),
    )
    if include_gallery and revision.resource_kind == "guitar":
        return GalleryRevisionRead(
            **values,
            gallery_available=gallery_state is not None,
            gallery=None if gallery_state is None else gallery_state.gallery,
            baseline_gallery=(
                None if gallery_state is None else gallery_state.baseline_gallery
            ),
        )
    return RevisionRead(**values)


def read_revision(
    db: Session,
    revision_id: UUID,
    *,
    include_gallery: bool = False,
) -> RevisionRead:
    revision = catalog_revision_repository.get_revision(db, revision_id)
    if revision is None:
        raise ResourceNotFoundError("catalog_revision")
    return _revision_read(db, revision, include_gallery=include_gallery)


def _locked_revision(db: Session, revision_id: UUID) -> CatalogRevision:
    revision = catalog_revision_repository.get_revision(db, revision_id, for_update=True)
    if revision is None:
        raise ResourceNotFoundError("catalog_revision")
    return revision


def _require_expected_version(revision: CatalogRevision, expected_version: int) -> None:
    if revision.version != expected_version:
        raise CatalogRevisionStaleError({"latest_revision_version": revision.version})


def _require_open_revision(revision: CatalogRevision) -> None:
    if revision.status != "open":
        raise CatalogRevisionClosedError(
            {
                "status": revision.status,
                "latest_revision_version": revision.version,
            }
        )


def _touch_revision(
    db: Session,
    revision: CatalogRevision,
    *,
    actor_id: int,
    event_kind: Literal["saved", "discarded", "restored", "rebased"],
) -> None:
    revision.version += 1
    revision.updated_by = actor_id
    revision.updated_at = func.now()
    db.flush()
    db.refresh(revision)
    catalog_revision_repository.append_revision_event(
        db,
        {
            "revision_id": revision.id,
            "actor_id": actor_id,
            "event_kind": event_kind,
            "revision_version": revision.version,
        },
    )


def _asset_invalid(reason: str) -> None:
    raise CatalogImageInvalidError({"field": "primary_asset_id", "reason": reason})


def _validate_attached_asset(
    db: Session,
    revision: CatalogRevision,
    *,
    data: dict[str, object],
    baseline_data: dict[str, object] | None,
    requested_asset_id: UUID | None = None,
    lock_asset: bool = False,
) -> CatalogMediaAsset:
    asset_id = revision.primary_asset_id if requested_asset_id is None else requested_asset_id
    if asset_id is None:
        _asset_invalid("asset_missing")
    asset = catalog_media_repository.get_asset(db, asset_id, for_update=lock_asset)
    if asset is None or asset.ready is not True:
        _asset_invalid("asset_not_ready")

    if asset.revision_id == revision.id:
        return asset

    baseline_image = None if baseline_data is None else baseline_data.get("image_link")
    if (
        asset.id == revision.primary_asset_id
        and baseline_data is not None
        and data.get("image_link") == baseline_image
    ):
        return asset
    _asset_invalid("asset_not_owned_by_revision")


def _resolve_primary_asset(
    db: Session,
    revision: CatalogRevision,
    *,
    data: dict[str, object],
    changed_data: dict[str, object],
    baseline_data: dict[str, object] | None,
    request_fields: set[str],
    requested_asset_id: UUID | None,
) -> None:
    asset_was_provided = "primary_asset_id" in request_fields
    if asset_was_provided and requested_asset_id is None:
        revision.primary_asset_id = None
        data["image_link"] = None
        return

    if asset_was_provided:
        assert requested_asset_id is not None
        asset = _validate_attached_asset(
            db,
            revision,
            data=data,
            baseline_data=baseline_data,
            requested_asset_id=requested_asset_id,
            lock_asset=True,
        )
        revision.primary_asset_id = asset.id
        return

    if "image_link" in changed_data and changed_data["image_link"] is None:
        revision.primary_asset_id = None
        return

    if revision.primary_asset_id is not None:
        _validate_attached_asset(
            db,
            revision,
            data=data,
            baseline_data=baseline_data,
        )


def _create_revision_with_outcome(
    db: Session,
    actor: User,
    request: CreateRevision,
    *,
    include_gallery: bool = False,
) -> _RevisionCreationOutcome:
    actor_id = _actor_id(actor)
    kind = _require_kind(request.resource_kind)
    initial_data = validate_draft_payload(kind, request.data)
    validate_preserved_image_link(initial_data, None)
    fingerprint = _fingerprint(kind, initial_data)

    def matching_existing() -> _RevisionCreationOutcome | None:
        existing = catalog_revision_repository.get_revision(
            db,
            request.revision_id,
            for_update=True,
        )
        if (
            existing is None
            or existing.created_by != actor_id
            or existing.resource_kind != kind
            or existing.initial_request_hash != fingerprint
        ):
            return None
        return _RevisionCreationOutcome(
            _revision_read(db, existing, include_gallery=include_gallery),
            created=False,
        )

    def operation() -> _RevisionCreationOutcome:
        existing = catalog_revision_repository.get_revision(db, request.revision_id)
        if existing is not None:
            if (
                existing.created_by != actor_id
                or existing.resource_kind != kind
                or existing.initial_request_hash != fingerprint
            ):
                _identity_conflict(
                    field="revision_id",
                    reason="idempotency_key_reused",
                )
            return _RevisionCreationOutcome(
                _revision_read(db, existing, include_gallery=include_gallery),
                created=False,
            )

        code = initial_data.get("code")
        _ensure_code_available(db, kind=kind, code=code)
        values: dict[str, object] = {
            "id": request.revision_id,
            "resource_kind": kind,
            "code": code,
            "payload": initial_data,
            "initial_request_hash": fingerprint,
            "baseline_data": None,
            "baseline_stock": None,
            "version": 1,
            "status": "open",
            "primary_asset_id": None,
            "created_by": actor_id,
            "updated_by": actor_id,
        }
        revision = catalog_revision_repository.insert_revision(db, values)
        db.refresh(revision)
        if kind == "guitar":
            from app.modules.catalog_admin import gallery_service

            gallery_service.ensure_revision_sidecar(db, revision)
        catalog_revision_repository.append_revision_event(
            db,
            {
                "revision_id": revision.id,
                "actor_id": actor_id,
                "event_kind": "created",
                "revision_version": revision.version,
            },
        )
        return _RevisionCreationOutcome(
            _revision_read(db, revision, include_gallery=include_gallery),
            created=True,
        )

    return run_revision_transaction(
        db,
        operation,
        identity_conflict_recovery=matching_existing,
    )


def create_revision(
    db: Session,
    actor: User,
    request: CreateRevision,
    *,
    include_gallery: bool = False,
) -> RevisionRead:
    return _create_revision_with_outcome(
        db,
        actor,
        request,
        include_gallery=include_gallery,
    ).revision


def _open_revision_with_outcome(
    db: Session,
    actor: User,
    resource_kind: ResourceKind,
    code: str,
    *,
    include_gallery: bool = False,
) -> _RevisionCreationOutcome:
    actor_id = _actor_id(actor)
    kind = _require_kind(resource_kind)
    opened_canonical_id: int | None = None

    def recover_concurrent_open() -> _RevisionCreationOutcome | None:
        if opened_canonical_id is None:
            return None
        existing = catalog_revision_repository.find_open_revision_for_canonical(
            db,
            kind,
            opened_canonical_id,
        )
        return (
            None
            if existing is None
            else _RevisionCreationOutcome(
                _revision_read(db, existing, include_gallery=include_gallery),
                created=False,
            )
        )

    def operation() -> _RevisionCreationOutcome:
        nonlocal opened_canonical_id
        existing = catalog_revision_repository.find_open_revision_for_canonical_code(
            db,
            kind,
            code,
        )
        if existing is not None:
            if kind == "guitar":
                existing = _locked_revision(db, existing.id)
                if existing.status == "open":
                    canonical_id = _canonical_reference_id(existing)
                    if canonical_id is None:
                        _identity_conflict(
                            field="resource_kind",
                            reason="invalid_canonical_reference",
                        )
                    canonical = _canonical_by_id(db, kind, canonical_id)
                    if canonical is None:
                        raise ResourceNotFoundError(kind)
                    _reject_custom_guitar(kind, canonical)

                    from app.modules.catalog_admin import gallery_service

                    gallery_service.ensure_revision_sidecar(db, existing)
                elif existing.status != "open":
                    existing = None
        if existing is not None:
            return _RevisionCreationOutcome(
                _revision_read(db, existing, include_gallery=include_gallery),
                created=False,
            )

        canonical = _canonical_by_code(db, kind, code)
        if canonical is None:
            raise ResourceNotFoundError(kind)
        _reject_custom_guitar(kind, canonical)
        opened_canonical_id = canonical.id

        existing = catalog_revision_repository.find_open_revision_for_canonical(
            db,
            kind,
            canonical.id,
        )
        if existing is not None:
            return _RevisionCreationOutcome(
                _revision_read(db, existing, include_gallery=include_gallery),
                created=False,
            )

        live_data = snapshot_catalog_record(
            db,
            resource_kind=kind,
            canonical=canonical,
        )
        canonical_code = live_data["code"]
        if type(canonical_code) is not str:
            _identity_conflict(field="code", reason="invalid_persisted_canonical_code")
        _ensure_code_available(
            db,
            kind=kind,
            code=canonical_code,
            allowed_canonical_id=canonical.id,
        )

        reference_field = _REVISION_REFERENCE_FIELDS[kind]
        values: dict[str, object] = {
            "resource_kind": kind,
            "code": canonical_code,
            reference_field: canonical.id,
            "payload": live_data,
            "initial_request_hash": None,
            "baseline_data": live_data,
            "baseline_stock": live_data.get("stock"),
            "version": 1,
            "status": "open",
            "primary_asset_id": None,
            "created_by": actor_id,
            "updated_by": actor_id,
        }

        binding = catalog_media_repository.get_binding(db, kind, canonical.id)
        if binding is not None and binding.public_url == live_data.get("image_link"):
            bound_asset = catalog_media_repository.get_asset(db, binding.asset_id)
            if bound_asset is not None and bound_asset.ready is True:
                values["primary_asset_id"] = bound_asset.id

        revision = catalog_revision_repository.insert_revision(db, values)
        db.refresh(revision)
        if kind == "guitar":
            from app.modules.catalog_admin import gallery_service

            live_gallery = gallery_service.read_live_gallery(db, canonical)
            gallery_service.ensure_revision_sidecar(
                db,
                revision,
                initial_gallery=live_gallery,
            )
        catalog_revision_repository.append_revision_event(
            db,
            {
                "revision_id": revision.id,
                "actor_id": actor_id,
                "event_kind": "created",
                "revision_version": revision.version,
            },
        )
        return _RevisionCreationOutcome(
            _revision_read(db, revision, include_gallery=include_gallery),
            created=True,
        )

    return run_revision_transaction(
        db,
        operation,
        identity_conflict_recovery=recover_concurrent_open,
    )


def open_revision(
    db: Session,
    actor: User,
    resource_kind: ResourceKind,
    code: str,
    *,
    include_gallery: bool = False,
) -> RevisionRead:
    return _open_revision_with_outcome(
        db,
        actor,
        resource_kind,
        code,
        include_gallery=include_gallery,
    ).revision


def save_revision(
    db: Session,
    actor: User,
    revision_id: UUID,
    request: SaveRevision,
    *,
    include_gallery: bool = False,
) -> RevisionRead:
    actor_id = _actor_id(actor)

    def operation() -> RevisionRead:
        revision = _locked_revision(db, revision_id)
        _require_expected_version(revision, request.expected_version)
        _require_open_revision(revision)
        kind = _require_kind(revision.resource_kind)
        request_fields = set(request.__fields_set__)
        gallery_requested = "gallery" in request_fields
        if gallery_requested and kind != "guitar":
            raise CatalogImageInvalidError(
                {"field": "gallery", "reason": "guitars_only"}
            )
        stored_data = _revision_payload(revision)
        changed_data = validate_draft_payload(kind, request.data)
        merged_data = {**stored_data, **changed_data}

        canonical_id = _canonical_reference_id(revision)
        canonical = None
        if canonical_id is not None:
            canonical = _canonical_by_id(db, kind, canonical_id)
            if canonical is None:
                _identity_conflict(
                    field="code",
                    reason="canonical_identity_missing",
                )
            _reject_custom_guitar(kind, canonical)
            if canonical.code != revision.code:
                _identity_conflict(
                    field="code",
                    reason="canonical_code_changed",
                )
            if "code" in changed_data and changed_data["code"] != revision.code:
                _identity_conflict(reason="code_immutable_after_canonical_binding")

        if canonical_id is not None:
            merged_data["code"] = revision.code
        elif "code" in merged_data:
            revision.code = merged_data["code"]
        elif revision.code is not None:
            merged_data["code"] = revision.code

        merged_data = validate_draft_payload(kind, merged_data)
        _ensure_code_available(
            db,
            kind=kind,
            code=revision.code,
            allowed_canonical_id=canonical_id,
            excluded_revision_id=revision.id,
        )

        return_gallery = include_gallery or gallery_requested
        if kind == "guitar":
            from app.modules.catalog_admin import gallery_service

            empty_gallery = {"photos": [], "cover_id": None}
            if canonical is None:
                live_gallery = empty_gallery
            else:
                live_read = gallery_service.read_live_gallery(
                    db,
                    canonical,
                    for_update=True,
                )
                assert live_read is not None
                live_gallery = gallery_service.gallery_snapshot(live_read)

            gallery_state = gallery_service.read_draft_gallery(
                db,
                revision,
                for_update=True,
            )
            assert gallery_state is not None
            current_gallery = gallery_state.gallery_snapshot
            baseline_gallery = gallery_state.baseline_snapshot
            if (
                not gallery_state.sidecar_exists
                and canonical is not None
                and baseline_gallery is not None
                and gallery_service.stable_gallery(baseline_gallery)
                != gallery_service.stable_gallery(live_gallery)
            ):
                raise CatalogLiveConflictError(
                    {
                        "latest_revision_version": revision.version,
                        "changed_fields": ["gallery"],
                        "reason": "legacy_gallery_baseline_conflict",
                    }
                )

            legacy_cover_fields: dict[str, object] = {}
            if "image_link" in changed_data:
                legacy_cover_fields["image_link"] = changed_data["image_link"]
            if "primary_asset_id" in request_fields:
                legacy_cover_fields["primary_asset_id"] = request.primary_asset_id

            if gallery_requested:
                assert request.gallery is not None
                gallery_proposal = request.gallery
                legacy_cover_changed = False
                candidate_gallery = current_gallery
            else:
                candidate_gallery, legacy_cover_changed = gallery_service.resolve_legacy_cover_change(
                    current_gallery,
                    code=revision.code or str(merged_data.get("code") or ""),
                    **legacy_cover_fields,
                )
                legacy_url_replacement = (
                    legacy_cover_changed
                    and candidate_gallery["photos"]
                    and all(photo["asset_id"] is None for photo in candidate_gallery["photos"])
                )
                if legacy_url_replacement:
                    resolved_gallery = candidate_gallery
                    gallery_proposal = None
                else:
                    gallery_proposal = gallery_service.proposal_from_snapshot(candidate_gallery)

            if gallery_proposal is not None:
                resolved_gallery = gallery_service.resolve_gallery_write(
                    db,
                    revision,
                    gallery_proposal,
                    baseline_gallery or empty_gallery,
                    live_gallery,
                    persisted_draft=(
                        gallery_state.gallery_snapshot if gallery_state.sidecar_exists else None
                    ),
                )
            cover = gallery_service.cover_projection(resolved_gallery)
            requested_image_link = changed_data.get("image_link", _UNSET)
            if requested_image_link is not _UNSET and requested_image_link != cover["image_link"]:
                raise CatalogImageInvalidError(
                    {"field": "image_link", "reason": "image_link_must_match_gallery_cover"}
                )

            if "primary_asset_id" in request_fields:
                cover_asset_id = cover["primary_asset_id"]
                if cover_asset_id != request.primary_asset_id:
                    raise CatalogImageInvalidError(
                        {"field": "gallery", "reason": "primary_asset_must_be_gallery_cover"}
                    )

            merged_data["image_link"] = cover["image_link"]
            revision.primary_asset_id = cover["primary_asset_id"]
            merged_data = validate_draft_payload(kind, merged_data)
            if gallery_requested or "primary_asset_id" in request_fields or legacy_cover_changed or not gallery_state.sidecar_exists:
                guitar_gallery_repository.write_revision_gallery(
                    db,
                    revision.id,
                    resolved_gallery,
                    baseline_gallery,
                )
        else:
            validate_preserved_image_link(merged_data, revision.baseline_data)
            _resolve_primary_asset(
                db,
                revision,
                data=merged_data,
                changed_data=changed_data,
                baseline_data=revision.baseline_data,
                request_fields=request_fields,
                requested_asset_id=request.primary_asset_id,
            )
        revision.payload = merged_data
        revision.code = merged_data.get("code")
        _touch_revision(
            db,
            revision,
            actor_id=actor_id,
            event_kind="saved",
        )
        return _revision_read(db, revision, include_gallery=return_gallery)

    return run_revision_transaction(db, operation)


def discard_revision(
    db: Session,
    actor: User,
    revision_id: UUID,
    request: DiscardRevision,
    *,
    include_gallery: bool = False,
) -> RevisionRead:
    actor_id = _actor_id(actor)

    def operation() -> RevisionRead:
        revision = _locked_revision(db, revision_id)
        _require_expected_version(revision, request.expected_version)
        _require_open_revision(revision)
        revision.status = "discarded"
        _touch_revision(
            db,
            revision,
            actor_id=actor_id,
            event_kind="discarded",
        )
        return _revision_read(db, revision, include_gallery=include_gallery)

    return run_revision_transaction(db, operation)


def restore_revision(
    db: Session,
    actor: User,
    revision_id: UUID,
    request: RestoreRevision,
    *,
    include_gallery: bool = False,
) -> RevisionRead:
    actor_id = _actor_id(actor)

    def operation() -> RevisionRead:
        revision = _locked_revision(db, revision_id)
        _require_expected_version(revision, request.expected_version)
        if revision.status == "published":
            _require_open_revision(revision)
        if revision.status != "discarded":
            raise CatalogRevisionClosedError(
                {
                    "status": revision.status,
                    "latest_revision_version": revision.version,
                }
            )

        kind = _require_kind(revision.resource_kind)
        canonical_id = _canonical_reference_id(revision)
        canonical = None
        if canonical_id is not None:
            canonical = _canonical_by_id(db, kind, canonical_id)
            if canonical is None:
                _identity_conflict(
                    field="code",
                    reason="canonical_identity_missing",
                )
            _reject_custom_guitar(kind, canonical)
            if canonical.code != revision.code:
                _identity_conflict(
                    field="code",
                    reason="canonical_code_changed",
                )
            other_open = catalog_revision_repository.find_open_revision_for_canonical(
                db,
                kind,
                canonical_id,
            )
            if other_open is not None and other_open.id != revision.id:
                _identity_conflict(
                    field="revision_id",
                    reason="canonical_identity_has_open_revision",
                )

        payload = _revision_payload(revision)
        _ensure_code_available(
            db,
            kind=kind,
            code=revision.code,
            allowed_canonical_id=canonical_id,
            excluded_revision_id=revision.id,
        )
        gallery_handled = False
        if kind == "guitar":
            from app.modules.catalog_admin import gallery_service

            live_gallery: dict[str, object]
            if canonical is None:
                live_gallery = {"photos": [], "cover_id": None}
            else:
                live_read = gallery_service.read_live_gallery(
                    db,
                    canonical,
                    for_update=True,
                )
                assert live_read is not None
                live_gallery = gallery_service.gallery_snapshot(live_read)
            state = gallery_service.read_draft_gallery(
                db,
                revision,
                for_update=True,
            )
            assert state is not None
            resolved_gallery = gallery_service.resolve_gallery_write(
                db,
                revision,
                gallery_service.proposal_from_snapshot(state.gallery_snapshot),
                state.baseline_snapshot or {"photos": [], "cover_id": None},
                live_gallery,
                persisted_draft=state.gallery_snapshot if state.sidecar_exists else None,
            )
            cover = gallery_service.cover_projection(resolved_gallery)
            payload["image_link"] = cover["image_link"]
            revision.primary_asset_id = cover["primary_asset_id"]
            if not state.sidecar_exists:
                guitar_gallery_repository.write_revision_gallery(
                    db,
                    revision.id,
                    resolved_gallery,
                    state.baseline_snapshot,
                )
            gallery_handled = True

        if not gallery_handled:
            validate_preserved_image_link(payload, revision.baseline_data)
            if revision.primary_asset_id is not None:
                _validate_attached_asset(
                    db,
                    revision,
                    data=payload,
                    baseline_data=revision.baseline_data,
                )
        revision.payload = payload
        revision.status = "open"
        _touch_revision(
            db,
            revision,
            actor_id=actor_id,
            event_kind="restored",
        )
        return _revision_read(db, revision, include_gallery=include_gallery)

    return run_revision_transaction(db, operation)


def _field_differences(
    old: dict[str, object] | None,
    current: dict[str, object],
) -> list[str]:
    old_values = {} if old is None else old
    return sorted(
        key for key in set(old_values) | set(current) if old_values.get(key) != current.get(key)
    )


def _ensure_rebase_historical_asset_is_current(
    db: Session,
    revision: CatalogRevision,
    canonical: CanonicalRecord,
    *,
    kind: ResourceKind,
    resolved_data: dict[str, object],
    fresh_snapshot: dict[str, object],
) -> None:
    asset = _revision_asset(db, revision)
    if asset is None or asset.revision_id == revision.id:
        return
    baseline_image = fresh_snapshot.get("image_link")
    binding = catalog_media_repository.get_binding(db, kind, canonical.id)
    if (
        baseline_image is None
        or resolved_data.get("image_link") != baseline_image
        or binding is None
        or binding.asset_id != asset.id
        or binding.public_url != baseline_image
    ):
        _asset_invalid("historical_asset_requires_explicit_resolution")


def rebase_revision(
    db: Session,
    actor: User,
    revision_id: UUID,
    request: RebaseRevision,
    *,
    include_gallery: bool = False,
) -> RevisionRead:
    actor_id = _actor_id(actor)

    def operation() -> RevisionRead:
        revision = _locked_revision(db, revision_id)
        _require_expected_version(revision, request.expected_version)
        _require_open_revision(revision)
        kind = _require_kind(revision.resource_kind)
        request_fields = set(request.__fields_set__)
        gallery_requested = "gallery" in request_fields
        if gallery_requested and kind != "guitar":
            raise CatalogImageInvalidError(
                {"field": "gallery", "reason": "guitars_only"}
            )
        gallery_service = None
        if kind == "guitar":
            from app.modules.catalog_admin import gallery_service as guitar_gallery_service

            gallery_service = guitar_gallery_service
        canonical_id = _canonical_reference_id(revision)
        if canonical_id is None:
            _identity_conflict(
                field="revision_id",
                reason="canonical_reference_required_for_rebase",
            )

        canonical = _canonical_by_id(db, kind, canonical_id)
        if canonical is None:
            _identity_conflict(
                field="code",
                reason="canonical_identity_missing",
            )
        _reject_custom_guitar(kind, canonical)
        if canonical.code != revision.code:
            _identity_conflict(
                field="code",
                reason="canonical_code_changed",
            )
        fresh_snapshot = snapshot_catalog_record(
            db,
            resource_kind=kind,
            canonical=canonical,
        )
        gallery_state = None
        live_gallery = None
        baseline_gallery = None
        live_gallery_read = None
        gallery_enabled = gallery_service is not None
        if gallery_enabled:
            assert gallery_service is not None
            live_gallery_read = gallery_service.read_live_gallery(
                db,
                canonical,
                for_update=True,
            )
            assert live_gallery_read is not None
            live_gallery = gallery_service.gallery_snapshot(live_gallery_read)
            gallery_state = gallery_service.read_draft_gallery(
                db,
                revision,
                for_update=True,
            )
            assert gallery_state is not None
            baseline_gallery = gallery_state.baseline_snapshot or {
                "photos": [],
                "cover_id": None,
            }

        live_token_snapshot = (
            fresh_snapshot
            if not gallery_enabled
            else gallery_service.live_comparison_snapshot(fresh_snapshot, live_gallery)
        )
        current_token = reviewed_live_token(live_token_snapshot)
        if request.reviewed_live_token != current_token:
            changed_fields = (
                _field_differences(revision.baseline_data, fresh_snapshot)
                if not gallery_enabled
                else gallery_service.changed_fields(
                    revision.baseline_data,
                    baseline_gallery,
                    fresh_snapshot,
                    live_gallery,
                )
            )
            raise CatalogLiveConflictError(
                {
                    "latest_revision_version": revision.version,
                    "reviewed_live_token": request.reviewed_live_token,
                    "current_live_token": current_token,
                    "current_live_data": fresh_snapshot,
                    "changed_fields": changed_fields,
                    "proposed_data": _revision_payload(revision),
                    **(
                        {}
                        if not gallery_enabled
                        else {
                            "current_live_gallery": live_gallery_read.dict(),
                            "proposed_gallery": gallery_state.gallery.dict(),
                        }
                    ),
                }
            )

        resolved_data = validate_draft_payload(kind, request.resolved_data)
        if "code" in resolved_data and resolved_data["code"] != canonical.code:
            _identity_conflict(reason="code_immutable_after_canonical_binding")
        resolved_data["code"] = canonical.code

        resolved_gallery = None
        if gallery_enabled:
            assert gallery_service is not None
            assert gallery_state is not None
            assert live_gallery is not None
            live_gallery_changed = (
                gallery_service.stable_gallery(baseline_gallery)
                != gallery_service.stable_gallery(live_gallery)
            )
            if live_gallery_changed and "gallery" not in request_fields:
                raise CatalogLiveConflictError(
                    {
                        "latest_revision_version": revision.version,
                        "reviewed_live_token": request.reviewed_live_token,
                        "current_live_token": current_token,
                        "current_live_data": fresh_snapshot,
                        "current_live_gallery": live_gallery_read.dict(),
                        "changed_fields": ["gallery"],
                        "proposed_data": _revision_payload(revision),
                        "proposed_gallery": gallery_state.gallery.dict(),
                    }
                )

            legacy_cover_fields: dict[str, object] = {}
            if "image_link" in resolved_data:
                legacy_cover_fields["image_link"] = resolved_data["image_link"]
            if "primary_asset_id" in request_fields:
                legacy_cover_fields["primary_asset_id"] = request.primary_asset_id

            if "gallery" in request_fields:
                assert request.gallery is not None
                gallery_proposal = request.gallery
                legacy_cover_changed = False
                candidate_gallery = gallery_state.gallery_snapshot
            else:
                candidate_gallery, legacy_cover_changed = gallery_service.resolve_legacy_cover_change(
                    gallery_state.gallery_snapshot,
                    code=revision.code or canonical.code,
                    **legacy_cover_fields,
                )
                legacy_url_replacement = (
                    legacy_cover_changed
                    and candidate_gallery["photos"]
                    and all(photo["asset_id"] is None for photo in candidate_gallery["photos"])
                )
                if legacy_url_replacement:
                    resolved_gallery = candidate_gallery
                    gallery_proposal = None
                else:
                    gallery_proposal = gallery_service.proposal_from_snapshot(candidate_gallery)

            if gallery_proposal is not None:
                resolved_gallery = gallery_service.resolve_gallery_write(
                    db,
                    revision,
                    gallery_proposal,
                    live_gallery,
                    live_gallery,
                    persisted_draft=(
                        gallery_state.gallery_snapshot if gallery_state.sidecar_exists else None
                    ),
                )
            cover = gallery_service.cover_projection(resolved_gallery)
            if "image_link" in resolved_data and resolved_data["image_link"] != cover["image_link"]:
                raise CatalogImageInvalidError(
                    {"field": "image_link", "reason": "image_link_must_match_gallery_cover"}
                )
            if "primary_asset_id" in request_fields:
                if cover["primary_asset_id"] != request.primary_asset_id:
                    raise CatalogImageInvalidError(
                        {"field": "gallery", "reason": "primary_asset_must_be_gallery_cover"}
                    )
            resolved_data["image_link"] = cover["image_link"]
            revision.primary_asset_id = cover["primary_asset_id"]
        else:
            if "image_link" not in resolved_data:
                previous_data = _revision_payload(revision)
                previous_image = previous_data.get("image_link")
                live_image = fresh_snapshot.get("image_link")
                if previous_image != live_image:
                    _asset_invalid("explicit_rebase_image_resolution_required")
                resolved_data["image_link"] = live_image
            validate_preserved_image_link(resolved_data, fresh_snapshot)

            if "primary_asset_id" in request_fields and request.primary_asset_id is None:
                resolved_data["image_link"] = None
                revision.primary_asset_id = None
            elif "primary_asset_id" in request_fields:
                assert request.primary_asset_id is not None
                asset = _validate_attached_asset(
                    db,
                    revision,
                    data=resolved_data,
                    baseline_data=fresh_snapshot,
                    requested_asset_id=request.primary_asset_id,
                    lock_asset=True,
                )
                revision.primary_asset_id = asset.id
            elif resolved_data.get("image_link") is None:
                revision.primary_asset_id = None
            elif revision.primary_asset_id is not None:
                _validate_attached_asset(
                    db,
                    revision,
                    data=resolved_data,
                    baseline_data=fresh_snapshot,
                )
                _ensure_rebase_historical_asset_is_current(
                    db,
                    revision,
                    canonical,
                    kind=kind,
                    resolved_data=resolved_data,
                    fresh_snapshot=fresh_snapshot,
                )

        _ensure_code_available(
            db,
            kind=kind,
            code=canonical.code,
            allowed_canonical_id=canonical_id,
            excluded_revision_id=revision.id,
        )
        other_open = catalog_revision_repository.find_open_revision_for_canonical(
            db,
            kind,
            canonical_id,
        )
        if other_open is not None and other_open.id != revision.id:
            _identity_conflict(
                field="revision_id",
                reason="canonical_identity_has_open_revision",
            )

        revision.code = canonical.code
        revision.payload = validate_draft_payload(kind, resolved_data)
        revision.baseline_data = fresh_snapshot
        revision.baseline_stock = fresh_snapshot.get("stock")
        if gallery_enabled:
            assert gallery_service is not None
            assert resolved_gallery is not None
            guitar_gallery_repository.write_revision_gallery(
                db,
                revision.id,
                resolved_gallery,
                live_gallery,
            )
        _touch_revision(
            db,
            revision,
            actor_id=actor_id,
            event_kind="rebased",
        )
        return _revision_read(db, revision, include_gallery=include_gallery)

    return run_revision_transaction(db, operation)
