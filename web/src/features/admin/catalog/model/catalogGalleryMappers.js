import {
  CATALOG_IMAGE_MAX_BYTES,
  CATALOG_IMAGE_MAX_PIXELS,
  CATALOG_IMAGE_MIME_TYPES,
  assertCatalogUuid,
} from "./catalogFields.js";
import {
  GUITAR_GALLERY_MAX_PHOTOS,
  galleryWrite,
  validateGallery,
} from "../../../../shared/model/guitarGallery.js";

const responseError = () => new TypeError("Catalog API response is invalid.");

const isRecord = (value) =>
  value !== null &&
  typeof value === "object" &&
  !Array.isArray(value) &&
  (Object.getPrototypeOf(value) === Object.prototype ||
    Object.getPrototypeOf(value) === null);

const hasOwn = (value, key) => Object.prototype.hasOwnProperty.call(value, key);
const hasControlCharacter = (value) =>
  [...value].some((character) => {
    const codePoint = character.codePointAt(0);
    return codePoint < 0x20 || codePoint === 0x7f;
  });

const assertResponseShape = (value, required, optional = []) => {
  if (!isRecord(value)) throw responseError();
  const allowed = new Set([...required, ...optional]);
  if (required.some((key) => !hasOwn(value, key))) throw responseError();
  if (Object.keys(value).some((key) => !allowed.has(key))) throw responseError();
  return value;
};

const mapString = (value, { min = 0, max = Number.MAX_SAFE_INTEGER } = {}) => {
  if (typeof value !== "string" || value.length < min || value.length > max) {
    throw responseError();
  }
  return value;
};

const mapInteger = (value, { min = 0, max = Number.MAX_SAFE_INTEGER } = {}) => {
  if (!Number.isSafeInteger(value) || value < min || value > max) throw responseError();
  return value;
};

const safeImageUrl = (value) => {
  const imageUrl = mapString(value, { min: 1, max: 8192 });
  if (imageUrl !== imageUrl.trim() || hasControlCharacter(imageUrl) || imageUrl.includes("\\")) {
    throw responseError();
  }

  if (imageUrl.startsWith("/")) {
    let decodedPath;
    try {
      decodedPath = decodeURIComponent(imageUrl.split(/[?#]/u, 1)[0]);
    } catch {
      throw responseError();
    }
    if (
      imageUrl.startsWith("//") ||
      imageUrl.startsWith("/\\") ||
      decodedPath.includes("\\") ||
      /(?:^|\/)\.\.?\//u.test(decodedPath) ||
      !["/uploads/", "/api/v1/catalog/media/"].some((prefix) =>
        imageUrl.startsWith(prefix)
      )
    ) throw responseError();
    return imageUrl;
  }

  let parsed;
  try {
    parsed = new URL(imageUrl);
  } catch {
    throw responseError();
  }
  if (
    (parsed.protocol !== "http:" && parsed.protocol !== "https:") ||
    !parsed.hostname ||
    parsed.username !== "" ||
    parsed.password !== ""
  ) {
    throw responseError();
  }
  return imageUrl;
};

const assertPhotoLimit = (photos) => {
  if (!Array.isArray(photos) || photos.length > GUITAR_GALLERY_MAX_PHOTOS) {
    throw responseError();
  }
};

const mapAltText = (value) => {
  if (typeof value !== "string" || [...value].length > 200) throw responseError();
  return value;
};

const SHA256_ROUND_CONSTANTS = [
  0x428a2f98, 0x71374491, 0xb5c0fbcf, 0xe9b5dba5, 0x3956c25b, 0x59f111f1,
  0x923f82a4, 0xab1c5ed5, 0xd807aa98, 0x12835b01, 0x243185be, 0x550c7dc3,
  0x72be5d74, 0x80deb1fe, 0x9bdc06a7, 0xc19bf174, 0xe49b69c1, 0xefbe4786,
  0x0fc19dc6, 0x240ca1cc, 0x2de92c6f, 0x4a7484aa, 0x5cb0a9dc, 0x76f988da,
  0x983e5152, 0xa831c66d, 0xb00327c8, 0xbf597fc7, 0xc6e00bf3, 0xd5a79147,
  0x06ca6351, 0x14292967, 0x27b70a85, 0x2e1b2138, 0x4d2c6dfc, 0x53380d13,
  0x650a7354, 0x766a0abb, 0x81c2c92e, 0x92722c85, 0xa2bfe8a1, 0xa81a664b,
  0xc24b8b70, 0xc76c51a3, 0xd192e819, 0xd6990624, 0xf40e3585, 0x106aa070,
  0x19a4c116, 0x1e376c08, 0x2748774c, 0x34b0bcb5, 0x391c0cb3, 0x4ed8aa4a,
  0x5b9cca4f, 0x682e6ff3, 0x748f82ee, 0x78a5636f, 0x84c87814, 0x8cc70208,
  0x90befffa, 0xa4506ceb, 0xbef9a3f7, 0xc67178f2,
];

const rotateRight = (value, count) => (value >>> count) | (value << (32 - count));

const sha256Hex = (input) => {
  const paddedLength = Math.ceil((input.length + 9) / 64) * 64;
  const padded = new Uint8Array(paddedLength);
  padded.set(input);
  padded[input.length] = 0x80;
  let bitLength = BigInt(input.length) * 8n;
  for (let index = 0; index < 8; index += 1) {
    padded[paddedLength - 1 - index] = Number(bitLength & 0xffn);
    bitLength >>= 8n;
  }

  const state = [
    0x6a09e667, 0xbb67ae85, 0x3c6ef372, 0xa54ff53a,
    0x510e527f, 0x9b05688c, 0x1f83d9ab, 0x5be0cd19,
  ];
  const words = new Uint32Array(64);
  for (let offset = 0; offset < padded.length; offset += 64) {
    for (let index = 0; index < 16; index += 1) {
      const wordOffset = offset + index * 4;
      words[index] =
        (padded[wordOffset] << 24) |
        (padded[wordOffset + 1] << 16) |
        (padded[wordOffset + 2] << 8) |
        padded[wordOffset + 3];
    }
    for (let index = 16; index < 64; index += 1) {
      const previous15 = words[index - 15];
      const previous2 = words[index - 2];
      const smallSigma0 =
        rotateRight(previous15, 7) ^ rotateRight(previous15, 18) ^ (previous15 >>> 3);
      const smallSigma1 =
        rotateRight(previous2, 17) ^ rotateRight(previous2, 19) ^ (previous2 >>> 10);
      words[index] = (words[index - 16] + smallSigma0 + words[index - 7] + smallSigma1) >>> 0;
    }

    let [a, b, c, d, e, f, g, h] = state;
    for (let index = 0; index < 64; index += 1) {
      const bigSigma1 = rotateRight(e, 6) ^ rotateRight(e, 11) ^ rotateRight(e, 25);
      const choice = (e & f) ^ (~e & g);
      const temp1 = (h + bigSigma1 + choice + SHA256_ROUND_CONSTANTS[index] + words[index]) >>> 0;
      const bigSigma0 = rotateRight(a, 2) ^ rotateRight(a, 13) ^ rotateRight(a, 22);
      const majority = (a & b) ^ (a & c) ^ (b & c);
      const temp2 = (bigSigma0 + majority) >>> 0;
      h = g;
      g = f;
      f = e;
      e = (d + temp1) >>> 0;
      d = c;
      c = b;
      b = a;
      a = (temp1 + temp2) >>> 0;
    }
    state[0] = (state[0] + a) >>> 0;
    state[1] = (state[1] + b) >>> 0;
    state[2] = (state[2] + c) >>> 0;
    state[3] = (state[3] + d) >>> 0;
    state[4] = (state[4] + e) >>> 0;
    state[5] = (state[5] + f) >>> 0;
    state[6] = (state[6] + g) >>> 0;
    state[7] = (state[7] + h) >>> 0;
  }
  return state.map((word) => word.toString(16).padStart(8, "0")).join("");
};

const legacyPhotoId = (code, imageLink) => {
  if (typeof code !== "string" || code.length === 0) throw responseError();
  return `legacy:${sha256Hex(new TextEncoder().encode(`${code}\0${imageLink}`))}`;
};

export const mapAssetRead = (value) => {
  const asset = assertResponseShape(value, [
    "id",
    "revision_id",
    "mime_type",
    "byte_size",
    "width",
    "height",
    "preview_path",
  ]);
  let id;
  let revisionId;
  try {
    id = assertCatalogUuid(asset.id);
    revisionId = assertCatalogUuid(asset.revision_id);
  } catch {
    throw responseError();
  }
  if (!CATALOG_IMAGE_MIME_TYPES.includes(asset.mime_type)) throw responseError();
  const byteSize = mapInteger(asset.byte_size, { min: 1, max: CATALOG_IMAGE_MAX_BYTES });
  const width = mapInteger(asset.width, { min: 1, max: CATALOG_IMAGE_MAX_PIXELS });
  const height = mapInteger(asset.height, { min: 1, max: CATALOG_IMAGE_MAX_PIXELS });
  if (width * height > CATALOG_IMAGE_MAX_PIXELS) throw responseError();
  const previewPath = mapString(asset.preview_path, { min: 1, max: 256 });
  if (previewPath !== `/api/v1/admin/catalog/media/${id}`) throw responseError();

  return { id, revisionId, mimeType: asset.mime_type, byteSize, width, height, previewPath };
};

const sameAssetRead = (left, right) =>
  left !== null &&
  right !== null &&
  left.id === right.id &&
  left.revisionId === right.revisionId &&
  left.mimeType === right.mimeType &&
  left.byteSize === right.byteSize &&
  left.width === right.width &&
  left.height === right.height &&
  left.previewPath === right.previewPath;

const findBaselineAsset = (baselineGallery, id) =>
  baselineGallery?.photos?.find((photo) => photo.id === id)?.asset ?? null;

export function mapAdminGalleryRead(value, {
  revisionId = null,
  baselineGallery = null,
  allowHistoricalAssets = false,
  code = null,
} = {}) {
  const gallery = assertResponseShape(value, ["photos", "cover_id"]);
  assertPhotoLimit(gallery.photos);
  if (gallery.cover_id !== null && typeof gallery.cover_id !== "string") throw responseError();

  const photos = gallery.photos.map((photoValue) => {
    const photo = assertResponseShape(photoValue, ["id", "asset", "image_link", "alt_text"]);
    const id = mapString(photo.id, { min: 1, max: 80 });
    const altText = mapAltText(photo.alt_text);
    const asset = photo.asset === null ? null : mapAssetRead(photo.asset);
    const imageLink = photo.image_link === null ? null : safeImageUrl(photo.image_link);
    if ((asset === null) === (imageLink === null)) throw responseError();
    if (asset !== null) {
      if (id !== `asset:${asset.id}`) throw responseError();
      if (revisionId !== null && asset.revisionId !== revisionId) {
        const baselineAsset = findBaselineAsset(baselineGallery, id);
        if (!allowHistoricalAssets && !sameAssetRead(asset, baselineAsset)) throw responseError();
      }
    } else if (id !== legacyPhotoId(code, imageLink)) {
      throw responseError();
    }
    return { id, assetId: asset?.id ?? null, asset, imageLink, altText };
  });
  const mapped = { photos, coverId: gallery.cover_id };
  try {
    validateGallery(mapped);
  } catch {
    throw responseError();
  }
  if (photos.some((photo) => photo.id.startsWith("local:"))) throw responseError();
  return mapped;
}

export function mapPublicGalleryRead(value, { code = null } = {}) {
  const gallery = assertResponseShape(value, ["photos", "cover_id"]);
  assertPhotoLimit(gallery.photos);
  if (gallery.cover_id !== null && typeof gallery.cover_id !== "string") throw responseError();
  const photos = gallery.photos.map((photoValue) => {
    const photo = assertResponseShape(photoValue, ["id", "url", "alt_text"]);
    const id = mapString(photo.id, { min: 1, max: 80 });
    const url = safeImageUrl(photo.url);
    if (
      !/^asset:[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/.test(id) &&
      id !== legacyPhotoId(code, url)
    ) throw responseError();
    return { id, url, altText: mapAltText(photo.alt_text) };
  });
  const ids = new Set(photos.map((photo) => photo.id));
  if (
    new Set(photos.map((photo) => photo.id)).size !== photos.length ||
    (photos.length === 0 ? gallery.cover_id !== null : !ids.has(gallery.cover_id))
  ) {
    throw responseError();
  }
  return { photos, coverId: gallery.cover_id };
}

export function createLegacyPublicGallery(code, imageUrl) {
  if (imageUrl === null || imageUrl === undefined || imageUrl === "") {
    return { photos: [], coverId: null };
  }
  const url = safeImageUrl(imageUrl);
  const id = legacyPhotoId(code, url);
  return { photos: [{ id, url, altText: "" }], coverId: id };
}

export function createLegacyAdminGallery({ code, imageLink, primaryAsset }) {
  if (primaryAsset !== null && primaryAsset !== undefined) {
    const asset = {
      id: primaryAsset.id,
      revisionId: primaryAsset.revisionId,
      mimeType: primaryAsset.mimeType,
      byteSize: primaryAsset.byteSize,
      width: primaryAsset.width,
      height: primaryAsset.height,
      previewPath: primaryAsset.previewPath,
    };
    const id = `asset:${asset.id}`;
    return {
      photos: [{ id, assetId: asset.id, asset, imageLink: null, altText: "" }],
      coverId: id,
    };
  }
  if (imageLink === null || imageLink === undefined || imageLink === "") {
    return { photos: [], coverId: null };
  }
  const safeLink = safeImageUrl(imageLink);
  const id = legacyPhotoId(code, safeLink);
  return {
    photos: [{ id, assetId: null, asset: null, imageLink: safeLink, altText: "" }],
    coverId: id,
  };
}

export { safeImageUrl };

export function galleryWriteForCode(gallery, code) {
  const payload = galleryWrite(gallery);
  for (const photo of gallery.photos) {
    if (photo.id.startsWith("legacy:") && photo.id !== legacyPhotoId(code, photo.imageLink)) {
      throw new TypeError("Legacy gallery photo does not match this guitar.");
    }
  }
  return payload;
}
