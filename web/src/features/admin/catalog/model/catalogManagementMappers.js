import {
  CATALOG_CATEGORIES,
  CATALOG_CLP_MAX,
  CATALOG_COMPONENT_TYPES,
  CATALOG_IMAGE_MAX_BYTES,
  CATALOG_IMAGE_MAX_PIXELS,
  CATALOG_IMAGE_MIME_TYPES,
  CATALOG_PAGE_SIZE,
  CATALOG_PUBLICATION_STATES,
  CATALOG_RESOURCE_KINDS,
  CATALOG_STOCK_MAX,
  assertCatalogCode,
  assertCatalogUuid,
  deserializeCatalogData,
  isCatalogIsoDate,
} from "./catalogFields.js";
import {
  createLegacyAdminGallery,
  mapAdminGalleryRead,
  mapAssetRead,
} from "./catalogGalleryMappers.js";

const DATETIME_PATTERN =
  /^(\d{4}-\d{2}-\d{2})T(\d{2}):(\d{2}):(\d{2})(?:\.\d{1,6})?(Z|([+-])(\d{2}):(\d{2}))$(?![\s\S])/u;

const responseError = () => new TypeError("Catalog API response is invalid.");

const isRecord = (value) =>
  value !== null &&
  typeof value === "object" &&
  !Array.isArray(value) &&
  (Object.getPrototypeOf(value) === Object.prototype ||
    Object.getPrototypeOf(value) === null);

const assertResponseShape = (value, requiredKeys, optionalKeys = []) => {
  if (!isRecord(value)) throw responseError();
  const allowedKeys = new Set([...requiredKeys, ...optionalKeys]);
  for (const key of requiredKeys) {
    if (!Object.prototype.hasOwnProperty.call(value, key)) throw responseError();
  }
  for (const key of Object.keys(value)) {
    if (!allowedKeys.has(key)) throw responseError();
  }
  return value;
};

const nullable = (value, mapper) => (value === null || value === undefined ? null : mapper(value));

const mapString = (value, { min = 0, max = Number.MAX_SAFE_INTEGER } = {}) => {
  if (typeof value !== "string" || value.length < min || value.length > max) {
    throw responseError();
  }
  return value;
};

const mapBoolean = (value) => {
  if (typeof value !== "boolean") throw responseError();
  return value;
};

const mapInteger = (value, { min = 0, max = Number.MAX_SAFE_INTEGER } = {}) => {
  if (!Number.isSafeInteger(value) || value < min || value > max) throw responseError();
  return value;
};

const mapDateTime = (value) => {
  if (typeof value !== "string") throw responseError();
  const match = DATETIME_PATTERN.exec(value);
  if (match === null || !isCatalogIsoDate(match[1])) throw responseError();
  const [, , hour, minute, second, timezone, , offsetHour, offsetMinute] = match;
  if (
    Number(hour) > 23 ||
    Number(minute) > 59 ||
    Number(second) > 59 ||
    (timezone !== "Z" &&
      (Number(offsetHour) > 23 || Number(offsetMinute) > 59)) ||
    !Number.isFinite(Date.parse(value))
  ) {
    throw responseError();
  }
  return value;
};

const mapResourceKind = (value) => {
  if (typeof value !== "string" || !CATALOG_RESOURCE_KINDS.includes(value)) {
    throw responseError();
  }
  return value;
};

const mapCanonicalCategory = (value) => {
  if (typeof value !== "string" || !CATALOG_CATEGORIES.includes(value)) {
    throw responseError();
  }
  return value;
};

const mapPageMetadata = (page, pageSize, total, itemCount) => {
  const mappedPage = mapInteger(page, { min: 1 });
  const mappedPageSize = mapInteger(pageSize, { min: 1 });
  const mappedTotal = mapInteger(total);
  if (
    mappedPageSize !== CATALOG_PAGE_SIZE ||
    itemCount > mappedPageSize ||
    mappedTotal < itemCount
  ) {
    throw responseError();
  }
  return { page: mappedPage, pageSize: mappedPageSize, total: mappedTotal };
};

export const mapInventoryItem = (value) => {
  const item = assertResponseShape(
    value,
    [
      "resource_kind",
      "publication_state",
      "published",
      "draft",
      "has_pending_changes",
    ],
    [
      "code",
      "name",
      "category",
      "brand",
      "sale_price",
      "stock",
      "image_link",
      "revision_id",
      "revision_version",
      "updated_at",
    ]
  );
  const resourceKind = mapResourceKind(item.resource_kind);
  if (
    typeof item.publication_state !== "string" ||
    !CATALOG_PUBLICATION_STATES.includes(item.publication_state) ||
    item.publication_state === "all"
  ) {
    throw responseError();
  }
  const published = mapBoolean(item.published);
  const draft = mapBoolean(item.draft);
  if (
    (item.publication_state === "draft" && (published || !draft)) ||
    (item.publication_state === "published" && (!published || draft)) ||
    (item.publication_state === "inactive" && (published || draft))
  ) {
    throw responseError();
  }

  const code = nullable(item.code, (candidate) => {
    try {
      return assertCatalogCode(candidate);
    } catch {
      throw responseError();
    }
  });
  const name = nullable(item.name, (candidate) => mapString(candidate, { min: 2, max: 200 }));
  const category = nullable(item.category, mapCanonicalCategory);
  if (
    category !== null &&
    ((resourceKind === "guitar" && category !== "guitar") ||
      (resourceKind === "body" && category !== "body") ||
      (resourceKind === "component" && !CATALOG_COMPONENT_TYPES.includes(category)))
  ) {
    throw responseError();
  }
  const brand = nullable(item.brand, (candidate) => mapString(candidate, { min: 2, max: 50 }));
  const salePrice = nullable(item.sale_price, (candidate) =>
    mapInteger(candidate, { min: 0, max: CATALOG_CLP_MAX })
  );
  const stock = nullable(item.stock, (candidate) =>
    mapInteger(candidate, { min: 0, max: CATALOG_STOCK_MAX })
  );
  const imageLink = nullable(item.image_link, (candidate) =>
    mapString(candidate, { max: 8192 })
  );
  const revisionId = nullable(item.revision_id, (candidate) => {
    try {
      return assertCatalogUuid(candidate);
    } catch {
      throw responseError();
    }
  });
  const revisionVersion = nullable(item.revision_version, (candidate) =>
    mapInteger(candidate, { min: 1 })
  );
  if ((revisionId === null) !== (revisionVersion === null)) throw responseError();

  return {
    resourceKind,
    code,
    name,
    category,
    brand,
    salePrice,
    stock,
    imageLink,
    publicationState: item.publication_state,
    published,
    draft,
    hasPendingChanges: mapBoolean(item.has_pending_changes),
    revisionId,
    revisionVersion,
    updatedAt: nullable(item.updated_at, mapDateTime),
  };
};

export const mapInventoryPage = (value) => {
  const page = assertResponseShape(value, ["items", "page", "page_size", "total"]);
  if (!Array.isArray(page.items)) throw responseError();
  const items = page.items.map(mapInventoryItem);
  const metadata = mapPageMetadata(page.page, page.page_size, page.total, items.length);
  return { items, ...metadata };
};

export const mapPublicationRead = (value) => {
  const publication = assertResponseShape(value, [
    "revision_id",
    "revision_version",
    "resource_kind",
    "code",
    "publication_state",
    "published_at",
  ]);
  let revisionId;
  let code;
  try {
    revisionId = assertCatalogUuid(publication.revision_id);
    code = assertCatalogCode(publication.code);
  } catch {
    throw responseError();
  }
  const resourceKind = mapResourceKind(publication.resource_kind);
  if (publication.publication_state !== "published") throw responseError();

  return {
    revisionId,
    revisionVersion: mapInteger(publication.revision_version, { min: 1 }),
    resourceKind,
    code,
    publicationState: publication.publication_state,
    publishedAt: mapDateTime(publication.published_at),
  };
};

export const mapRevisionRead = (value) => {
  const revision = assertResponseShape(
    value,
    ["id", "resource_kind", "status", "version", "data", "created_at", "updated_at"],
    [
      "code",
      "baseline_data",
      "baseline_stock",
      "primary_asset",
      "publication_result",
      "gallery_available",
      "gallery",
      "baseline_gallery",
    ]
  );
  let id;
  let code;
  try {
    id = assertCatalogUuid(revision.id);
    code = nullable(revision.code, assertCatalogCode);
  } catch {
    throw responseError();
  }
  const resourceKind = mapResourceKind(revision.resource_kind);
  if (!["open", "published", "discarded"].includes(revision.status)) {
    throw responseError();
  }
  const version = mapInteger(revision.version, { min: 1 });
  let data;
  let baselineData;
  try {
    data = deserializeCatalogData(resourceKind, revision.data, {
      mode: revision.status === "published" ? "publish" : "draft",
    });
    baselineData = nullable(revision.baseline_data, (candidate) =>
      deserializeCatalogData(resourceKind, candidate, { mode: "draft" })
    );
  } catch {
    throw responseError();
  }
  const baselineStock = nullable(revision.baseline_stock, (candidate) =>
    mapInteger(candidate, { min: 0, max: CATALOG_STOCK_MAX })
  );
  const primaryAsset = nullable(revision.primary_asset, mapAssetRead);
  const publicationResult = nullable(revision.publication_result, mapPublicationRead);

  const galleryFields = ["gallery_available", "gallery", "baseline_gallery"];
  const hasGalleryFields = galleryFields.some((key) =>
    Object.prototype.hasOwnProperty.call(revision, key)
  );
  let galleryAvailable = false;
  let gallery = null;
  let baselineGallery = null;
  if (hasGalleryFields) {
    if (galleryFields.some((key) => !Object.prototype.hasOwnProperty.call(revision, key))) {
      throw responseError();
    }
    galleryAvailable = mapBoolean(revision.gallery_available);
    if (resourceKind !== "guitar") {
      if (galleryAvailable || revision.gallery !== null || revision.baseline_gallery !== null) {
        throw responseError();
      }
    } else if (galleryAvailable) {
      if (revision.gallery === null) throw responseError();
      baselineGallery = nullable(revision.baseline_gallery, (candidate) =>
        mapAdminGalleryRead(candidate, { allowHistoricalAssets: true, code })
      );
      gallery = mapAdminGalleryRead(revision.gallery, {
        revisionId: id,
        baselineGallery,
        code,
      });
    } else if (revision.gallery !== null || revision.baseline_gallery !== null) {
      throw responseError();
    }
  } else if (resourceKind === "guitar") {
    gallery = createLegacyAdminGallery({
      code,
      imageLink: data.imageLink,
      primaryAsset,
    });
  }

  if (revision.status === "published") {
    if (
      code === null ||
      publicationResult === null ||
      publicationResult.revisionId !== id ||
      publicationResult.revisionVersion !== version ||
      publicationResult.resourceKind !== resourceKind ||
      publicationResult.code !== code
    ) {
      throw responseError();
    }
  } else if (publicationResult !== null) {
    throw responseError();
  }
  if (data.code !== code) {
    throw responseError();
  }
  if (
    resourceKind !== "guitar" &&
    primaryAsset !== null &&
    primaryAsset.revisionId !== id &&
    (baselineData === null || data.imageLink !== baselineData.imageLink)
  ) {
    throw responseError();
  }

  return {
    id,
    resourceKind,
    code,
    status: revision.status,
    version,
    data,
    baselineData,
    baselineStock,
    primaryAsset,
    galleryAvailable,
    gallery,
    baselineGallery,
    createdAt: mapDateTime(revision.created_at),
    updatedAt: mapDateTime(revision.updated_at),
    publicationResult,
  };
};

export const mapResourceDetail = (value) => {
  const detail = assertResponseShape(value, [
    "resource_kind",
    "code",
    "live_data",
    "open_revision",
    "current_live_token",
  ], ["gallery_available", "live_gallery"]);
  let code;
  try {
    code = assertCatalogCode(detail.code);
  } catch {
    throw responseError();
  }
  const resourceKind = mapResourceKind(detail.resource_kind);
  let liveData;
  try {
    liveData = deserializeCatalogData(resourceKind, detail.live_data, { mode: "publish" });
  } catch {
    throw responseError();
  }
  if (liveData.code !== code) throw responseError();
  const openRevision = nullable(detail.open_revision, mapRevisionRead);
  if (
    openRevision !== null &&
    (openRevision.status !== "open" ||
      openRevision.resourceKind !== resourceKind ||
      openRevision.code !== code)
  ) {
    throw responseError();
  }

  const hasGalleryAvailable = Object.prototype.hasOwnProperty.call(detail, "gallery_available");
  const hasLiveGallery = Object.prototype.hasOwnProperty.call(detail, "live_gallery");
  if (hasGalleryAvailable !== hasLiveGallery) throw responseError();
  const galleryAvailable = hasGalleryAvailable ? mapBoolean(detail.gallery_available) : false;
  let liveGallery = null;
  if (hasGalleryAvailable) {
    if (resourceKind !== "guitar") {
      if (galleryAvailable || detail.live_gallery !== null) throw responseError();
    } else if (galleryAvailable) {
      if (detail.live_gallery === null) throw responseError();
      liveGallery = mapAdminGalleryRead(detail.live_gallery, {
        allowHistoricalAssets: true,
        code,
      });
    } else if (detail.live_gallery !== null) {
      throw responseError();
    }
  }

  return {
    resourceKind,
    code,
    liveData,
    openRevision,
    currentLiveToken: mapString(detail.current_live_token, { min: 1, max: 4096 }),
    galleryAvailable,
    liveGallery,
  };
};

export { mapAssetRead };

export const mapBodyOption = (value) => {
  const option = assertResponseShape(value, [
    "code",
    "name",
    "is_active",
    "stage_requirements",
  ]);
  let code;
  try {
    code = assertCatalogCode(option.code);
  } catch {
    throw responseError();
  }
  if (!isRecord(option.stage_requirements)) throw responseError();
  const stageRequirements = {};
  for (const [type, requirement] of Object.entries(option.stage_requirements)) {
    if (
      !CATALOG_COMPONENT_TYPES.includes(type) ||
      (requirement !== "required" && requirement !== "optional")
    ) {
      throw responseError();
    }
    stageRequirements[type] = requirement;
  }

  return {
    code,
    name: mapString(option.name, { min: 2, max: 200 }),
    isActive: mapBoolean(option.is_active),
    stageRequirements,
  };
};

export const mapBodyOptionPage = (value) => {
  const page = assertResponseShape(value, ["items", "page", "page_size", "total"]);
  if (!Array.isArray(page.items)) throw responseError();
  const items = page.items.map(mapBodyOption);
  return {
    items,
    ...mapPageMetadata(page.page, page.page_size, page.total, items.length),
  };
};

export const mapMediaCapabilities = (value) => {
  const capabilities = assertResponseShape(value, [
    "available",
    "provider",
    "reason",
    "max_bytes",
    "max_pixels",
    "allowed_mime_types",
  ]);
  const available = mapBoolean(capabilities.available);
  const provider = nullable(capabilities.provider, (candidate) =>
    mapString(candidate, { max: 100 })
  );
  if (
    !["disabled", "configuration_missing", "dependencies_missing", "available"].includes(
      capabilities.reason
    ) ||
    available !== (capabilities.reason === "available") ||
    capabilities.max_bytes !== CATALOG_IMAGE_MAX_BYTES ||
    capabilities.max_pixels !== CATALOG_IMAGE_MAX_PIXELS ||
    !Array.isArray(capabilities.allowed_mime_types) ||
    capabilities.allowed_mime_types.length !== CATALOG_IMAGE_MIME_TYPES.length ||
    capabilities.allowed_mime_types.some(
      (mimeType, index) => mimeType !== CATALOG_IMAGE_MIME_TYPES[index]
    )
  ) {
    throw responseError();
  }

  return {
    available,
    provider,
    reason: capabilities.reason,
    maxBytes: capabilities.max_bytes,
    maxPixels: capabilities.max_pixels,
    allowedMimeTypes: [...capabilities.allowed_mime_types],
  };
};
