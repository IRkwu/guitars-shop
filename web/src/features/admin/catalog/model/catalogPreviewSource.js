import { env } from "../../../../shared/config/env.js";

const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/iu;

export function catalogPreviewSource(photo, localPreviewUrl = null) {
  if (typeof localPreviewUrl === "string" && localPreviewUrl.startsWith("blob:")) {
    return localPreviewUrl;
  }

  const asset = photo?.asset;
  if (
    asset &&
    typeof asset.id === "string" &&
    UUID_PATTERN.test(asset.id) &&
    asset.previewPath === `/api/v1/admin/catalog/media/${asset.id}`
  ) {
    return new URL(asset.previewPath, env.apiBaseUrl).toString();
  }

  return typeof photo?.imageLink === "string" && photo.imageLink.trim()
    ? photo.imageLink.trim()
    : "";
}
