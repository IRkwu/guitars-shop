import {
  formatPaginationSummary,
  PAGINATION_COPY,
} from "./paginationCopy.js";
import styles from "./PaginationControls.module.css";

export default function PaginationControls({
  page,
  pageCount,
  total,
  label,
  className,
  previousClassName,
  nextClassName,
  previousDisabled = page <= 1,
  nextDisabled = page >= pageCount,
  onPrevious,
  onNext,
  announcePage = true,
  focusableWhenDisabled = false,
}) {
  const hasTotal = Number.isSafeInteger(total) && total >= 0;
  return (
    <nav className={className ?? styles.pagination} aria-label={label}>
      <button
        type="button"
        className={previousClassName ?? styles.button}
        aria-label="Página anterior"
        aria-disabled={focusableWhenDisabled ? previousDisabled : undefined}
        disabled={!focusableWhenDisabled && previousDisabled}
        onClick={(event) => {
          if (!previousDisabled) onPrevious?.(event);
        }}
      >
        {PAGINATION_COPY.previous}
      </button>
      <span className={styles.summary} role={announcePage ? "status" : undefined}>
        {formatPaginationSummary(page, pageCount)}
        {hasTotal ? ` · ${total} ${total === 1 ? "elemento" : "elementos"}` : null}
      </span>
      <button
        type="button"
        className={nextClassName ?? styles.button}
        aria-label="Página siguiente"
        aria-disabled={focusableWhenDisabled ? nextDisabled : undefined}
        disabled={!focusableWhenDisabled && nextDisabled}
        onClick={(event) => {
          if (!nextDisabled) onNext?.(event);
        }}
      >
        {PAGINATION_COPY.next}
      </button>
    </nav>
  );
}
