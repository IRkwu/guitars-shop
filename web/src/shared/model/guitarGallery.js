export const GUITAR_GALLERY_MAX_PHOTOS = 8;
export const GUITAR_GALLERY_ALT_MAX = 200;

const ASSET_ID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
const LEGACY_ID_PATTERN = /^legacy:[0-9a-f]{64}$/;
const LOCAL_ID_PATTERN = /^local:[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

function isPlainObject(value) {
  if (value === null || typeof value !== "object" || Array.isArray(value)) return false;
  const prototype = Object.getPrototypeOf(value);
  return prototype === Object.prototype || prototype === null;
}

function assertJsonValue(value, seen = new Set()) {
  if (value === null || typeof value === "string" || typeof value === "boolean") return;
  if (typeof value === "number" && Number.isFinite(value)) return;
  if (typeof value !== "object") throw new TypeError("gallery must contain only JSON values");
  if (!Array.isArray(value) && !isPlainObject(value)) {
    throw new TypeError("gallery must contain only JSON values");
  }
  if (seen.has(value)) throw new TypeError("gallery must not contain circular values");
  seen.add(value);
  const entries = Array.isArray(value) ? value : Object.values(value);
  for (const entry of entries) assertJsonValue(entry, seen);
  seen.delete(value);
}

function hasOwn(value, key) {
  return Object.prototype.hasOwnProperty.call(value, key);
}

function requirePhotoField(photo, field) {
  if (!hasOwn(photo, field)) throw new TypeError(`gallery photo is missing ${field}`);
}

export function validateGallery(gallery) {
  assertJsonValue(gallery);
  if (!isPlainObject(gallery)) throw new TypeError("gallery must be an object");
  if (!Array.isArray(gallery.photos)) throw new TypeError("gallery photos must be an array");
  if (!hasOwn(gallery, "coverId")) throw new TypeError("gallery is missing coverId");
  if (gallery.coverId !== null && typeof gallery.coverId !== "string") {
    throw new TypeError("gallery coverId must be a string or null");
  }
  if (gallery.photos.length > GUITAR_GALLERY_MAX_PHOTOS) {
    throw new RangeError("gallery must contain at most 8 photos");
  }

  const ids = new Set();
  const assetIds = new Set();
  for (const photo of gallery.photos) {
    if (!isPlainObject(photo)) throw new TypeError("gallery photos must be objects");
    for (const field of ["id", "assetId", "asset", "imageLink", "altText"]) {
      requirePhotoField(photo, field);
    }
    if (typeof photo.id !== "string" || photo.id.length > 80) {
      throw new TypeError("gallery photo id must be a string of at most 80 characters");
    }
    if (typeof photo.altText !== "string" || [...photo.altText].length > GUITAR_GALLERY_ALT_MAX) {
      throw new TypeError("gallery photo altText must be a string of at most 200 characters");
    }
    if (photo.assetId !== null && (typeof photo.assetId !== "string" || !ASSET_ID_PATTERN.test(photo.assetId))) {
      throw new TypeError("gallery photo assetId must be a canonical UUID string or null");
    }
    if (photo.imageLink !== null && typeof photo.imageLink !== "string") {
      throw new TypeError("gallery photo imageLink must be a string or null");
    }
    if (photo.asset !== null && !isPlainObject(photo.asset)) {
      throw new TypeError("gallery photo asset must be an object or null");
    }

    if (photo.id.startsWith("local:")) {
      if (!LOCAL_ID_PATTERN.test(photo.id) || photo.assetId !== null) {
        throw new TypeError("local gallery photo IDs are invalid");
      }
    } else if (photo.assetId !== null) {
      if (photo.id !== `asset:${photo.assetId}` || photo.asset === null || photo.asset.id !== photo.assetId) {
        throw new TypeError("gallery photo id must match its managed asset");
      }
      if (photo.imageLink !== null) throw new TypeError("managed gallery photos cannot include imageLink");
      if (assetIds.has(photo.assetId)) throw new TypeError("gallery assets must be unique");
      assetIds.add(photo.assetId);
    } else if (!LEGACY_ID_PATTERN.test(photo.id) || photo.asset !== null || photo.imageLink === null) {
      throw new TypeError("legacy gallery photos require a stable ID and imageLink");
    }

    if (ids.has(photo.id)) throw new TypeError("gallery photo IDs must be unique");
    ids.add(photo.id);
  }

  if (gallery.photos.length === 0 ? gallery.coverId !== null : !ids.has(gallery.coverId)) {
    throw new TypeError("gallery cover must match its photos");
  }
  return gallery;
}

export function galleryWrite(gallery) {
  validateGallery(gallery);
  const photos = gallery.photos.map((photo) => {
    if (photo.id.startsWith("local:")) {
      throw new TypeError("local gallery photo IDs cannot be sent to the server");
    }
    return {
      id: photo.id,
      asset_id: photo.assetId,
      alt_text: photo.altText,
    };
  });
  return { photos, cover_id: gallery.coverId };
}

export function galleryEqual(left, right) {
  if (left === right) return true;
  if (left === null || right === null || left === undefined || right === undefined) return false;
  if (!Array.isArray(left.photos) || !Array.isArray(right.photos)) return false;
  if (left.coverId !== right.coverId || left.photos.length !== right.photos.length) return false;
  return left.photos.every((photo, index) => {
    const other = right.photos[index];
    return (
      photo.id === other.id &&
      photo.assetId === other.assetId &&
      photo.altText === other.altText
    );
  });
}

export function moveGalleryPhoto(gallery, id, delta) {
  if (!Number.isSafeInteger(delta)) return gallery;
  const from = gallery.photos.findIndex((photo) => photo.id === id);
  const to = from + delta;
  if (from < 0 || to < 0 || to >= gallery.photos.length) return gallery;
  const photos = [...gallery.photos];
  const [photo] = photos.splice(from, 1);
  photos.splice(to, 0, photo);
  return { ...gallery, photos };
}

export function removeGalleryPhoto(gallery, id) {
  const photos = gallery.photos.filter((photo) => photo.id !== id);
  return { photos, coverId: gallery.coverId === id ? photos[0]?.id ?? null : gallery.coverId };
}

export function selectGalleryCover(gallery, id) {
  if (id === null && gallery.photos.length === 0) return gallery;
  if (!gallery.photos.some((photo) => photo.id === id)) {
    throw new RangeError("gallery cover must reference one of its photos");
  }
  return gallery.coverId === id ? gallery : { ...gallery, coverId: id };
}

export function nextGalleryIndex(index, delta, count) {
  if (!Number.isSafeInteger(count) || count < 1) return 0;
  return Math.max(0, Math.min(count - 1, index + delta));
}

export function gallerySwipeDelta(start, end) {
  if (!start || !end || start.pointerId !== end.pointerId) return 0;
  const dx = end.x - start.x;
  const dy = end.y - start.y;
  return Math.abs(dx) >= 48 && Math.abs(dx) > Math.abs(dy) * 1.25 ? (dx < 0 ? 1 : -1) : 0;
}
