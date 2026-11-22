import assert from "node:assert/strict";
import test from "node:test";
import {
  GUITAR_GALLERY_ALT_MAX,
  GUITAR_GALLERY_MAX_PHOTOS,
  galleryEqual,
  gallerySwipeDelta,
  galleryWrite,
  moveGalleryPhoto,
  nextGalleryIndex,
  removeGalleryPhoto,
  selectGalleryCover,
  validateGallery,
} from "../src/shared/model/guitarGallery.js";

const assetId = "00000000-0000-4000-8000-000000000001";
const assetPhoto = (id = `asset:${assetId}`, overrides = {}) => ({
  id,
  assetId,
  asset: { id: assetId, previewPath: "/preview" },
  imageLink: null,
  altText: "Front",
  ...overrides,
});

test("constants and gallery validation enforce the bounded JSON contract", () => {
  assert.equal(GUITAR_GALLERY_MAX_PHOTOS, 8);
  assert.equal(GUITAR_GALLERY_ALT_MAX, 200);
  const empty = { photos: [], coverId: null };
  assert.equal(validateGallery(empty), empty);

  const photos = Array.from({ length: 8 }, (_, index) => {
    const id = `00000000-0000-4000-8000-${String(index + 1).padStart(12, "0")}`;
    return assetPhoto(`asset:${id}`, { assetId: id, asset: { id, previewPath: "/preview" } });
  });
  assert.equal(validateGallery({ photos, coverId: photos[0].id }).photos.length, 8);
  assert.throws(() => validateGallery({ photos: [...photos, photos[0]], coverId: photos[0].id }));
  assert.throws(() => validateGallery({ photos: [assetPhoto()], coverId: null }));
  assert.throws(() => validateGallery({ photos: [], coverId: "foreign" }));
  assert.throws(() => validateGallery({ photos: [assetPhoto(`asset:${assetId}`, { assetId: "bad" })], coverId: `asset:${assetId}` }));
  assert.throws(() => validateGallery({ photos: [assetPhoto(`asset:${assetId}`, { altText: "x".repeat(201) })], coverId: `asset:${assetId}` }));
});

test("galleryWrite strips transient read fields and rejects browser-local IDs", () => {
  const photo = { ...assetPhoto(), url: "/transient-url" };
  const write = galleryWrite({ photos: [photo], coverId: photo.id });
  assert.deepEqual(write, {
    photos: [{ id: photo.id, asset_id: assetId, alt_text: "Front" }],
    cover_id: photo.id,
  });
  assert.equal("asset" in write.photos[0], false);
  assert.equal("image_link" in write.photos[0], false);
  assert.equal("url" in write.photos[0], false);

  const local = { ...photo, id: "local:00000000-0000-4000-8000-000000000001", assetId: null, asset: null };
  assert.throws(() => galleryWrite({ photos: [local], coverId: local.id }));
});

test("galleryEqual ignores transient URLs but compares stable content, order, and cover", () => {
  const first = assetPhoto();
  const secondId = "00000000-0000-4000-8000-000000000002";
  const second = assetPhoto(`asset:${secondId}`, { assetId: secondId, asset: { id: secondId }, altText: "Back" });
  const original = { photos: [first, second], coverId: first.id };
  const refreshed = {
    photos: [
      { ...first, asset: { ...first.asset, previewPath: "/new-preview" }, imageLink: "https://cdn.test/a.jpg" },
      second,
    ],
    coverId: first.id,
  };

  assert.equal(galleryEqual(original, refreshed), true);
  assert.equal(galleryEqual(original, { ...original, coverId: second.id }), false);
  assert.equal(galleryEqual(original, { ...original, photos: [second, first] }), false);
  assert.equal(galleryEqual(original, { ...original, photos: [{ ...first, altText: "Other" }, second] }), false);
});

test("moving a photo preserves the selected cover and keeps boundary operations inert", () => {
  const first = assetPhoto();
  const secondId = "00000000-0000-4000-8000-000000000002";
  const second = assetPhoto(`asset:${secondId}`, { assetId: secondId, asset: { id: secondId }, altText: "Back" });
  const gallery = { photos: [first, second], coverId: first.id };
  const moved = moveGalleryPhoto(gallery, first.id, 1);

  assert.deepEqual(moved.photos, [second, first]);
  assert.equal(moved.coverId, first.id);
  assert.equal(moveGalleryPhoto(gallery, first.id, -1), gallery);
  assert.equal(moveGalleryPhoto(gallery, "missing", 1), gallery);
});

test("removing the cover selects the first remaining photo and clears an empty cover", () => {
  const photos = [{ id: "a" }, { id: "b" }];
  assert.deepEqual(removeGalleryPhoto({ photos, coverId: "a" }, "a"), {
    photos: [{ id: "b" }],
    coverId: "b",
  });
  assert.deepEqual(removeGalleryPhoto({ photos: [{ id: "a" }], coverId: "a" }, "a"), {
    photos: [],
    coverId: null,
  });
});

test("selecting a cover rejects IDs outside the gallery", () => {
  const gallery = { photos: [{ id: "a" }, { id: "b" }], coverId: "a" };
  assert.deepEqual(selectGalleryCover(gallery, "b"), { ...gallery, coverId: "b" });
  assert.throws(() => selectGalleryCover(gallery, "foreign"));
});

test("gallery index clamps edges and returns zero for empty or invalid counts", () => {
  assert.equal(nextGalleryIndex(0, -1, 8), 0);
  assert.equal(nextGalleryIndex(7, 1, 8), 7);
  assert.equal(nextGalleryIndex(2, 1, 0), 0);
  assert.equal(nextGalleryIndex(2, 1, 1.5), 0);
});

test("swipe detection accepts horizontal motion and rejects vertical, cancelled, and multi-pointer gestures", () => {
  const start = { pointerId: 1, x: 100, y: 100 };
  assert.equal(gallerySwipeDelta(start, { pointerId: 1, x: 40, y: 110 }), 1);
  assert.equal(gallerySwipeDelta(start, { pointerId: 1, x: 160, y: 100 }), -1);
  assert.equal(gallerySwipeDelta(start, { pointerId: 1, x: 100, y: 170 }), 0);
  assert.equal(gallerySwipeDelta(start, { pointerId: 1, x: 140, y: 100 }), 0);
  assert.equal(gallerySwipeDelta(start, { pointerId: 2, x: 40, y: 100 }), 0);
  assert.equal(gallerySwipeDelta(start, null), 0);
  assert.equal(gallerySwipeDelta(null, { pointerId: 1, x: 40, y: 100 }), 0);
});
