import { useCallback, useMemo } from "react";
import { useSearchParams } from "react-router-dom";
import { MAX_PAGE_COUNT } from "../../../shared/api/responseValidation.js";
import {
  DEFAULT_CATALOG_FILTERS,
  normalizeCatalogFilters,
  readCatalogFilters,
  writeCatalogFilters,
} from "../model/catalogFiltersModel.js";

export { CATALOG_PAGE_SIZE } from "../model/catalogFiltersModel.js";
export const MAX_CATALOG_PAGE = MAX_PAGE_COUNT;

export function useCatalogFilters() {
  const [searchParams, setSearchParams] = useSearchParams();
  const serializedParams = searchParams.toString();
  const filters = useMemo(() => readCatalogFilters(new URLSearchParams(serializedParams)), [serializedParams]);
  const updateFilters = useCallback((changes, options = {}) => {
    const params = new URLSearchParams(serializedParams);
    const current = readCatalogFilters(params);
    const allowed = Object.fromEntries(Object.entries(changes ?? {})
      .filter(([key]) => Object.hasOwn(DEFAULT_CATALOG_FILTERS, key)));
    const changesPage = Object.keys(allowed).some((key) => key !== "page");
    const next = normalizeCatalogFilters({ ...current, ...allowed,
      page: changesPage ? 1 : allowed.page ?? current.page });
    setSearchParams(writeCatalogFilters(params, next), options);
  }, [serializedParams, setSearchParams]);
  const setFilter = useCallback((key, value, options) => updateFilters({ [key]: value }, options), [updateFilters]);
  const resetFilters = useCallback((options = {}) => {
    setSearchParams(writeCatalogFilters(new URLSearchParams(serializedParams), DEFAULT_CATALOG_FILTERS), options);
  }, [serializedParams, setSearchParams]);
  return { filters, resetFilters, setFilter, updateFilters };
}
