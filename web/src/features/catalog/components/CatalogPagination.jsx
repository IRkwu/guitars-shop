import styles from "./CatalogPagination.module.css";

// eslint-disable-next-line react-refresh/only-export-components
export function catalogPageNumbers(page, pageCount) {
  const selected = new Set([1, pageCount]);
  for (let value = Math.max(1, page - 1); value <= Math.min(pageCount, page + 1); value += 1) selected.add(value);
  const pages = [...selected].sort((a, b) => a - b);
  const result = [];
  pages.forEach((value, index) => {
    if (index && value - pages[index - 1] > 1) result.push("gap-" + value);
    result.push(value);
  });
  return result;
}

export default function CatalogPagination({ page, pageCount, onPageChange }) {
  if (pageCount <= 1) return null;
  const move = (next) => {
    if (!Number.isSafeInteger(next) || next < 1 || next > pageCount || next === page) return;
    onPageChange(next);
  };
  return <nav className={`catalog-pagination ${styles.pager}`} aria-label="Paginación del catálogo">
    <button type="button" aria-disabled={page === 1} onClick={() => move(page - 1)}>Anterior</button>
    {catalogPageNumbers(page, pageCount).map((value) => typeof value === "string"
      ? <span key={value} aria-hidden="true">…</span>
      : <button key={"page-" + value} type="button" aria-label={"Página " + value}
          aria-current={value === page ? "page" : undefined} onClick={() => move(value)}>{value}</button>)}
    <button type="button" aria-disabled={page === pageCount} onClick={() => move(page + 1)}>Siguiente</button>
    <span className={styles.summary} aria-live="polite">Página {page} de {pageCount} · 20 por página</span>
  </nav>;
}
