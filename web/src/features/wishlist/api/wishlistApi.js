import { apiRequest } from "../../../shared/api/apiClient.js";
import { AppError } from "../../../shared/errors/AppError.js";
import {
  isStableCode,
  MAX_CLP,
  MAX_PAGE_COUNT,
  MAX_PAGE_SIZE,
} from "../../../shared/api/responseValidation.js";

const WISHLIST_PATH = "/api/v1/wishlist";
const DEFAULT_PAGE_SIZE = 24;
export const WISHLIST_API_PAGE_SIZE = MAX_PAGE_SIZE;

const createInvalidResponseError = (message) =>
  new AppError({ code: "invalid_response", message });

const assertRecord = (value, label) => {
  if (!value || typeof value !== "object" || Array.isArray(value)) {
    throw createInvalidResponseError(`${label} response was invalid.`);
  }
  return value;
};

const requiredCode = (value) => {
  if (
    !isStableCode(value)
  ) {
    throw createInvalidResponseError("Wishlist returned an invalid stable code.");
  }
  return value;
};

const requiredString = (value, field) => {
  if (typeof value !== "string" || !value.trim()) {
    throw createInvalidResponseError(`Wishlist returned an invalid ${field}.`);
  }
  return value.trim();
};

const nullableString = (value, field = "image_link") => {
  if (value == null) return null;
  if (typeof value !== "string") {
    throw createInvalidResponseError(`Wishlist returned an invalid ${field}.`);
  }
  return value.trim() || null;
};

const requiredInteger = (
  value,
  field,
  minimum = 0,
  maximum = Number.MAX_SAFE_INTEGER
) => {
  if (!Number.isSafeInteger(value) || value < minimum || value > maximum) {
    throw createInvalidResponseError(`Wishlist returned an invalid ${field}.`);
  }
  return value;
};

export function mapWishlistItem(dto) {
  const source = assertRecord(dto, "Wishlist item");
  if (typeof source.available !== "boolean") {
    throw createInvalidResponseError("Wishlist returned an invalid available flag.");
  }

  return Object.freeze({
    available: source.available === true,
    brand: nullableString(source.brand, "brand"),
    code: requiredCode(source.code),
    displayName: requiredString(source.display_name, "display_name"),
    imageUrl: nullableString(source.image_link),
    model: nullableString(source.model, "model"),
    salePriceClp: requiredInteger(source.sale_price, "sale_price", 0, MAX_CLP),
    stock: requiredInteger(source.stock, "stock", 0, MAX_CLP),
  });
}

const mapWishlistPage = (dto) => {
  const source = assertRecord(dto, "Wishlist page");
  if (!Array.isArray(source.items)) {
    throw createInvalidResponseError("Wishlist page items were invalid.");
  }

  const page = requiredInteger(source.page, "page", 1);
  const pageSize = requiredInteger(source.page_size, "page_size", 1);
  const total = requiredInteger(source.total, "total");
  if (
    pageSize > WISHLIST_API_PAGE_SIZE ||
    source.items.length > pageSize ||
    source.items.length > total
  ) {
    throw createInvalidResponseError("Wishlist page metadata exceeded its bounds.");
  }

  return Object.freeze({
    items: Object.freeze(source.items.map(mapWishlistItem)),
    page,
    pageSize,
    total,
  });
};

const boundedPage = (value) => {
  const page = Number(value);
  if (!Number.isSafeInteger(page) || page < 1) return 1;
  return page;
};

const boundedPageSize = (value) => {
  const pageSize = Number(value);
  if (!Number.isSafeInteger(pageSize) || pageSize < 1) return DEFAULT_PAGE_SIZE;
  return Math.min(pageSize, WISHLIST_API_PAGE_SIZE);
};

const createPageParams = ({ page, pageSize }) => {
  const params = new URLSearchParams();
  params.set("page", String(boundedPage(page)));
  params.set("page_size", String(boundedPageSize(pageSize)));
  return params;
};

const assertNotAborted = (signal) => {
  if (signal?.aborted) {
    throw new AppError({
      code: "abort_error",
      message: "The wishlist request was aborted.",
    });
  }
};

export async function listWishlistPage({
  page = 1,
  pageSize = DEFAULT_PAGE_SIZE,
  signal,
} = {}) {
  const params = createPageParams({ page, pageSize });
  const response = await apiRequest(`${WISHLIST_PATH}?${params.toString()}`, {
    signal,
  });
  return mapWishlistPage(response);
}

export async function loadAllWishlistItems(signal) {
  const items = [];
  const codes = new Set();
  let expectedTotal = null;

  for (let page = 1; page <= MAX_PAGE_COUNT; page += 1) {
    assertNotAborted(signal);
    const data = await listWishlistPage({
      page,
      pageSize: WISHLIST_API_PAGE_SIZE,
      signal,
    });
    assertNotAborted(signal);

    if (data.page !== page || data.pageSize !== WISHLIST_API_PAGE_SIZE) {
      throw createInvalidResponseError(
        "Wishlist pagination metadata does not match the request."
      );
    }
    if (expectedTotal === null) {
      expectedTotal = data.total;
    } else if (data.total !== expectedTotal) {
      throw createInvalidResponseError("Wishlist total changed during discovery.");
    }

    for (const item of data.items) {
      if (codes.has(item.code)) {
        throw createInvalidResponseError("Wishlist returned a duplicate stable code.");
      }
      codes.add(item.code);
      items.push(item);
    }

    if (items.length > expectedTotal) {
      throw createInvalidResponseError("Wishlist returned more items than total.");
    }
    if (items.length === expectedTotal) {
      return Object.freeze(items);
    }
    if (data.items.length === 0 || data.items.length < data.pageSize) {
      throw createInvalidResponseError(
        "Wishlist pagination ended before total items were loaded."
      );
    }
  }

  throw createInvalidResponseError("Wishlist pagination exceeded its safety bound.");
}

export async function addWishlistItem(code, signal) {
  const stableCode = requiredCode(code);
  const response = await apiRequest(
    `${WISHLIST_PATH}/${encodeURIComponent(stableCode)}`,
    { method: "POST", signal }
  );
  return mapWishlistItem(response);
}

export async function removeWishlistItem(code, signal) {
  const stableCode = requiredCode(code);
  await apiRequest(`${WISHLIST_PATH}/${encodeURIComponent(stableCode)}`, {
    method: "DELETE",
    signal,
  });
}
