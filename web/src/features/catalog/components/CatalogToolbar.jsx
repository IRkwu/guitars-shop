import styles from "./CatalogToolbar.module.css";

export const CATALOG_SEARCH_INPUT_ID = "catalog-grid-search";

export default function CatalogToolbar({ filters, onChange, onReset, searchRef,
  filterTriggerRef, filterOpen, onFilterOpen }) {
  return <div className={styles.toolbar}>
    <label className={`${styles.field} ${styles.search}`} htmlFor={CATALOG_SEARCH_INPUT_ID}>Buscar guitarras
      <input id={CATALOG_SEARCH_INPUT_ID} ref={searchRef} type="search" value={filters.search}
        onChange={(e) => onChange({ search: e.target.value })} placeholder="Marca, modelo o descripción" />
    </label>
    <button ref={filterTriggerRef} type="button" className={styles.trigger} aria-haspopup="dialog"
      aria-controls="catalog-filter-drawer" aria-expanded={filterOpen} onClick={onFilterOpen}>Filtros</button>
    <label className={styles.field} htmlFor="catalog-grid-sort">Ordenar
      <select id="catalog-grid-sort" value={filters.sort} onChange={(e) => onChange({ sort: e.target.value })}>
        <option value="featured">Destacadas</option><option value="name-asc">Nombre A–Z</option>
        <option value="price-asc">Precio menor</option><option value="price-desc">Precio mayor</option>
      </select>
    </label>
    <button type="button" className={styles.reset} onClick={onReset}>Limpiar filtros</button>
  </div>;
}
