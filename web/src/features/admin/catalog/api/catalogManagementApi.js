import { apiRequest } from "../../../../shared/api/apiClient.js";
import {
  CATALOG_COMPONENT_TYPES,
  CATALOG_IMAGE_MAX_BYTES,
  CATALOG_IMAGE_MIME_TYPES,
  CATALOG_PAGE_SIZE,
  assertCatalogCode,
  assertCatalogResourceKind,
  assertCatalogUuid,
  serializeCatalogData,
} from "../model/catalogFields.js";
import {
  mapAssetRead,
  mapBodyOptionPage,
  mapInventoryPage,
  mapMediaCapabilities,
  mapPublicationRead,
  mapResourceDetail,
  mapRevisionRead,
} from "../model/catalogManagementMappers.js";
import { galleryWriteForCode } from "../model/catalogGalleryMappers.js";
import { normalizeCatalogQuery } from "../model/catalogQuery.js";

const ADMIN_CATALOG_PATH = "/api/v1/admin/catalog";

const assertVersion = (value) => {
  if (!Number.isSafeInteger(value) || value < 1) {
    throw new TypeError("Catalog revision version must be a positive safe integer.");
  }
  return value;
};

const requireRevision = (revision, { statuses = ["open"] } = {}) => {
  if (revision === null || typeof revision !== "object" || Array.isArray(revision)) {
    throw new TypeError("Catalog revision is invalid.");
  }
  const id = assertCatalogUuid(revision.id);
  const resourceKind = assertCatalogResourceKind(revision.resourceKind);
  const version = assertVersion(revision.version);
  if (!statuses.includes(revision.status)) {
    throw new TypeError("Catalog revision is not in a supported state.");
  }
  return { id, resourceKind, version };
};

const mapMatchingRevision = (response, expected = {}) => {
  const revision = mapRevisionRead(response);
  if (
    (expected.id !== undefined && revision.id !== expected.id) ||
    (expected.resourceKind !== undefined &&
      revision.resourceKind !== expected.resourceKind) ||
    (expected.code !== undefined && revision.code !== expected.code) ||
    (expected.status !== undefined && revision.status !== expected.status) ||
    (expected.version !== undefined && revision.version !== expected.version)
  ) {
    throw new TypeError("Catalog API response does not match the request.");
  }
  return revision;
};

const addOptionalString = (params, key, value, maxLength) => {
  if (value === undefined || value === null || value === "") return;
  if (typeof value !== "string" || value.length > maxLength) {
    throw new TypeError(`Catalog ${key} is invalid.`);
  }
  params.set(key, value);
};

const hasGalleryWrite = (options) =>
  Object.prototype.hasOwnProperty.call(options, "gallery") && options.gallery !== undefined;

const withOptionalPrimaryAsset = (body, options) => {
  if (
    !hasGalleryWrite(options) &&
    Object.prototype.hasOwnProperty.call(options, "primaryAssetId") &&
    options.primaryAssetId !== undefined
  ) {
    body.primary_asset_id =
      options.primaryAssetId === null ? null : assertCatalogUuid(options.primaryAssetId);
  }
  return body;
};

const withGallery = (body, options, resourceKind, code) => {
  if (!hasGalleryWrite(options)) return body;
  if (resourceKind !== "guitar") throw new TypeError("Gallery requires guitar.");
  body.gallery = galleryWriteForCode(options.gallery, code);
  return body;
};

const galleryPath = (path, includeGallery) =>
  includeGallery
    ? `${path}${path.includes("?") ? "&" : "?"}include_gallery=true`
    : path;

const revisionDataPayload = (revision, data, options = {}) =>
  serializeCatalogData(revision.resourceKind, data, {
    mode: "draft",
    baselineData: options.baselineData ?? revision.baselineData ?? null,
  });

const assertRevisionVersionIncrement = (revision, previousVersion) => {
  if (revision.version !== previousVersion + 1) {
    throw new TypeError("Catalog API revision version did not advance as expected.");
  }
  return revision;
};

export async function listInventory({
  section,
  page = 1,
  search,
  publication = "all",
  category,
  sort = "name",
  signal,
} = {}) {
  const query = normalizeCatalogQuery(
    { page, search, publication, category, sort },
    section
  );
  const params = new URLSearchParams();
  params.set("section", section);
  params.set("page", String(query.page));
  params.set("page_size", String(CATALOG_PAGE_SIZE));
  addOptionalString(params, "search", query.search, 100);
  params.set("publication", query.publication);
  if (query.category !== null) params.set("category", query.category);
  params.set("sort", query.sort);

  const response = await apiRequest(
    `${ADMIN_CATALOG_PATH}/inventory?${params.toString()}`,
    { signal }
  );
  return mapInventoryPage(response);
}

export async function readResource(resourceKind, code, { signal } = {}) {
  const kind = assertCatalogResourceKind(resourceKind);
  const safeCode = encodeURIComponent(assertCatalogCode(code));
  const response = await apiRequest(
    galleryPath(`${ADMIN_CATALOG_PATH}/inventory/${kind}/${safeCode}`, kind === "guitar"),
    { signal }
  );
  const detail = mapResourceDetail(response);
  if (detail.resourceKind !== kind || detail.code !== code) {
    throw new TypeError("Catalog API response does not match the resource request.");
  }
  return detail;
}

export async function listBodyOptions({
  page = 1,
  pageSize = CATALOG_PAGE_SIZE,
  search,
  category,
  signal,
} = {}) {
  if (!Number.isSafeInteger(page) || page < 1 || pageSize !== CATALOG_PAGE_SIZE) {
    throw new TypeError("Catalog body-options pagination is invalid.");
  }
  if (
    category !== undefined &&
    category !== null &&
    !CATALOG_COMPONENT_TYPES.includes(category)
  ) {
    throw new TypeError("Catalog body-options category is invalid.");
  }

  const params = new URLSearchParams();
  params.set("page", String(page));
  params.set("page_size", String(CATALOG_PAGE_SIZE));
  addOptionalString(params, "search", search, 100);
  if (category !== undefined && category !== null) params.set("category", category);
  const response = await apiRequest(
    `${ADMIN_CATALOG_PATH}/body-options?${params.toString()}`,
    { signal }
  );
  return mapBodyOptionPage(response);
}

export async function createRevision(
  revisionId,
  resourceKind,
  data,
  { signal } = {}
) {
  const id = assertCatalogUuid(revisionId);
  const kind = assertCatalogResourceKind(resourceKind);
  const payload = serializeCatalogData(kind, data, { mode: "draft" });
  const response = await apiRequest(
    galleryPath(`${ADMIN_CATALOG_PATH}/revisions`, kind === "guitar"), {
    method: "POST",
    body: { revision_id: id, resource_kind: kind, data: payload },
    signal,
    }
  );
  return mapMatchingRevision(response, { id, resourceKind: kind });
}

export async function openRevision(resourceKind, code, { signal } = {}) {
  const kind = assertCatalogResourceKind(resourceKind);
  const safeCode = assertCatalogCode(code);
  const response = await apiRequest(
    galleryPath(
      `${ADMIN_CATALOG_PATH}/inventory/${kind}/${encodeURIComponent(safeCode)}/revision`,
      kind === "guitar"
    ),
    { method: "POST", body: {}, signal }
  );
  return mapMatchingRevision(response, {
    resourceKind: kind,
    code: safeCode,
    status: "open",
  });
}

export async function setInventoryAvailability(resourceKind, code, isActive, { signal } = {}) {
  const kind = assertCatalogResourceKind(resourceKind);
  const safeCode = assertCatalogCode(code);
  if (typeof isActive !== "boolean") {
    throw new TypeError("Catalog availability must be a boolean.");
  }
  await apiRequest(
    `${ADMIN_CATALOG_PATH}/inventory/${encodeURIComponent(kind)}/${encodeURIComponent(safeCode)}/availability`,
    { method: "PUT", body: { is_active: isActive }, signal }
  );
}

export async function readRevision(revisionId, { signal } = {}) {
  const id = assertCatalogUuid(revisionId);
  const response = await apiRequest(
    galleryPath(`${ADMIN_CATALOG_PATH}/revisions/${encodeURIComponent(id)}`, true),
    { signal }
  );
  return mapMatchingRevision(response, { id });
}

export async function saveRevision(revision, data, options = {}) {
  const { id, resourceKind, version } = requireRevision(revision);
  const body = withGallery(withOptionalPrimaryAsset(
    {
      expected_version: version,
      data: revisionDataPayload(revision, data, options),
    },
    options
  ), options, resourceKind, revision.code);
  const response = await apiRequest(
    galleryPath(`${ADMIN_CATALOG_PATH}/revisions/${encodeURIComponent(id)}`, resourceKind === "guitar"),
    { method: "PATCH", body, signal: options.signal }
  );
  return assertRevisionVersionIncrement(
    mapMatchingRevision(response, { id, resourceKind, status: "open" }),
    version
  );
}

export async function publishRevision(revision, { signal } = {}) {
  const { id, resourceKind, version } = requireRevision(revision);
  const response = await apiRequest(
    `${ADMIN_CATALOG_PATH}/revisions/${encodeURIComponent(id)}/publish`,
    { method: "POST", body: { expected_version: version }, signal }
  );
  const publication = mapPublicationRead(response);
  if (
    publication.revisionId !== id ||
    publication.revisionVersion <= version ||
    publication.resourceKind !== resourceKind
  ) {
    throw new TypeError("Catalog API publication does not match the revision.");
  }
  return publication;
}

export async function discardRevision(revision, { signal } = {}) {
  const { id, resourceKind, version } = requireRevision(revision);
  const response = await apiRequest(
    galleryPath(`${ADMIN_CATALOG_PATH}/revisions/${encodeURIComponent(id)}/discard`, resourceKind === "guitar"),
    { method: "POST", body: { expected_version: version }, signal }
  );
  return assertRevisionVersionIncrement(
    mapMatchingRevision(response, { id, resourceKind, status: "discarded" }),
    version
  );
}

export async function restoreRevision(revision, { signal } = {}) {
  const { id, resourceKind, version } = requireRevision(revision, {
    statuses: ["discarded"],
  });
  const response = await apiRequest(
    galleryPath(`${ADMIN_CATALOG_PATH}/revisions/${encodeURIComponent(id)}/restore`, resourceKind === "guitar"),
    { method: "POST", body: { expected_version: version }, signal }
  );
  return assertRevisionVersionIncrement(
    mapMatchingRevision(response, { id, resourceKind, status: "open" }),
    version
  );
}

export async function rebaseRevision(revision, options = {}) {
  const { id, resourceKind, version } = requireRevision(revision);
  if (
    typeof options.reviewedLiveToken !== "string" ||
    options.reviewedLiveToken.length === 0 ||
    options.reviewedLiveToken.length > 4096
  ) {
    throw new TypeError("A reviewed live catalog token is required.");
  }
  const body = withGallery(withOptionalPrimaryAsset(
    {
      expected_version: version,
      reviewed_live_token: options.reviewedLiveToken,
      resolved_data: revisionDataPayload(
        revision,
        options.resolvedData,
        options
      ),
    },
    options
  ), options, resourceKind, revision.code);
  const response = await apiRequest(
    galleryPath(`${ADMIN_CATALOG_PATH}/revisions/${encodeURIComponent(id)}/rebase`, resourceKind === "guitar"),
    { method: "POST", body, signal: options.signal }
  );
  return assertRevisionVersionIncrement(
    mapMatchingRevision(response, { id, resourceKind, status: "open" }),
    version
  );
}

export async function readMediaCapabilities({ signal } = {}) {
  const response = await apiRequest(`${ADMIN_CATALOG_PATH}/media/capabilities`, {
    signal,
  });
  return mapMediaCapabilities(response);
}

export async function uploadRevisionImage(
  revisionId,
  version,
  file,
  { signal } = {}
) {
  const id = assertCatalogUuid(revisionId);
  const expectedVersion = assertVersion(version);
  if (
    typeof File === "undefined" ||
    !(file instanceof File) ||
    !CATALOG_IMAGE_MIME_TYPES.includes(file.type) ||
    !Number.isSafeInteger(file.size) ||
    file.size < 1 ||
    file.size > CATALOG_IMAGE_MAX_BYTES
  ) {
    throw new TypeError("Catalog image file is invalid or exceeds the supported size.");
  }

  const path = `${ADMIN_CATALOG_PATH}/revisions/${encodeURIComponent(id)}/image`;
  const response = await apiRequest(`${path}?expected_version=${expectedVersion}`, {
    method: "POST",
    body: file,
    headers: { "Content-Type": file.type },
    signal,
  });
  const asset = mapAssetRead(response);
  if (asset.revisionId !== id) {
    throw new TypeError("Catalog API image response does not match the revision.");
  }
  return asset;
}
