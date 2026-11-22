import assert from "node:assert/strict";
import test from "node:test";
import {
  uploadGalleryQueue,
  validateGalleryFiles,
} from "../src/features/admin/catalog/model/galleryUploadQueue.js";

test("gallery queue uploads sequentially, preserves the completed item, and stops on first failure", async () => {
  const calls = [];
  const accepted = [];
  const entries = [
    { id: "local:a", status: "local", file: "a" },
    { id: "local:b", status: "local", file: "b" },
  ];
  const result = await uploadGalleryQueue(entries, {
    isCurrent: () => true,
    uploadOne: async (file) => {
      calls.push(file);
      if (file === "b") throw new Error("failed");
      return { id: "asset-a" };
    },
    onSuccess: (id, asset) => accepted.push([id, asset.id]),
  });

  assert.deepEqual(calls, ["a", "b"]);
  assert.deepEqual(accepted, [["local:a", "asset-a"]]);
  assert.equal(result.failedId, "local:b");
});

test("retrying an updated queue uploads only the still-local failed entry", async () => {
  const calls = [];
  const result = await uploadGalleryQueue(
    [
      { id: "asset:a", status: "saved", file: null },
      { id: "local:b", status: "local", file: "b" },
    ],
    {
      isCurrent: () => true,
      uploadOne: async (file) => {
        calls.push(file);
        return { id: "asset-b" };
      },
      onSuccess() {},
    }
  );

  assert.deepEqual(calls, ["b"]);
  assert.equal(result.failedId, null);
});

test("cancellation after an in-flight upload accepts no response or later file", async () => {
  const calls = [];
  const accepted = [];
  let current = true;
  let finishFirst;
  const firstUpload = new Promise((resolve) => {
    finishFirst = resolve;
  });
  const queue = uploadGalleryQueue(
    [
      { id: "local:a", status: "local", file: "a" },
      { id: "local:b", status: "local", file: "b" },
    ],
    {
      isCurrent: () => current,
      uploadOne: async (file) => {
        calls.push(file);
        return firstUpload;
      },
      onSuccess: (id, asset) => accepted.push([id, asset.id]),
    }
  );

  await new Promise((resolve) => setImmediate(resolve));
  current = false;
  finishFirst({ id: "asset-a" });
  const result = await queue;

  assert.deepEqual(calls, ["a"]);
  assert.deepEqual(accepted, []);
  assert.deepEqual(result, { cancelled: true, failedId: null });
});

test("local validation inspects every file and releases decoded bitmap resources", async () => {
  const closed = [];
  const files = [
    { name: "front.webp", type: "image/webp", size: 12 },
    { name: "large.webp", type: "image/webp", size: 13 },
  ];
  const results = await validateGalleryFiles(files, {
    maxBytes: 12,
    maxPixels: 10000,
    createImageBitmapImpl: async (file) => ({
      width: 100,
      height: 100,
      close: () => closed.push(file.name),
    }),
  });

  assert.equal(results.length, 2);
  assert.equal(results[0].valid, true);
  assert.equal(results[1].valid, false);
  assert.deepEqual(closed, ["front.webp"]);
});

test("Image fallback releases validation URLs after decode and constructor failures", async () => {
  const revoked = [];
  class DecodeFailureImage {
    naturalWidth = 20;
    naturalHeight = 20;
    decode() {
      throw new Error("decode failed synchronously");
    }
    set src(_url) {
      queueMicrotask(() => this.onload?.());
    }
  }
  class ConstructorFailureImage {
    constructor() {
      throw new Error("Image is unavailable");
    }
  }

  const options = {
    createImageBitmapImpl: null,
    createObjectURL: (file) => `blob:validation:${file.name}`,
    revokeObjectURL: (url) => revoked.push(url),
  };
  const decodeResult = await validateGalleryFiles(
    [{ name: "decode.webp", type: "image/webp", size: 10 }],
    { ...options, ImageImpl: DecodeFailureImage }
  );
  const constructorResult = await validateGalleryFiles(
    [{ name: "constructor.webp", type: "image/webp", size: 10 }],
    { ...options, ImageImpl: ConstructorFailureImage }
  );

  assert.deepEqual(decodeResult, [{ valid: false, reason: "decode" }]);
  assert.deepEqual(constructorResult, [{ valid: false, reason: "decode" }]);
  assert.deepEqual(revoked, [
    "blob:validation:decode.webp",
    "blob:validation:constructor.webp",
  ]);
});
