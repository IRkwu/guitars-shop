from __future__ import annotations

from collections.abc import Mapping
from dataclasses import dataclass
from typing import Any
from uuid import UUID

from pydantic import ValidationError
from sqlalchemy.orm import Session

from app.models.catalog_revision import CatalogRevision
from app.models.guitar import Guitar
from app.modules.catalog_admin import media_service, publication_service
from app.modules.catalog_admin.errors import (
    CatalogGalleryUpgradeRequiredError,
    CatalogIdentityConflictError,
    CatalogImageInvalidError,
)
from app.modules.catalog_admin.gallery_schemas import GalleryWrite
from app.modules.catalog_admin.gallery_values import asset_photo_id, legacy_photo_id
from app.modules.catalog_admin.schemas import AdminGalleryRead, PublicGalleryRead
from app.repositories import catalog_media_repository, guitar_gallery_repository

_EMPTY_GALLERY: dict[str, Any] = {"photos": [], "cover_id": None}
_LEGACY_UNSET = object()


@dataclass(frozen=True)
class GalleryRevisionState:

    gallery: AdminGalleryRead
    baseline_gallery: AdminGalleryRead | None
    gallery_snapshot: dict[str, Any]
    baseline_snapshot: dict[str, Any] | None
    sidecar_exists: bool


def _gallery_invalid(reason: str) -> None:
    raise CatalogImageInvalidError({"field": "gallery", "reason": reason})


def _legacy_url_is_valid(value: object) -> bool:
    return type(value) is str and bool(value)


def _json_gallery(value: object) -> dict[str, Any]:
    if not isinstance(value, Mapping) or type(value.get("photos")) is not list:
        raise CatalogIdentityConflictError(
            {"resource": "catalog_guitar_gallery_revision", "field": "gallery", "reason": "invalid_persisted_gallery"}
        )
    photos: list[dict[str, Any]] = []
    for raw in value["photos"]:
        if not isinstance(raw, Mapping):
            raise CatalogIdentityConflictError(
                {"resource": "catalog_guitar_gallery_revision", "field": "gallery", "reason": "invalid_persisted_gallery"}
            )
        photo_id = raw.get("id")
        raw_asset_id = raw.get("asset_id")
        legacy_url = raw.get("legacy_url")
        alt_text = raw.get("alt_text", "")
        if type(photo_id) is not str or type(alt_text) is not str:
            _gallery_invalid("invalid_persisted_gallery")
        asset_id: str | None
        if raw_asset_id is None:
            asset_id = None
            if not _legacy_url_is_valid(legacy_url):
                _gallery_invalid("invalid_persisted_gallery")
        else:
            try:
                parsed_asset_id = UUID(str(raw_asset_id))
            except (TypeError, ValueError):
                _gallery_invalid("invalid_persisted_gallery")
            asset_id = str(parsed_asset_id)
            if photo_id != asset_photo_id(parsed_asset_id) or legacy_url is not None:
                _gallery_invalid("invalid_persisted_gallery")
        photos.append(
            {
                "id": photo_id,
                "asset_id": asset_id,
                "legacy_url": legacy_url,
                "alt_text": alt_text,
            }
        )
    result = {"photos": photos, "cover_id": value.get("cover_id")}
    try:
        GalleryWrite.parse_obj(
            {
                "photos": [
                    {
                        "id": photo["id"],
                        "asset_id": photo["asset_id"],
                        "alt_text": photo["alt_text"],
                    }
                    for photo in photos
                ],
                "cover_id": result["cover_id"],
            }
        )
    except ValidationError:
        _gallery_invalid("invalid_persisted_gallery")
    return result


def gallery_snapshot(gallery: object) -> dict[str, Any]:

    if isinstance(gallery, AdminGalleryRead):
        photos = []
        for photo in gallery.photos:
            photos.append(
                {
                    "id": photo.id,
                    "asset_id": None if photo.asset is None else str(photo.asset.id),
                    "legacy_url": photo.image_link,
                    "alt_text": photo.alt_text,
                }
            )
        return _json_gallery({"photos": photos, "cover_id": gallery.cover_id})
    return _json_gallery(gallery)


def stable_gallery(gallery: object) -> dict[str, Any]:

    snapshot = gallery_snapshot(gallery)
    return {
        "photos": [
            {"id": photo["id"], "asset_id": photo["asset_id"], "alt_text": photo["alt_text"]}
            for photo in snapshot["photos"]
        ],
        "cover_id": snapshot["cover_id"],
    }


def _admin_gallery_for_db(db: Session, snapshot: object) -> AdminGalleryRead:
    normalized = _json_gallery(snapshot)
    photos: list[dict[str, Any]] = []
    for photo in normalized["photos"]:
        asset_read = None
        image_link = photo["legacy_url"]
        if photo["asset_id"] is not None:
            asset = catalog_media_repository.get_asset(db, UUID(photo["asset_id"]))
            if asset is None or asset.ready is not True:
                _gallery_invalid("asset_not_ready")
            asset_read = media_service._asset_read(asset)
            image_link = None
        photos.append(
            {
                "id": photo["id"],
                "asset": asset_read,
                "image_link": image_link,
                "alt_text": photo["alt_text"],
            }
        )
    return AdminGalleryRead.parse_obj({"photos": photos, "cover_id": normalized["cover_id"]})


def _live_snapshot(db: Session, guitar: Guitar, *, for_update: bool) -> dict[str, Any]:
    rows = guitar_gallery_repository.read_photos(db, guitar.id, for_update=for_update)
    photos: list[dict[str, Any]] = []
    cover_id: str | None = None
    for row in rows:
        photo_id = row.photo_id
        asset_id = row.asset_id
        legacy_url = row.legacy_url
        if asset_id is not None:
            parsed_asset_id = UUID(str(asset_id))
            if photo_id != asset_photo_id(parsed_asset_id):
                _gallery_invalid("invalid_persisted_gallery")
            asset = catalog_media_repository.get_asset(db, parsed_asset_id)
            if asset is None or asset.ready is not True:
                _gallery_invalid("asset_not_ready")
            photos.append(
                {
                    "id": photo_id,
                    "asset_id": str(parsed_asset_id),
                    "legacy_url": None,
                    "alt_text": row.alt_text or "",
                }
            )
        else:
            if not _legacy_url_is_valid(legacy_url):
                _gallery_invalid("invalid_persisted_gallery")
            photos.append(
                {
                    "id": photo_id,
                    "asset_id": None,
                    "legacy_url": legacy_url,
                    "alt_text": row.alt_text or "",
                }
            )
        if row.is_cover is True:
            cover_id = photo_id

    if not photos and guitar.image_link is not None:
        if not _legacy_url_is_valid(guitar.image_link):
            _gallery_invalid("invalid_persisted_gallery")
        binding = catalog_media_repository.get_binding(db, "guitar", guitar.id)
        if binding is not None and binding.public_url == guitar.image_link:
            asset = catalog_media_repository.get_asset(db, binding.asset_id)
            if asset is not None and asset.ready is True:
                photo_id = asset_photo_id(asset.id)
                photos.append(
                    {
                        "id": photo_id,
                        "asset_id": str(asset.id),
                        "legacy_url": None,
                        "alt_text": "",
                    }
                )
                cover_id = photo_id
        if not photos:
            photo_id = legacy_photo_id(guitar.code, guitar.image_link)
            photos.append(
                {
                    "id": photo_id,
                    "asset_id": None,
                    "legacy_url": guitar.image_link,
                    "alt_text": "",
                }
            )
            cover_id = photo_id

    if photos and cover_id is None:
        raise CatalogIdentityConflictError(
            {"resource": "guitar_gallery_photo", "field": "is_cover", "reason": "missing_cover"}
        )
    return _json_gallery({"photos": photos, "cover_id": cover_id})


def read_live_gallery(
    db: Session,
    guitar: Guitar,
    *,
    for_update: bool = False,
) -> AdminGalleryRead | None:

    return _admin_gallery_for_db(db, _live_snapshot(db, guitar, for_update=for_update))


def public_gallery_read(db: Session, guitar: Guitar) -> PublicGalleryRead:

    gallery = read_live_gallery(db, guitar)
    if gallery is None:
        raise CatalogIdentityConflictError(
            {"resource": "guitar_gallery_photo", "field": "gallery", "reason": "unavailable"}
        )
    photos = gallery.photos
    cover_id = gallery.cover_id

    public_photos: list[dict[str, str]] = []
    for index, photo in enumerate(photos):
        asset = photo["asset"] if isinstance(photo, dict) else photo.asset
        image_link = photo["image_link"] if isinstance(photo, dict) else photo.image_link
        photo_id = photo["id"] if isinstance(photo, dict) else photo.id
        alt_text = photo["alt_text"] if isinstance(photo, dict) else photo.alt_text
        if asset is not None:
            url = publication_service._public_media_url(asset.id)
        else:
            url = image_link
        if type(url) is not str or not url:
            raise CatalogIdentityConflictError(
                {"resource": "guitar_gallery_photo", "field": "url", "reason": "invalid_persisted_gallery"}
            )
        public_photos.append(
            {
                "id": photo_id,
                "url": url,
                "alt_text": alt_text or f"{guitar.model}, foto {index + 1}",
            }
        )

    try:
        return PublicGalleryRead.parse_obj({"photos": public_photos, "cover_id": cover_id})
    except ValidationError as error:
        raise CatalogIdentityConflictError(
            {"resource": "guitar_gallery_photo", "field": "gallery", "reason": "invalid_persisted_gallery"}
        ) from error


def _baseline_from_legacy_revision(db: Session, revision: CatalogRevision) -> dict[str, Any] | None:
    baseline_data = revision.baseline_data
    if not isinstance(baseline_data, Mapping):
        return None
    image_link = baseline_data.get("image_link")
    if image_link is None:
        return _json_gallery(_EMPTY_GALLERY)
    if type(image_link) is not str:
        _gallery_invalid("invalid_baseline_image")

    asset_id = revision.primary_asset_id
    canonical_id = revision.guitar_id
    if asset_id is not None and canonical_id is not None:
        asset = catalog_media_repository.get_asset(db, asset_id)
        binding = catalog_media_repository.get_binding(db, "guitar", canonical_id)
        if (
            asset is not None
            and asset.ready is True
            and asset.revision_id != revision.id
            and binding is not None
            and binding.asset_id == asset.id
            and binding.public_url == image_link
        ):
            photo_id = asset_photo_id(asset.id)
            return _json_gallery(
                {
                    "photos": [
                        {
                            "id": photo_id,
                            "asset_id": str(asset.id),
                            "legacy_url": None,
                            "alt_text": "",
                        }
                    ],
                    "cover_id": photo_id,
                }
            )

    photo_id = legacy_photo_id(revision.code or "", image_link)
    return _json_gallery(
        {
            "photos": [
                {"id": photo_id, "asset_id": None, "legacy_url": image_link, "alt_text": ""}
            ],
            "cover_id": photo_id,
        }
    )


def apply_legacy_image_change(
    db: Session,
    revision: CatalogRevision,
    baseline_gallery: dict[str, Any] | None,
) -> dict[str, Any]:

    baseline = None if baseline_gallery is None else _json_gallery(baseline_gallery)
    payload = revision.payload if isinstance(revision.payload, Mapping) else {}
    baseline_data = revision.baseline_data if isinstance(revision.baseline_data, Mapping) else {}
    image_link = payload.get("image_link")
    baseline_link = baseline_data.get("image_link")

    if revision.primary_asset_id is not None:
        asset = catalog_media_repository.get_asset(db, revision.primary_asset_id)
        if asset is None or asset.ready is not True:
            _gallery_invalid("asset_not_ready")
        if asset.revision_id == revision.id:
            photo_id = asset_photo_id(asset.id)
            return _json_gallery(
                {
                    "photos": [
                        {
                            "id": photo_id,
                            "asset_id": str(asset.id),
                            "legacy_url": None,
                            "alt_text": "",
                        }
                    ],
                    "cover_id": photo_id,
                }
            )
        if baseline is not None and image_link == baseline_link:
            return baseline

    if image_link is None:
        return _json_gallery(_EMPTY_GALLERY)
    if baseline is not None and image_link == baseline_link:
        return baseline
    return _json_gallery(_EMPTY_GALLERY if baseline is None else baseline)


def _revision_gallery_state(
    db: Session,
    revision: CatalogRevision,
    *,
    for_update: bool,
) -> tuple[dict[str, Any], dict[str, Any] | None, bool]:
    row = guitar_gallery_repository.read_revision_gallery(
        db,
        revision.id,
        for_update=for_update,
    )
    if row is not None:
        current = _json_gallery(row.gallery)
        baseline = None if row.baseline_gallery is None else _json_gallery(row.baseline_gallery)
        if baseline is None and revision.guitar_id is not None:
            baseline = _baseline_from_legacy_revision(db, revision)
        return current, baseline, True

    baseline = _baseline_from_legacy_revision(db, revision)
    return apply_legacy_image_change(db, revision, baseline), baseline, False


def read_draft_gallery(
    db: Session,
    revision: CatalogRevision,
    *,
    for_update: bool = False,
) -> GalleryRevisionState | None:

    if revision.resource_kind != "guitar":
        return None
    gallery, baseline, sidecar_exists = _revision_gallery_state(
        db,
        revision,
        for_update=for_update,
    )
    return GalleryRevisionState(
        gallery=_admin_gallery_for_db(db, gallery),
        baseline_gallery=None if baseline is None else _admin_gallery_for_db(db, baseline),
        gallery_snapshot=gallery,
        baseline_snapshot=baseline,
        sidecar_exists=sidecar_exists,
    )


def ensure_revision_sidecar(
    db: Session,
    revision: CatalogRevision,
    *,
    initial_gallery: object | None = None,
) -> None:

    if revision.resource_kind != "guitar":
        return
    row = guitar_gallery_repository.read_revision_gallery(db, revision.id, for_update=True)
    if row is not None:
        return
    if initial_gallery is not None:
        gallery = gallery_snapshot(initial_gallery)
        baseline = gallery_snapshot(initial_gallery)
    else:
        baseline = _baseline_from_legacy_revision(db, revision)
        gallery = apply_legacy_image_change(db, revision, baseline)
    guitar_gallery_repository.write_revision_gallery(db, revision.id, gallery, baseline)


def _photo_index(gallery: object) -> dict[str, dict[str, Any]]:
    return {photo["id"]: photo for photo in gallery_snapshot(gallery)["photos"]}


def proposal_from_snapshot(gallery: object) -> GalleryWrite:
    snapshot = gallery_snapshot(gallery)
    try:
        return GalleryWrite.parse_obj(
            {
                "photos": [
                    {
                        "id": photo["id"],
                        "asset_id": photo["asset_id"],
                        "alt_text": photo["alt_text"],
                    }
                    for photo in snapshot["photos"]
                ],
                "cover_id": snapshot["cover_id"],
            }
        )
    except ValidationError:
        _gallery_invalid("invalid_gallery_proposal")


def _resolve_persisted_legacy_photo(
    revision: CatalogRevision,
    photo_id: str,
    alt_text: str,
    persisted_draft: object | None,
) -> dict[str, Any]:
    if persisted_draft is None:
        _gallery_invalid("legacy_photo_not_current_for_guitar")
    photo = _photo_index(persisted_draft).get(photo_id)
    if photo is None or photo.get("asset_id") is not None:
        _gallery_invalid("legacy_photo_not_current_for_guitar")
    legacy_url = photo.get("legacy_url")
    if type(legacy_url) is not str or not legacy_url:
        _gallery_invalid("legacy_photo_not_current_for_guitar")
    if type(revision.code) is not str or not revision.code:
        _gallery_invalid("legacy_photo_not_current_for_guitar")
    if photo_id != legacy_photo_id(revision.code, legacy_url):
        _gallery_invalid("legacy_photo_not_current_for_guitar")
    return {
        "id": photo_id,
        "asset_id": None,
        "legacy_url": legacy_url,
        "alt_text": alt_text,
    }


def resolve_gallery_write(
    db: Session,
    revision: CatalogRevision,
    proposal: GalleryWrite,
    baseline: object,
    live: object,
    *,
    persisted_draft: object | None = None,
) -> dict[str, Any]:

    baseline_photos = _photo_index(baseline)
    live_photos = _photo_index(live)
    photos: list[dict[str, Any]] = []
    for proposed in proposal.photos:
        if proposed.asset_id is not None:
            asset = catalog_media_repository.get_asset(db, proposed.asset_id, for_update=True)
            if asset is None or asset.ready is not True:
                _gallery_invalid("asset_not_ready")
            if asset.revision_id != revision.id:
                baseline_photo = baseline_photos.get(proposed.id)
                live_photo = live_photos.get(proposed.id)
                if (
                    baseline_photo is None
                    or live_photo is None
                    or baseline_photo.get("asset_id") != str(asset.id)
                    or live_photo.get("asset_id") != str(asset.id)
                ):
                    _gallery_invalid("historical_photo_not_current_for_guitar")
            photos.append(
                {
                    "id": proposed.id,
                    "asset_id": str(asset.id),
                    "legacy_url": None,
                    "alt_text": proposed.alt_text,
                }
            )
        else:
            baseline_photo = baseline_photos.get(proposed.id)
            if baseline_photo is None:
                photos.append(
                    _resolve_persisted_legacy_photo(
                        revision,
                        proposed.id,
                        proposed.alt_text,
                        persisted_draft,
                    )
                )
                continue

            live_photo = live_photos.get(proposed.id)
            if (
                live_photo is None
                or baseline_photo.get("asset_id") is not None
                or live_photo.get("asset_id") is not None
                or type(baseline_photo.get("legacy_url")) is not str
                or baseline_photo.get("legacy_url") != live_photo.get("legacy_url")
            ):
                _gallery_invalid("legacy_photo_not_current_for_guitar")
            photos.append(
                {
                    "id": proposed.id,
                    "asset_id": None,
                    "legacy_url": baseline_photo["legacy_url"],
                    "alt_text": proposed.alt_text,
                }
            )
    resolved = {"photos": photos, "cover_id": proposal.cover_id}
    return _json_gallery(resolved)


def cover_projection(gallery: object) -> dict[str, Any]:

    snapshot = gallery_snapshot(gallery)
    cover_id = snapshot["cover_id"]
    if cover_id is None:
        return {"primary_asset_id": None, "image_link": None}
    cover = next(photo for photo in snapshot["photos"] if photo["id"] == cover_id)
    if cover["asset_id"] is not None:
        asset_id = UUID(cover["asset_id"])
        return {
            "primary_asset_id": asset_id,
            "image_link": publication_service._public_media_url(asset_id),
        }
    return {"primary_asset_id": None, "image_link": cover["legacy_url"]}


def require_legacy_cover_change(photo_count: int, *, changed: bool) -> None:

    if changed and photo_count > 1:
        raise CatalogGalleryUpgradeRequiredError(
            {
                "resource": "guitar_gallery",
                "reason": "multiple_gallery_photos_require_gallery_write",
            }
        )


def resolve_legacy_cover_change(
    current_gallery: object,
    *,
    code: str,
    image_link: object = _LEGACY_UNSET,
    primary_asset_id: object = _LEGACY_UNSET,
) -> tuple[dict[str, Any], bool]:

    current = gallery_snapshot(current_gallery)
    current_cover = cover_projection(current)
    image_changed = image_link is not _LEGACY_UNSET and image_link != current_cover["image_link"]
    asset_changed = (
        primary_asset_id is not _LEGACY_UNSET
        and primary_asset_id != current_cover["primary_asset_id"]
    )
    changed = image_changed or asset_changed
    require_legacy_cover_change(len(current["photos"]), changed=changed)
    if not changed:
        return current, False

    existing_alt = ""
    for photo in current["photos"]:
        if photo["id"] == current["cover_id"]:
            existing_alt = photo["alt_text"]
            break

    if primary_asset_id is not _LEGACY_UNSET and primary_asset_id is not None:
        asset_id = UUID(str(primary_asset_id))
        photo_id = asset_photo_id(asset_id)
        return (
            {
                "photos": [
                    {
                        "id": photo_id,
                        "asset_id": str(asset_id),
                        "legacy_url": None,
                        "alt_text": existing_alt,
                    }
                ],
                "cover_id": photo_id,
            },
            True,
        )

    if image_link is not _LEGACY_UNSET and image_link is not None:
        if type(image_link) is not str or not image_link:
            _gallery_invalid("invalid_legacy_url")
        photo_id = legacy_photo_id(code, image_link)
        return (
            {
                "photos": [
                    {
                        "id": photo_id,
                        "asset_id": None,
                        "legacy_url": image_link,
                        "alt_text": existing_alt,
                    }
                ],
                "cover_id": photo_id,
            },
            True,
        )

    return _json_gallery(_EMPTY_GALLERY), True


def comparison_snapshot(data: Mapping[str, Any], gallery: object) -> dict[str, Any]:

    return {
        "data": {key: value for key, value in data.items() if key != "stock"},
        "gallery": stable_gallery(gallery),
    }


def changed_fields(
    old_data: Mapping[str, Any] | None,
    old_gallery: object,
    new_data: Mapping[str, Any],
    new_gallery: object,
) -> list[str]:
    old_values = {} if old_data is None else old_data
    old_comparison = comparison_snapshot(old_values, old_gallery)
    new_comparison = comparison_snapshot(new_data, new_gallery)
    changed = {
        key
        for key in set(old_comparison["data"]) | set(new_comparison["data"])
        if old_comparison["data"].get(key) != new_comparison["data"].get(key)
    }
    if old_comparison["gallery"] != new_comparison["gallery"]:
        changed.add("gallery")
    if old_values.get("stock") != new_data.get("stock"):
        changed.add("stock")
    return sorted(changed)


def live_comparison_snapshot(data: Mapping[str, Any], gallery: object) -> dict[str, Any]:
    snapshot = comparison_snapshot(data, gallery)
    snapshot["stock"] = data.get("stock")
    return snapshot
