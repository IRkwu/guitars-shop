export const PAGINATION_COPY = Object.freeze({
  previous: "Anterior",
  next: "Siguiente",
});

export const formatPaginationSummary = (page, pageCount) =>
  "Página " + page + " de " + pageCount;
