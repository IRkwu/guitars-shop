import { useCallback, useEffect, useMemo, useState } from "react";
import { MAX_PAGE_COUNT } from "../../../shared/api/responseValidation.js";
import {
  CATALOG_API_PAGE_SIZE,
  getGuitarByCode,
  listGuitars,
} from "../api/catalogApi.js";
import { deriveCatalogFacets, filterCatalogItems } from "../model/catalogFacetModel.js";
import { normalizeCatalogFilters } from "../model/catalogFiltersModel.js";
import { CATALOG_PAGE_SIZE } from "./useCatalogFilters.js";

export { filterCatalogItems } from "../model/catalogFacetModel.js";

const EMPTY_ITEMS = Object.freeze([]);

const initialCatalogState = Object.freeze({
  items: EMPTY_ITEMS,
  error: null,
  status: "loading",
});

export const isCatalogAbortError = (error) =>
  error?.name === "AbortError" ||
  error?.code === "abort_error" ||
  error?.cause?.name === "AbortError";

export const isCatalogNotFoundError = (error) =>
  error?.status === 404 || error?.code === "guitar_not_found";

export const isCatalogUnavailableError = (error) =>
  error?.status >= 500 ||
  error?.status === 0 ||
  ["database_unavailable", "network_error", "invalid_response"].includes(error?.code);

const createCatalogPaginationError = (message) => {
  const error = new TypeError(message);
  error.code = "invalid_response";
  return error;
};

const throwIfAborted = (signal) => {
  if (signal?.aborted) {
    const error = new Error("Catalog request was aborted.");
    error.name = "AbortError";
    throw error;
  }
};

export async function loadAllCatalogItems(signal) {
  const items = [];
  const codes = new Set();
  let expectedTotal = null;

  for (let page = 1; page <= MAX_PAGE_COUNT; page += 1) {
    throwIfAborted(signal);
    const data = await listGuitars({
      page,
      pageSize: CATALOG_API_PAGE_SIZE,
      signal,
    });
    throwIfAborted(signal);

    if (data.page !== page || data.pageSize !== CATALOG_API_PAGE_SIZE) {
      throw createCatalogPaginationError("Catalog pagination metadata does not match the request.");
    }
    if (expectedTotal === null) {
      expectedTotal = data.total;
    } else if (data.total !== expectedTotal) {
      throw createCatalogPaginationError("Catalog total changed during discovery.");
    }
    if (data.items.length > data.pageSize) {
      throw createCatalogPaginationError("Catalog page contains more items than page_size.");
    }

    for (const item of data.items) {
      if (codes.has(item.code)) {
        throw createCatalogPaginationError("Catalog pagination returned a duplicate stable code.");
      }
      codes.add(item.code);
      items.push(item);
    }

    if (items.length > expectedTotal) {
      throw createCatalogPaginationError("Catalog pagination returned more items than total.");
    }
    if (items.length === expectedTotal) {
      return Object.freeze(items);
    }
    if (data.items.length === 0 || data.items.length < data.pageSize) {
      throw createCatalogPaginationError("Catalog pagination ended before total items were loaded.");
    }
  }

  throw createCatalogPaginationError("Catalog pagination exceeded its safety bound.");
}

export function useCatalog(filters = {}) {
  const [reloadKey, setReloadKey] = useState(0);
  const [state, setState] = useState(initialCatalogState);

  useEffect(() => {
    const controller = new AbortController();
    let isCurrent = true;

    setState({ items: EMPTY_ITEMS, error: null, status: "loading" });

    loadAllCatalogItems(controller.signal)
      .then((items) => {
        if (!isCurrent) return;
        setState({ items, error: null, status: "success" });
      })
      .catch((error) => {
        if (!isCurrent || isCatalogAbortError(error)) return;
        setState({ items: EMPTY_ITEMS, error, status: "error" });
      });

    return () => {
      isCurrent = false;
      controller.abort();
    };
  }, [reloadKey]);

  const reload = useCallback(() => setReloadKey((current) => current + 1), []);
  const normalizedFilters = useMemo(() => normalizeCatalogFilters(filters), [filters]);
  const filteredItems = useMemo(() => filterCatalogItems(state.items, normalizedFilters), [state.items, normalizedFilters]);
  const facets = useMemo(() => deriveCatalogFacets(state.items, normalizedFilters), [state.items, normalizedFilters]);
  const total = filteredItems.length;
  const totalPages = Math.max(1, Math.ceil(total / CATALOG_PAGE_SIZE));
  const page = Math.min(normalizedFilters.page, totalPages);
  const items = useMemo(() => Object.freeze(filteredItems.slice(
    (page - 1) * CATALOG_PAGE_SIZE, page * CATALOG_PAGE_SIZE,
  )), [filteredItems, page]);
  const meta = useMemo(() => Object.freeze({ items, page, pageSize: CATALOG_PAGE_SIZE, total }), [items, page, total]);
  const previewFilters = useCallback((draft) => {
    const next = normalizeCatalogFilters(draft);
    return { total: filterCatalogItems(state.items, next).length,
      facets: deriveCatalogFacets(state.items, next) };
  }, [state.items]);

  return {
    error: state.error,
    items,
    meta,
    facets,
    previewFilters,
    reload,
    status: state.status,
  };
}

export function useCatalogProduct(code) {
  const [reloadKey, setReloadKey] = useState(0);
  const [state, setState] = useState({
    error: null,
    product: null,
    status: "idle",
  });
  const stableCode = typeof code === "string" ? code.trim() : "";

  useEffect(() => {
    if (!stableCode) {
      setState({ error: null, product: null, status: "not-found" });
      return undefined;
    }

    const controller = new AbortController();
    let isCurrent = true;
    setState({ error: null, product: null, status: "loading" });

    getGuitarByCode(stableCode, controller.signal)
      .then((product) => {
        if (!isCurrent) return;
        setState({ error: null, product, status: "success" });
      })
      .catch((error) => {
        if (!isCurrent || isCatalogAbortError(error)) return;
        setState({
          error,
          product: null,
          status: isCatalogNotFoundError(error)
            ? "not-found"
            : isCatalogUnavailableError(error)
              ? "unavailable"
              : "error",
        });
      });

    return () => {
      isCurrent = false;
      controller.abort();
    };
  }, [reloadKey, stableCode]);

  const reload = useCallback(() => setReloadKey((current) => current + 1), []);

  return { ...state, code: stableCode, reload };
}
