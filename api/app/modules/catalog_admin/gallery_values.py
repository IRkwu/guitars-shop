import re
from collections.abc import Sequence
from hashlib import sha256
from typing import Protocol
from uuid import UUID

MAX_GALLERY_PHOTOS = 8
LEGACY_PHOTO_ID_PATTERN = re.compile(r"^legacy:[0-9a-f]{64}$")


class GalleryEntry(Protocol):
    id: str
    asset_id: UUID | None


def asset_photo_id(asset_id: UUID) -> str:

    return f"asset:{asset_id}"


def legacy_photo_id(code: str, image_link: str) -> str:

    value = sha256(f"{code}\0{image_link}".encode("utf-8")).hexdigest()
    return f"legacy:{value}"


def is_asset_photo_id(value: object) -> bool:

    if type(value) is not str or not value.startswith("asset:"):
        return False
    try:
        asset_id = UUID(value.removeprefix("asset:"))
    except ValueError:
        return False
    return value == asset_photo_id(asset_id)


def is_legacy_photo_id(value: object) -> bool:

    return type(value) is str and LEGACY_PHOTO_ID_PATTERN.fullmatch(value) is not None


def require_gallery_shape(
    photos: Sequence[GalleryEntry],
    cover_id: str | None,
) -> Sequence[GalleryEntry]:

    if len(photos) > MAX_GALLERY_PHOTOS:
        raise ValueError("gallery must contain at most 8 photos")
    ids = [entry.id for entry in photos]
    assets = [entry.asset_id for entry in photos if entry.asset_id is not None]
    if len(set(ids)) != len(ids) or len(set(assets)) != len(assets):
        raise ValueError("gallery photos must be unique")
    if (photos and cover_id not in ids) or (not photos and cover_id is not None):
        raise ValueError("gallery cover must match its photos")
    for entry in photos:
        if entry.asset_id is not None and entry.id != asset_photo_id(entry.asset_id):
            raise ValueError("gallery photo id must match its asset")
        if entry.asset_id is None and not entry.id.startswith("legacy:"):
            raise ValueError("legacy photo id is invalid")
    return photos
