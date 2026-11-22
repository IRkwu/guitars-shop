import { useCallback, useRef, useState } from "react";
import { Link } from "react-router-dom";
import AppHeader from "../../../app/components/AppHeader.jsx";
import Footer from "../../../components/Footer.jsx";
import CatalogFilterChips from "../components/CatalogFilterChips.jsx";
import CatalogFilters from "../components/CatalogFilters.jsx";
import CatalogPagination from "../components/CatalogPagination.jsx";
import CatalogToolbar from "../components/CatalogToolbar.jsx";
import ProductCard from "../components/ProductCard.jsx";
import PageShell from "../../../shared/ui/layout/PageShell.jsx";
import useCatalogFailureToast from "../../../shared/ui/useCatalogFailureToast.js";
import {
  isCatalogUnavailableError,
  useCatalog,
} from "../hooks/useCatalog.js";
import {
  CATALOG_PAGE_SIZE,
  useCatalogFilters,
} from "../hooks/useCatalogFilters.js";
import "../styles/catalog.css";
import styles from "../styles/TallerCatalog.module.css";

function CatalogRequestError({ error, onRetry }) {
  const unavailable = isCatalogUnavailableError(error);
  return (
    <section className="catalog-state" aria-labelledby="catalog-recovery-title" data-catalog-recovery="">
      <h2 id="catalog-recovery-title">
        {unavailable ? "Catálogo no disponible" : "No se pudo cargar el catálogo"}
      </h2>
      <p>Los productos no están disponibles en este momento.</p>
      <button type="button" onClick={onRetry}>Reintentar</button>
    </section>
  );
}

function CatalogLoading() {
  return (
    <section className="catalog-state catalog-state--loading" aria-live="polite" aria-busy="true">
      <p role="status">Cargando catálogo…</p>
      <div className={`catalog-grid catalog-grid--loading ${styles.grid}`} aria-hidden="true">
        {Array.from({ length: 6 }, (_, index) => (
          <article className="catalog-skeleton" key={index}>
            <div className="catalog-skeleton__media" />
            <div className="catalog-skeleton__content">
              <span className="catalog-skeleton__brand" />
              <span className="catalog-skeleton__name" />
              <span className="catalog-skeleton__price" />
            </div>
            <div className="catalog-skeleton__footer">
              <div className="catalog-skeleton__availability">
                <span className="catalog-skeleton__stock" />
                <span className="catalog-skeleton__wishlist" />
              </div>
              <span className="catalog-skeleton__action" />
            </div>
          </article>
        ))}
      </div>
    </section>
  );
}

function CatalogEmpty({ hasFilters }) {
  return (
    <section className="catalog-state" aria-live="polite">
      <h2>No encontramos guitarras</h2>
      <p>
        {hasFilters
          ? "Prueba con otros filtros o limpia la búsqueda."
          : "Todavía no hay guitarras disponibles."}
      </p>
    </section>
  );
}

export default function CatalogPage() {
  const { filters, resetFilters, updateFilters } = useCatalogFilters();
  const { error, items, meta, facets, previewFilters, reload, status } = useCatalog(filters);
  useCatalogFailureToast(
    status,
    isCatalogUnavailableError(error)
      ? "El catálogo no está disponible en este momento. Puedes volver a intentarlo."
      : "No se pudo cargar el catálogo. Puedes volver a intentarlo.",
    "public-catalog-error",
  );
  const searchRef = useRef(null);
  const filterTriggerRef = useRef(null);
  const [filterOpen, setFilterOpen] = useState(false);
  const [resetRevision, setResetRevision] = useState(0);
  const closeFilters = useCallback(() => setFilterOpen(false), []);
  const resetCatalog = useCallback(() => {
    setResetRevision((revision) => revision + 1);
    resetFilters();
  }, [resetFilters]);

  const totalPages = Math.max(1, Math.ceil(meta.total / CATALOG_PAGE_SIZE));
  const hasFilters = Boolean(filters.search || filters.sort !== "featured" ||
    filters.brands.length || filters.colors.length || filters.woods.length || filters.frets.length ||
    filters.minPrice !== null || filters.maxPrice !== null || filters.inStock);

  return (
    <div className="catalog-shell">
      <AppHeader />
      <PageShell
        className={`catalog-page ${styles.page}`}
        aria-labelledby="catalog-title"
        aria-busy={status === "loading"}
      >
        <div className="catalog-page__heading">
          <div>
            <p className="catalog-page__eyebrow">Colección</p>
            <h1 id="catalog-title">Guitarras para tu sonido</h1>
            <p>Encuentra un instrumento que acompañe tu próximo proyecto.</p>
          </div>
          <Link className={styles.personalizationLink} to="/customizer">
            Crear guitarra personalizada
          </Link>
        </div>

        <div className={styles.layout}>
          <aside className={styles.filters} aria-label="Filtros de guitarras">
            <CatalogFilters filters={filters} facets={facets} onChange={updateFilters} onReset={resetCatalog}
              previewFilters={previewFilters} status={status} open={filterOpen} onClose={closeFilters}
              triggerRef={filterTriggerRef} fallbackFocusRef={searchRef} resetRevision={resetRevision} />
          </aside>
          <section className={styles.results} aria-label="Instrumentos de la colección">
            <CatalogToolbar filters={filters} onChange={updateFilters} onReset={resetCatalog}
              searchRef={searchRef} filterTriggerRef={filterTriggerRef} filterOpen={filterOpen}
              onFilterOpen={() => setFilterOpen(true)} />
            <CatalogFilterChips filters={filters} facets={facets} onChange={updateFilters}
              fallbackFocusRef={searchRef} />
            {status === "loading" && items.length === 0 ? <CatalogLoading /> : null}
            {status === "error" && error ? <CatalogRequestError error={error} onRetry={reload} /> : null}
            {status === "success" && items.length === 0 ? <CatalogEmpty hasFilters={hasFilters} /> : null}

            {status === "success" && items.length > 0 ? (
              <>
                <div className="catalog-page__summary" aria-live="polite">
                  <span>{meta.total} guitarras · Mostrando {items.length}</span>
                  <span className="catalog-page__price-note">Precios en pesos chilenos</span>
                </div>
                <div className={`catalog-grid ${styles.grid}`}>
                  {items.map((product) => (
                    <ProductCard key={product.code} product={product} />
                  ))}
                </div>
                <CatalogPagination page={meta.page} pageCount={totalPages}
                  onPageChange={(page) => updateFilters({ page })} />
              </>
            ) : null}
          </section>
        </div>
      </PageShell>
      <Footer />
    </div>
  );
}
