import { MAX_CLP, MAX_PAGE_COUNT } from "../../../shared/api/responseValidation.js";

export const CATALOG_PAGE_SIZE = 20;
export const FACET_KEYS = Object.freeze(["brands", "colors", "woods", "frets"]);
export const FACET_PARAMS = Object.freeze({
  brands: "brand", colors: "color", woods: "wood", frets: "frets",
});
export const SORT_VALUES = new Set(["featured", "name-asc", "price-asc", "price-desc"]);
const EMPTY = Object.freeze([]);
export const DEFAULT_CATALOG_FILTERS = Object.freeze({
  search: "", sort: "featured", page: 1,
  brands: EMPTY, colors: EMPTY, woods: EMPTY, frets: EMPTY,
  minPrice: null, maxPrice: null, inStock: false,
});
export const normalizeFacetText = (value) => typeof value === "string"
  ? value.trim().replace(/\s+/gu, " ").slice(0, 120).toLocaleLowerCase("es-CL") : "";
export function normalizeFacetValues(key, values) {
  const result = [];
  for (const raw of Array.isArray(values) ? values.slice(0, 256) : []) {
    if (typeof raw !== "string" && typeof raw !== "number") continue;
    let value = normalizeFacetText(String(raw));
    if (key === "frets") {
      if (!/^\d+$/u.test(value)) continue;
      const number = Number(value);
      if (!Number.isSafeInteger(number) || number < 1 || number > 100) continue;
      value = String(number);
    }
    if (value && !result.includes(value)) result.push(value);
    if (result.length === 64) break;
  }
  return Object.freeze(result);
}
export function parsePriceBound(value) {
  if (value === null || value === undefined || String(value).trim() === "") return null;
  const text = String(value).trim();
  if (!/^\d+$/u.test(text)) return undefined;
  const amount = Number(text);
  return Number.isSafeInteger(amount) && amount <= MAX_CLP ? amount : undefined;
}
export function validatePriceRange(min, max) {
  const minPrice = parsePriceBound(min);
  const maxPrice = parsePriceBound(max);
  if (minPrice === undefined || maxPrice === undefined) {
    return { valid: false, error: "Usa montos enteros entre 0 y " + MAX_CLP + "." };
  }
  if (minPrice !== null && maxPrice !== null && minPrice > maxPrice) {
    return { valid: false, error: "Desde no puede ser mayor que Hasta." };
  }
  return { valid: true, error: "", minPrice, maxPrice };
}
export const parseCatalogPage = (value) => {
  const page = Number(value);
  return Number.isSafeInteger(page) && page > 0 ? Math.min(page, MAX_PAGE_COUNT) : 1;
};
export function normalizeCatalogFilters(values = {}) {
  const minPrice = parsePriceBound(values.minPrice) ?? null;
  const maxPrice = parsePriceBound(values.maxPrice) ?? null;
  const rangeValid = minPrice === null || maxPrice === null || minPrice <= maxPrice;
  return Object.freeze({
    search: typeof values.search === "string" ? values.search.trim().slice(0, 120) : "",
    sort: SORT_VALUES.has(values.sort) ? values.sort : "featured",
    page: parseCatalogPage(values.page),
    ...Object.fromEntries(FACET_KEYS.map((key) => [key, normalizeFacetValues(key, values[key])])),
    minPrice: rangeValid ? minPrice : null, maxPrice: rangeValid ? maxPrice : null,
    inStock: values.inStock === true,
  });
}
export function readCatalogFilters(params) {
  return normalizeCatalogFilters({
    search: params.get("search"), sort: params.get("sort"), page: params.get("page"),
    ...Object.fromEntries(FACET_KEYS.map((key) => [key, params.getAll(FACET_PARAMS[key])])),
    minPrice: params.get("min_price"), maxPrice: params.get("max_price"),
    inStock: params.get("in_stock") === "1",
  });
}
export function writeCatalogFilters(params, filters) {
  const next = new URLSearchParams(params);
  const normalized = normalizeCatalogFilters(filters);
  const put = (key, value, defaultValue) => {
    next.delete(key);
    if (value !== defaultValue && value !== null && value !== "") next.set(key, String(value));
  };
  put("search", normalized.search, "");
  put("sort", normalized.sort, "featured");
  put("page", normalized.page, 1);
  put("min_price", normalized.minPrice, null);
  put("max_price", normalized.maxPrice, null);
  put("in_stock", normalized.inStock ? "1" : "", "");
  FACET_KEYS.forEach((key) => {
    next.delete(FACET_PARAMS[key]);
    normalized[key].forEach((value) => next.append(FACET_PARAMS[key], value));
  });
  return next;
}
