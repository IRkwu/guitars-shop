import { apiRequest } from "../../../shared/api/apiClient.js";
import {
  invalidResponse,
  isStableCode,
  MAX_PAGE_COUNT,
  MAX_PAGE_SIZE,
} from "../../../shared/api/responseValidation.js";
import {
  mapAdminComponent,
  mapAdminGuitar,
  mapAdminOrderPage,
  mapAdminShipment,
  mapAdminUser,
  mapAdminUserPage,
  toAdminComponentCreatePayload,
  toAdminComponentPatchPayload,
  toAdminGuitarCreatePayload,
  toAdminGuitarPatchPayload,
  toAdminUserCreatePayload,
  toAdminUserPatchPayload,
} from "../model/adminMappers.js";

const ADMIN_PATH = "/api/v1/admin";
const DEFAULT_USER_LIMIT = 10;
const DEFAULT_PAGE_SIZE = 24;
const SHIPMENT_STATUSES = new Set([
  "pending",
  "preparing",
  "shipped",
  "delivered",
  "cancelled",
]);

const boundedPage = (value) => {
  const page = Number(value);
  return Number.isSafeInteger(page) && page > 0 ? page : 1;
};

const boundedPageSize = (value, fallback = DEFAULT_PAGE_SIZE) => {
  const pageSize = Number(value);
  if (!Number.isSafeInteger(pageSize) || pageSize < 1) return fallback;
  return Math.min(pageSize, MAX_PAGE_SIZE);
};

const resourceId = (value, resource) => {
  const id = Number(value);
  if (!Number.isSafeInteger(id) || id < 1) {
    throw new TypeError(resource + " ID must be a positive integer.");
  }
  return id;
};

const catalogCode = (value, resource) => {
  if (
    !isStableCode(value)
  ) {
    throw new TypeError(resource + " code must be lowercase kebab-case.");
  }
  return encodeURIComponent(value);
};

export const listUsers = async ({
  page = 1,
  limit = DEFAULT_USER_LIMIT,
  search = "",
  signal,
} = {}) => {
  const requestedPage = boundedPage(page);
  const requestedLimit = boundedPageSize(limit, DEFAULT_USER_LIMIT);
  const params = new URLSearchParams({
    page: String(requestedPage),
    limit: String(requestedLimit),
  });
  if (search !== undefined && search !== null && typeof search !== "string") {
    throw new TypeError("User search must be a string.");
  }
  const normalizedSearch = typeof search === "string" ? search.trim() : "";
  if (normalizedSearch.length > 100) {
    throw new TypeError("User search must not exceed 100 characters.");
  }
  if (normalizedSearch) {
    params.set("search", normalizedSearch);
  }

  return mapAdminUserPage(
    await apiRequest(ADMIN_PATH + "/users?" + params.toString(), { signal }),
    requestedPage
  );
};

export const createUser = async (user, signal) =>
  mapAdminUser(
    await apiRequest(ADMIN_PATH + "/users", {
      method: "POST",
      body: toAdminUserCreatePayload(user),
      signal,
    })
  );

export const updateUser = async (userId, patch, signal) =>
  mapAdminUser(
    await apiRequest(ADMIN_PATH + "/users/" + resourceId(userId, "User"), {
      method: "PATCH",
      body: toAdminUserPatchPayload(patch),
      signal,
    })
  );

export const deactivateUser = (userId, signal) =>
  apiRequest(ADMIN_PATH + "/users/" + resourceId(userId, "User"), {
    method: "DELETE",
    signal,
  });

export const listOrders = async (
  signal,
  page = 1,
  pageSize = DEFAULT_PAGE_SIZE
) => {
  const requestedPage = boundedPage(page);
  const requestedPageSize = boundedPageSize(pageSize);
  return mapAdminOrderPage(
    await apiRequest(
      ADMIN_PATH +
        "/orders?page=" +
        requestedPage +
        "&page_size=" +
        requestedPageSize,
      { signal }
    ),
    requestedPage
  );
};

export const listAllAdminOrders = async (signal, pageSize = MAX_PAGE_SIZE) => {
  const firstPage = await listOrders(signal, 1, pageSize);
  const items = [...firstPage.items];
  const totalPages =
    firstPage.total === 0 ? 0 : Math.ceil(firstPage.total / firstPage.pageSize);

  if (totalPages > MAX_PAGE_COUNT) {
    throw invalidResponse("Pagination metadata exceeded the safe page bound.");
  }

  for (let page = 2; page <= totalPages; page += 1) {
    const nextPage = await listOrders(signal, page, firstPage.pageSize);
    if (nextPage.pageSize !== firstPage.pageSize) {
      throw invalidResponse("Admin order pagination metadata changed unexpectedly.");
    }
    items.push(...nextPage.items);
  }

  if (items.length !== firstPage.total) {
    throw invalidResponse("Admin order pagination metadata omitted records.");
  }

  return Object.freeze({ items: Object.freeze(items), total: firstPage.total });
};

export const updateShipmentStatus = async (shipmentId, status, signal) => {
  if (!SHIPMENT_STATUSES.has(status)) {
    throw new TypeError("Shipment status is invalid.");
  }
  return mapAdminShipment(
    await apiRequest(
      ADMIN_PATH + "/shipments/" + resourceId(shipmentId, "Shipment") + "/status",
      {
        method: "PATCH",
        body: { status },
        signal,
      }
    )
  );
};

export const createGuitar = async (guitar, signal) =>
  mapAdminGuitar(
    await apiRequest(ADMIN_PATH + "/catalog/guitars", {
      method: "POST",
      body: toAdminGuitarCreatePayload(guitar),
      signal,
    })
  );

export const updateGuitar = async (code, patch, signal) =>
  mapAdminGuitar(
    await apiRequest(
      ADMIN_PATH + "/catalog/guitars/" + catalogCode(code, "Guitar"),
      {
        method: "PATCH",
        body: toAdminGuitarPatchPayload(patch),
        signal,
      }
    )
  );

export const deactivateGuitar = (code, signal) =>
  apiRequest(ADMIN_PATH + "/catalog/guitars/" + catalogCode(code, "Guitar"), {
    method: "DELETE",
    signal,
  });

export const createComponent = async (component, signal) =>
  mapAdminComponent(
    await apiRequest(ADMIN_PATH + "/catalog/components", {
      method: "POST",
      body: toAdminComponentCreatePayload(component),
      signal,
    })
  );

export const updateComponent = async (code, patch, signal) =>
  mapAdminComponent(
    await apiRequest(
      ADMIN_PATH + "/catalog/components/" + catalogCode(code, "Component"),
      {
        method: "PATCH",
        body: toAdminComponentPatchPayload(patch),
        signal,
      }
    )
  );

export const deactivateComponent = (code, signal) =>
  apiRequest(ADMIN_PATH + "/catalog/components/" + catalogCode(code, "Component"), {
    method: "DELETE",
    signal,
  });
