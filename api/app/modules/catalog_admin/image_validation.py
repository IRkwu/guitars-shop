from __future__ import annotations

import warnings
from dataclasses import dataclass, field
from io import BytesIO

from app.modules.catalog_admin.errors import (
    CatalogImageInvalidError,
    CatalogImageTooLargeError,
    CatalogMediaUnavailableError,
)
from app.modules.catalog_admin.media_settings import (
    ALLOWED_MIME_TYPES,
    MAX_IMAGE_BYTES,
    MAX_IMAGE_PIXELS,
)

_FORMAT_MIME_TYPES = {
    "JPEG": "image/jpeg",
    "PNG": "image/png",
    "WEBP": "image/webp",
}
_PILLOW_FORMATS = ("JPEG", "PNG", "WEBP")


@dataclass(frozen=True, slots=True)
class SanitizedImage:
    data: bytes = field(repr=False)
    mime_type: str
    width: int
    height: int


def sanitize_image(data: bytes, declared_mime: str) -> SanitizedImage:

    if type(data) is not bytes:
        raise CatalogImageInvalidError({"reason": "invalid_image"})
    if not data:
        raise CatalogImageInvalidError({"reason": "invalid_image"})
    if len(data) > MAX_IMAGE_BYTES:
        raise CatalogImageTooLargeError({"reason": "image_too_large"})
    if type(declared_mime) is not str or declared_mime not in ALLOWED_MIME_TYPES:
        raise CatalogImageInvalidError({"reason": "unsupported_mime_type"})

    try:
        from PIL import Image, ImageFile, ImageOps, features
    except ImportError:
        raise CatalogMediaUnavailableError({"reason": "dependencies_missing"}) from None

    try:
        if features.check("webp") is not True:
            raise CatalogMediaUnavailableError({"reason": "dependencies_missing"})
    except CatalogMediaUnavailableError:
        raise
    except Exception:
        raise CatalogMediaUnavailableError({"reason": "dependencies_missing"}) from None

    if getattr(ImageFile, "LOAD_TRUNCATED_IMAGES", None) is not False:
        raise CatalogMediaUnavailableError({"reason": "image_validation_unavailable"})

    try:
        with warnings.catch_warnings():
            warnings.simplefilter("error", Image.DecompressionBombWarning)
            _verify_image(data, declared_mime, Image)
            encoded, width, height = _encode_image(data, declared_mime, Image, ImageOps)
    except CatalogMediaUnavailableError:
        raise
    except CatalogImageTooLargeError:
        raise
    except CatalogImageInvalidError:
        raise
    except (Image.DecompressionBombWarning, Image.DecompressionBombError):
        raise CatalogImageTooLargeError({"reason": "image_too_large"}) from None
    except Exception:
        raise CatalogImageInvalidError({"reason": "invalid_image"}) from None

    if len(encoded) > MAX_IMAGE_BYTES:
        raise CatalogImageTooLargeError({"reason": "image_too_large"})

    return SanitizedImage(
        data=encoded,
        mime_type="image/webp",
        width=width,
        height=height,
    )


def _verify_image(data: bytes, declared_mime: str, image_module: object) -> None:
    with BytesIO(data) as source:
        with image_module.open(source, formats=_PILLOW_FORMATS) as image:
            _validate_image_header(image, declared_mime)
            image.verify()


def _encode_image(
    data: bytes,
    declared_mime: str,
    image_module: object,
    image_ops_module: object,
) -> tuple[bytes, int, int]:
    with BytesIO(data) as source:
        with image_module.open(source, formats=_PILLOW_FORMATS) as image:
            _validate_image_header(image, declared_mime)
            image.load()
            oriented = image_ops_module.exif_transpose(image)

    try:
        has_alpha = "A" in oriented.getbands() or oriented.info.get("transparency") is not None
        mode = "RGBA" if has_alpha else "RGB"
        normalized = oriented.convert(mode)
        try:
            width, height = normalized.size
            normalized.info.clear()
            with BytesIO() as output:
                try:
                    normalized.save(output, format="WEBP", quality=90)
                except Exception:
                    raise CatalogMediaUnavailableError(
                        {"reason": "image_encoder_unavailable"}
                    ) from None
                encoded = output.getvalue()
        finally:
            normalized.close()
    finally:
        oriented.close()
    return encoded, width, height


def _validate_image_header(image: object, declared_mime: str) -> None:
    image_format = getattr(image, "format", None)
    if _FORMAT_MIME_TYPES.get(image_format) != declared_mime:
        raise CatalogImageInvalidError({"reason": "format_mime_mismatch"})

    width, height = image.size
    if type(width) is not int or type(height) is not int or width < 1 or height < 1:
        raise CatalogImageInvalidError({"reason": "invalid_dimensions"})
    if width * height > MAX_IMAGE_PIXELS:
        raise CatalogImageTooLargeError({"reason": "image_too_large"})
    if getattr(image, "n_frames", 1) != 1:
        raise CatalogImageInvalidError({"reason": "animated_image_not_supported"})
