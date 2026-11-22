from __future__ import annotations

from collections.abc import Mapping
from typing import Any

GALLERY_RESPONSE_KEYS = {"gallery_available", "gallery", "baseline_gallery", "live_gallery"}


def project_gallery_fields(value: Mapping[str, Any], include_gallery: bool) -> dict[str, Any]:
    result = dict(value)
    if not include_gallery:
        for key in GALLERY_RESPONSE_KEYS:
            result.pop(key, None)
        open_revision = result.get("open_revision")
        if isinstance(open_revision, Mapping):
            result["open_revision"] = project_gallery_fields(open_revision, False)
    return result
