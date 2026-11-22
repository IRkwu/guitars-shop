import {
  CATALOG_CATEGORIES,
  CATALOG_PAGE_SIZE,
  CATALOG_PUBLICATION_STATES,
  CATALOG_SORTS,
  assertCatalogCode,
  assertCatalogResourceKind,
  assertCatalogUuid,
} from "./catalogFields.js";

const SECTIONS = Object.freeze(["guitars", "components"]);
const QUERY_FIELDS = Object.freeze([
  "page",
  "search",
  "publication",
  "category",
  "sort",
]);
const FILTER_FIELDS = Object.freeze(["search", "publication", "category", "sort"]);
const PAGE_PATTERN = /^[1-9]\d*$(?![\s\S])/u;

const isRecord = (value) =>
  value !== null &&
  typeof value === "object" &&
  !Array.isArray(value) &&
  (Object.getPrototypeOf(value) === Object.prototype ||
    Object.getPrototypeOf(value) === null);

export const assertCatalogSection = (section) => {
  if (typeof section !== "string" || !SECTIONS.includes(section)) {
    throw new TypeError("Catalog section is invalid.");
  }
  return section;
};

const assertCategoryForSection = (category, section) => {
  if (category === null || category === "") return null;
  if (typeof category !== "string" || !CATALOG_CATEGORIES.includes(category)) {
    throw new TypeError("Catalog category is invalid.");
  }
  if (
    (section === "guitars" && category !== "guitar") ||
    (section === "components" && category === "guitar")
  ) {
    throw new TypeError("Catalog category does not match its section.");
  }
  return category;
};

export const normalizeCatalogQuery = (query = {}, section) => {
  const validSection = assertCatalogSection(section);
  if (!isRecord(query)) throw new TypeError("Catalog query must be an object.");

  const pageValue = query.page === undefined ? 1 : query.page;
  if (!Number.isSafeInteger(pageValue) || pageValue < 1) {
    throw new TypeError("Catalog page must be a positive safe integer.");
  }

  const searchValue = query.search === undefined || query.search === null ? "" : query.search;
  if (typeof searchValue !== "string" || searchValue.length > 100) {
    throw new TypeError("Catalog search must be a string of at most 100 characters.");
  }

  const publication = query.publication ?? "all";
  if (
    typeof publication !== "string" ||
    !CATALOG_PUBLICATION_STATES.includes(publication)
  ) {
    throw new TypeError("Catalog publication filter is invalid.");
  }

  const sort = query.sort ?? "name";
  if (typeof sort !== "string" || !CATALOG_SORTS.includes(sort)) {
    throw new TypeError("Catalog sort is invalid.");
  }

  const category = assertCategoryForSection(query.category ?? null, validSection);
  return {
    page: pageValue,
    search: searchValue,
    publication,
    category,
    sort,
  };
};

const toSearchParams = (search) => {
  if (search instanceof URLSearchParams) return new URLSearchParams(search);
  if (typeof search !== "string") throw new TypeError("Catalog query string is invalid.");
  return new URLSearchParams(search.startsWith("?") ? search.slice(1) : search);
};

export const parseCatalogQuery = (search, section) => {
  const params = toSearchParams(search);
  const values = {};
  for (const key of QUERY_FIELDS) {
    const matches = params.getAll(key);
    if (matches.length > 1) throw new TypeError("Catalog query contains duplicate filters.");
    if (matches.length === 0) continue;
    const value = matches[0];
    if (key === "page") {
      if (!PAGE_PATTERN.test(value)) throw new TypeError("Catalog page is invalid.");
      const page = Number(value);
      if (!Number.isSafeInteger(page)) throw new TypeError("Catalog page is invalid.");
      values.page = page;
    } else if (key === "search") {
      values.search = value;
    } else {
      values[key] = value;
    }
  }
  return normalizeCatalogQuery(values, section);
};

export const serializeCatalogQuery = (query = {}, section) => {
  const normalized = normalizeCatalogQuery(query, section);
  const params = new URLSearchParams();
  if (normalized.page !== 1) params.set("page", String(normalized.page));
  if (normalized.search !== "") params.set("search", normalized.search);
  if (normalized.publication !== "all") {
    params.set("publication", normalized.publication);
  }
  if (normalized.category !== null) params.set("category", normalized.category);
  if (normalized.sort !== "name") params.set("sort", normalized.sort);
  return params.toString();
};

export const updateCatalogQuery = (currentQuery, changes, section) => {
  const current = normalizeCatalogQuery(currentQuery, section);
  if (!isRecord(changes)) throw new TypeError("Catalog query changes must be an object.");

  for (const key of Object.keys(changes)) {
    if (!QUERY_FIELDS.includes(key)) {
      throw new TypeError("Catalog query changes contain an unsupported filter.");
    }
  }

  const proposed = normalizeCatalogQuery({ ...current, ...changes }, section);
  const filterChanged = FILTER_FIELDS.some(
    (key) => proposed[key] !== current[key]
  );
  return {
    ...proposed,
    page: filterChanged ? 1 : proposed.page,
  };
};

const routeForSection = (section) => {
  switch (assertCatalogSection(section)) {
    case "guitars":
      return "/admin/guitars";
    case "components":
      return "/admin/components";
    default:
      throw new TypeError("Catalog section is invalid.");
  }
};

const routeForKind = (resourceKind) => {
  const kind = assertCatalogResourceKind(resourceKind);
  return {
    section: kind === "guitar" ? "guitars" : "components",
    path: kind === "guitar" ? "/admin/guitars" : "/admin/components",
  };
};

const appendQuery = (path, query, section) => {
  const serialized = serializeCatalogQuery(query, section);
  return serialized ? `${path}?${serialized}` : path;
};

export const buildCatalogReturnPath = (section, query = {}) =>
  appendQuery(routeForSection(section), query, section);

export const buildCatalogNewPath = (resourceKind, query = {}) => {
  const { section, path } = routeForKind(resourceKind);
  return appendQuery(`${path}/new`, query, section);
};

export const buildCatalogEditPath = (resourceKind, code, query = {}) => {
  const { section, path } = routeForKind(resourceKind);
  const safeCode = encodeURIComponent(assertCatalogCode(code));
  const editPath =
    resourceKind === "guitar"
      ? `${path}/${safeCode}/edit`
      : `${path}/${resourceKind}/${safeCode}/edit`;
  return appendQuery(editPath, query, section);
};

export const buildCatalogDraftPath = (resourceKind, revisionId, query = {}) => {
  const { section, path } = routeForKind(resourceKind);
  const safeRevisionId = encodeURIComponent(assertCatalogUuid(revisionId));
  return appendQuery(`${path}/drafts/${safeRevisionId}`, query, section);
};

export const buildCatalogFormPath = ({
  resourceKind,
  code,
  revisionId,
  query = {},
} = {}) => {
  assertCatalogResourceKind(resourceKind);
  if (revisionId !== undefined && revisionId !== null) {
    if (code !== undefined && code !== null) {
      throw new TypeError("A catalog form cannot target both a code and a revision.");
    }
    return buildCatalogDraftPath(resourceKind, revisionId, query);
  }
  if (code !== undefined && code !== null) {
    return buildCatalogEditPath(resourceKind, code, query);
  }
  return buildCatalogNewPath(resourceKind, query);
};

export const CATALOG_QUERY_PAGE_SIZE = CATALOG_PAGE_SIZE;
