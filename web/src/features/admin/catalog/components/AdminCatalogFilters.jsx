import { useEffect, useRef, useState } from "react";
import { createCatalogSearchDebounce } from "../model/catalogSearchDebounce.js";
import {
  CATALOG_CATEGORIES,
  CATALOG_COMPONENT_TYPES,
  CATALOG_PUBLICATION_STATES,
  CATALOG_SORTS,
} from "../model/catalogFields.js";

const CATEGORY_LABELS = Object.freeze({
  guitar: "Guitarras",
  body: "Cuerpos",
  neck: "Mástiles",
  headstock: "Clavijeros",
  frets: "Trastes",
  pickup: "Pastillas",
  electronics: "Electrónica",
  potentiometer: "Potenciómetros",
  jack: "Jacks",
  bridge: "Puentes",
});

const PUBLICATION_LABELS = Object.freeze({
  all: "Todos los estados",
  draft: "Borradores",
  published: "Publicados",
  inactive: "Inactivos",
});

const SORT_LABELS = Object.freeze({
  name: "Nombre (A–Z)",
  updated: "Actualización reciente",
  price_asc: "Precio: menor a mayor",
  price_desc: "Precio: mayor a menor",
});

const isInitialCatalogQuery = (query) =>
  query.page === 1 &&
  query.search === "" &&
  query.publication === "all" &&
  query.category === null &&
  query.sort === "name";

export default function AdminCatalogFilters({
  section,
  query,
  onChange,
  onReset,
  hasFilters,
}) {
  const [searchDraft, setSearchDraft] = useState(query.search);
  const searchDebounceRef = useRef(null);
  const lastQuerySearchRef = useRef(query.search);
  const skipSearchEffectRef = useRef(false);
  const resetPendingRef = useRef(false);
  if (searchDebounceRef.current === null) {
    searchDebounceRef.current = createCatalogSearchDebounce({
      setTimeout: (callback, delay) => window.setTimeout(callback, delay),
      clearTimeout: (handle) => window.clearTimeout(handle),
    });
  }
  const categoryValues =
    section === "guitars"
      ? CATALOG_CATEGORIES.filter((category) => category === "guitar")
      : ["body", ...CATALOG_COMPONENT_TYPES];
  const resetSectionLabel = section === "guitars" ? "guitarras" : "componentes";

  useEffect(() => {
    if (lastQuerySearchRef.current !== query.search) {
      lastQuerySearchRef.current = query.search;
      skipSearchEffectRef.current = true;
      searchDebounceRef.current.cancel();
      setSearchDraft(query.search);
    }

    if (resetPendingRef.current && isInitialCatalogQuery(query)) {
      resetPendingRef.current = false;
    }
  }, [query]);

  useEffect(() => {
    if (skipSearchEffectRef.current) {
      skipSearchEffectRef.current = false;
      return undefined;
    }
    if (searchDraft === query.search) return undefined;
    if (resetPendingRef.current) return undefined;

    searchDebounceRef.current.schedule(() => onChange({ search: searchDraft }));
    return () => searchDebounceRef.current.cancel();
  }, [onChange, query.search, searchDraft]);

  useEffect(() => () => searchDebounceRef.current.cancel(), []);

  const resetDisabled = !hasFilters && searchDraft === query.search;
  const handleReset = () => {
    searchDebounceRef.current.cancel();
    resetPendingRef.current = !isInitialCatalogQuery(query);
    setSearchDraft("");
    onReset();
  };

  return (
    <div
      className="catalog-admin-filters"
      role="group"
      aria-label="Filtros del inventario"
    >
      <div className="catalog-admin-field catalog-admin-search">
        <label htmlFor="catalog-admin-search">Buscar</label>
        <input
          id="catalog-admin-search"
          type="search"
          maxLength={100}
          value={searchDraft}
          onChange={(event) => {
            resetPendingRef.current = false;
            setSearchDraft(event.target.value);
          }}
          placeholder="Nombre, código o marca"
          aria-label="Buscar por nombre, código o marca"
        />
      </div>

      <div className="catalog-admin-field">
        <label htmlFor="catalog-admin-publication">Publicación</label>
        <select
          id="catalog-admin-publication"
          value={query.publication}
          onChange={(event) => onChange({ publication: event.target.value })}
        >
          {CATALOG_PUBLICATION_STATES.map((publication) => (
            <option key={publication} value={publication}>
              {PUBLICATION_LABELS[publication]}
            </option>
          ))}
        </select>
      </div>

      <div className="catalog-admin-field">
        <label htmlFor="catalog-admin-category">Categoría</label>
        <select
          id="catalog-admin-category"
          value={query.category ?? ""}
          onChange={(event) =>
            onChange({ category: event.target.value || null })
          }
        >
          <option value="">Todas las categorías</option>
          {categoryValues.map((category) => (
            <option key={category} value={category}>
              {CATEGORY_LABELS[category]}
            </option>
          ))}
        </select>
      </div>

      <div className="catalog-admin-field">
        <label htmlFor="catalog-admin-sort">Ordenar por</label>
        <select
          id="catalog-admin-sort"
          value={query.sort}
          onChange={(event) => onChange({ sort: event.target.value })}
        >
          {CATALOG_SORTS.map((sort) => (
            <option key={sort} value={sort}>
              {SORT_LABELS[sort]}
            </option>
          ))}
        </select>
      </div>

      <div className="catalog-admin-reset-wrap">
        <button
          className="catalog-admin-control catalog-admin-reset--icon"
          type="button"
          aria-label="Limpiar filtros"
          aria-describedby="catalog-reset-help"
          aria-disabled={resetDisabled}
          onClick={() => {
            if (!resetDisabled) handleReset();
          }}
        >
          <svg
            aria-hidden="true"
            focusable="false"
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            strokeWidth="1.8"
            strokeLinecap="round"
            strokeLinejoin="round"
          >
            <path d="m15 3-6 9m-3-1 8 5-4 6H2l4-11zm0 6-2 5m5-3-1 3" />
          </svg>
        </button>
        <span
          className="catalog-admin-reset-help"
          id="catalog-reset-help"
          role="tooltip"
        >
          {resetDisabled
            ? "No hay filtros aplicados."
            : `Borra la búsqueda y restablece los filtros de ${resetSectionLabel}.`}
        </span>
      </div>
    </div>
  );
}
