import { apiRequest } from "../../../shared/api/apiClient.js";
import {
  isStableCode,
  MAX_PAGE_SIZE,
} from "../../../shared/api/responseValidation.js";
import {
  mapCatalogDetail,
  mapComponentItem,
  mapComponentPage,
  mapGuitarPage,
} from "../model/catalogMappers.js";

const CATALOG_PATH = "/api/v1/catalog";
const DEFAULT_PAGE_SIZE = 24;
export const CATALOG_API_PAGE_SIZE = MAX_PAGE_SIZE;

const requireStableCode = (value, resource) => {
  if (
    !isStableCode(value)
  ) {
    throw new TypeError(resource + " code must be lowercase kebab-case.");
  }
  return value;
};

const boundedPage = (value) => {
  const page = Number(value);
  if (!Number.isSafeInteger(page) || page < 1) return 1;
  return page;
};

const boundedPageSize = (value) => {
  const pageSize = Number(value);
  if (!Number.isSafeInteger(pageSize) || pageSize < 1) return DEFAULT_PAGE_SIZE;
  return Math.min(pageSize, CATALOG_API_PAGE_SIZE);
};

const createPageParams = ({ page, pageSize }) => {
  const params = new URLSearchParams();
  params.set("page", String(boundedPage(page)));
  params.set("page_size", String(boundedPageSize(pageSize)));
  return params;
};

const setOptionalParam = (params, key, value) => {
  if (key === "body_code") {
    if (value === undefined || value === null || value === "") return;
    params.set(key, requireStableCode(value, "Body"));
    return;
  }

  if (value !== undefined && value !== null && typeof value !== "string") {
    throw new TypeError(key + " must be a string.");
  }

  if (typeof value === "string" && value.trim() !== "") {
    const normalized = value.trim();
    if (normalized.length > 50) {
      throw new TypeError(key + " must not exceed 50 characters.");
    }
    params.set(key, normalized);
  }
};

export async function listGuitars({ page = 1, pageSize = DEFAULT_PAGE_SIZE, signal } = {}) {
  const params = createPageParams({ page, pageSize });
  const response = await apiRequest(`${CATALOG_PATH}/guitars?${params.toString()}`, {
    signal,
  });
  return mapGuitarPage(response);
}

export async function getGuitarByCode(code, signal) {
  const encodedCode = encodeURIComponent(requireStableCode(code, "Guitar"));
  const response = await apiRequest(`${CATALOG_PATH}/guitars/${encodedCode}`, {
    signal,
  });
  return mapCatalogDetail(response);
}

export async function listComponents({
  page = 1,
  pageSize = DEFAULT_PAGE_SIZE,
  componentType,
  bodyCode,
  subtype,
  signal,
} = {}) {
  const params = createPageParams({ page, pageSize });
  setOptionalParam(params, "component_type", componentType);
  setOptionalParam(params, "body_code", bodyCode);
  setOptionalParam(params, "subtype", subtype);

  const response = await apiRequest(`${CATALOG_PATH}/components?${params.toString()}`, {
    signal,
  });
  return mapComponentPage(response);
}

export async function listCompatibleComponents({
  bodyCode,
  page = 1,
  pageSize = DEFAULT_PAGE_SIZE,
  componentType,
  subtype,
  signal,
} = {}) {
  return listComponents({
    bodyCode,
    componentType,
    page,
    pageSize,
    signal,
    subtype,
  });
}

export async function getComponentByCode(code, signal) {
  const encodedCode = encodeURIComponent(requireStableCode(code, "Component"));
  const response = await apiRequest(`${CATALOG_PATH}/components/${encodedCode}`, {
    signal,
  });
  return mapComponentItem(response);
}
