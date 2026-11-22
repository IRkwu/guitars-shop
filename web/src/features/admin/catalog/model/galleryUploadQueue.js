import {
  CATALOG_IMAGE_MAX_BYTES,
  CATALOG_IMAGE_MAX_PIXELS,
  CATALOG_IMAGE_MIME_TYPES,
} from "./catalogFields.js";

const validImageDimensions = (width, height, maxPixels) =>
  Number.isSafeInteger(width) &&
  width > 0 &&
  Number.isSafeInteger(height) &&
  height > 0 &&
  width * height <= maxPixels;

const inspectWithImage = (file, ImageImpl, createObjectURL, revokeObjectURL) =>
  new Promise((resolve, reject) => {
    if (typeof ImageImpl !== "function" || typeof createObjectURL !== "function") {
      reject(new TypeError("Image decoding is unavailable."));
      return;
    }
    let url;
    try {
      url = createObjectURL(file);
    } catch (error) {
      reject(error);
      return;
    }

    let image;
    try {
      image = new ImageImpl();
    } catch (error) {
      try {
        revokeObjectURL?.(url);
      } finally {
        reject(error);
      }
      return;
    }
    let settled = false;
    const finish = (error) => {
      if (settled) return;
      settled = true;
      image.onload = null;
      image.onerror = null;
      try {
        revokeObjectURL?.(url);
      } finally {
        if (error) reject(error);
        else resolve({ width: image.naturalWidth, height: image.naturalHeight });
      }
    };
    image.onerror = () => finish(new TypeError("Image decoding failed."));
    image.onload = () => {
      if (typeof image.decode === "function") {
        try {
          void image.decode().then(
            () => finish(null),
            () => finish(new TypeError("Image decoding failed."))
          );
        } catch {
          finish(new TypeError("Image decoding failed."));
        }
      } else {
        finish(null);
      }
    };
    try {
      image.src = url;
    } catch (error) {
      finish(error);
    }
  });

export async function validateGalleryFiles(files, {
  maxBytes = CATALOG_IMAGE_MAX_BYTES,
  maxPixels = CATALOG_IMAGE_MAX_PIXELS,
  mimeTypes = CATALOG_IMAGE_MIME_TYPES,
  createImageBitmapImpl = globalThis.createImageBitmap,
  ImageImpl = globalThis.Image,
  createObjectURL = globalThis.URL?.createObjectURL?.bind(globalThis.URL),
  revokeObjectURL = globalThis.URL?.revokeObjectURL?.bind(globalThis.URL),
} = {}) {
  if (!Array.isArray(files)) throw new TypeError("Gallery files must be an array.");
  const results = [];
  for (const file of files) {
    let reason = "";
    if (
      !file ||
      typeof file !== "object" ||
      !mimeTypes.includes(file.type) ||
      !Number.isSafeInteger(file.size) ||
      file.size < 1 ||
      file.size > maxBytes
    ) {
      reason = "file";
      results.push({ valid: false, reason });
      continue;
    }

    let bitmap = null;
    try {
      const dimensions =
        typeof createImageBitmapImpl === "function"
          ? (bitmap = await createImageBitmapImpl(file))
          : await inspectWithImage(file, ImageImpl, createObjectURL, revokeObjectURL);
      if (!validImageDimensions(dimensions.width, dimensions.height, maxPixels)) {
        reason = "dimensions";
      }
    } catch {
      reason = "decode";
    } finally {
      bitmap?.close?.();
    }
    results.push({ valid: reason === "", reason });
  }
  return results;
}

export async function uploadGalleryQueue(entries, { uploadOne, isCurrent, onSuccess }) {
  if (!Array.isArray(entries) || typeof uploadOne !== "function" ||
      typeof isCurrent !== "function" || typeof onSuccess !== "function") {
    throw new TypeError("Gallery upload queue options are invalid.");
  }
  for (const entry of entries) {
    if (!isCurrent()) return { cancelled: true, failedId: null };
    if (entry.status !== "local") continue;
    try {
      const asset = await uploadOne(entry.file);
      if (!isCurrent()) return { cancelled: true, failedId: null };
      onSuccess(entry.id, asset);
    } catch (error) {
      if (!isCurrent()) return { cancelled: true, failedId: null };
      return { cancelled: false, failedId: entry.id, error };
    }
  }
  return { cancelled: false, failedId: null };
}
