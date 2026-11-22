import PaginationControls from "../../../../shared/ui/data/PaginationControls.jsx";

export default function AdminCatalogPagination({
  page,
  pageSize,
  total,
  onPageChange,
}) {
  const pageCount = Math.max(1, Math.ceil(total / pageSize));
  const previousPage =
    total === 0
      ? 1
      : page > pageCount
        ? pageCount
        : Math.max(1, page - 1);
  const canGoPrevious = page > 1;
  const canGoNext = total > 0 && page < pageCount;

  return (
    <PaginationControls
      page={page}
      pageCount={pageCount}
      total={total}
      label="Paginación del inventario"
      previousDisabled={!canGoPrevious}
      nextDisabled={!canGoNext}
      onPrevious={() => onPageChange(previousPage)}
      onNext={() => onPageChange(page + 1)}
      focusableWhenDisabled
    />
  );
}
