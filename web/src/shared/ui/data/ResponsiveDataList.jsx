import { useId, useMemo, useSyncExternalStore } from "react";
import Disclosure from "../Disclosure.jsx";
import InlineAlert from "../InlineAlert.jsx";
import styles from "./ResponsiveDataList.module.css";

const WIDE_MEDIA_QUERY = "(min-width: 64rem)";
const DEFAULT_COLUMNS = Object.freeze([]);
const EMPTY_ROWS = Object.freeze([]);
const SKELETON_ROWS = [1, 2, 3];

const getWideMedia = () => {
  if (typeof window === "undefined" || typeof window.matchMedia !== "function") {
    return null;
  }
  return window.matchMedia(WIDE_MEDIA_QUERY);
};

const subscribeWideMedia = (onChange) => {
  const media = getWideMedia();
  if (!media) return () => undefined;
  if (typeof media.addEventListener === "function") {
    media.addEventListener("change", onChange);
    return () => media.removeEventListener("change", onChange);
  }
  media.addListener?.(onChange);
  return () => media.removeListener?.(onChange);
};

const getWideSnapshot = () => getWideMedia()?.matches ?? false;
const getWideServerSnapshot = () => false;

const mergeClasses = (...classNames) => classNames.filter(Boolean).join(" ");

const getColumnValue = (column, row) => {
  if (typeof column.render === "function") return column.render(row);
  if (typeof column.value === "function") return column.value(row);
  return row?.[column.key];
};

const getColumnLabel = (column) => column.label ?? column.key ?? "Valor";

const isDetailColumn = (column) =>
  column.priority === "detail" ||
  column.priority === "tertiary" ||
  column.hideAtMedium === true;

const getState = ({ status, rows, hasActiveFilters }) => {
  if (status !== "ready" || rows.length > 0) return status;
  return hasActiveFilters ? "no-results" : "empty";
};

const resolveRowKey = (row, rowKey, getKey) => {
  const value =
    typeof getKey === "function"
      ? getKey(row)
      : typeof rowKey === "function"
        ? rowKey(row)
        : row?.[rowKey];

  if (value === undefined || value === null || value === "") {
    throw new TypeError("ResponsiveDataList requires a stable row key.");
  }
  return String(value);
};

function ListSkeleton({ columns, hasActions, message }) {
  return (
    <>
      <p className={styles.visuallyHidden} role="status">{message}</p>
      <div className={styles.tableRegion} aria-hidden="true">
        <table className={styles.table}>
          <thead>
            <tr>
              {columns.map((column) => (
                <th key={column.key} scope="col" className={column.numeric ? styles.numeric : undefined}>
                  {getColumnLabel(column)}
                </th>
              ))}
              {hasActions ? <th className={styles.actionsHeader} scope="col">Acciones</th> : null}
            </tr>
          </thead>
          <tbody>
            {SKELETON_ROWS.map((row) => (
              <tr key={row} className={styles.skeletonRow}>
                {columns.map((column, index) => (
                  <td key={column.key}>
                    <span className={styles.skeletonLine} />
                    {index === 0 ? <span className={styles.skeletonShortLine} /> : null}
                  </td>
                ))}
                {hasActions ? <td><span className={styles.skeletonButton} /></td> : null}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <div className={styles.compactList} aria-hidden="true">
        <ul>
          {SKELETON_ROWS.map((row) => (
            <li key={row} className={mergeClasses(styles.compactCard, styles.skeletonCard)}>
              <div className={styles.skeletonHeader}>
                <span className={hasActions ? styles.skeletonAvatar : styles.skeletonLine} />
                <span className={styles.skeletonStatus} />
              </div>
              <div>
                <span className={styles.skeletonLine} />
                <span className={styles.skeletonShortLine} />
              </div>
              <div className={styles.skeletonFooter}>
                <span className={styles.skeletonLine} />
                {hasActions ? <span className={styles.skeletonButton} /> : null}
              </div>
            </li>
          ))}
        </ul>
      </div>
    </>
  );
}

export default function ResponsiveDataList({
  ariaLabel = "Registros",
  caption,
  columns = DEFAULT_COLUMNS,
  errorMessage = "No pudimos cargar estos registros.",
  getRowKey,
  hasActiveFilters = false,
  loadingMessage = "Cargando registros…",
  noResultsMessage = "Ningún registro coincide con los filtros actuales.",
  onRetry,
  renderActions,
  renderCard,
  rowKey = "id",
  rows = EMPTY_ROWS,
  status = "ready",
  emptyMessage = "No hay registros disponibles.",
  detailsLabel = "Ver detalles",
  primaryColumnKey,
  className,
}) {
  const generatedId = useId().replace(/:/gu, "");
  const isWideViewport = useSyncExternalStore(
    subscribeWideMedia,
    getWideSnapshot,
    getWideServerSnapshot,
  );
  const listId = `responsive-data-list-${generatedId}`;
  const hasCards = typeof renderCard === "function";
  const listClassName = mergeClasses(styles.root, hasCards && styles.withCards, className);
  const resolvedColumns = Array.isArray(columns) ? columns : DEFAULT_COLUMNS;
  const resolvedRows = useMemo(
    () => (Array.isArray(rows) ? rows : EMPTY_ROWS),
    [rows],
  );
  const resolvedState = getState({
    status,
    rows: resolvedRows,
    hasActiveFilters,
  });
  const detailColumns = resolvedColumns.filter(isDetailColumn);
  const primaryKey =
    primaryColumnKey ??
    resolvedColumns.find((column) => column.priority === "primary")?.key ??
    resolvedColumns[0]?.key;

  const preparedRows = useMemo(
    () =>
      resolvedRows.map((row) => ({
        row,
        rowKey: resolveRowKey(row, rowKey, getRowKey),
        cells: resolvedColumns.map((column) => getColumnValue(column, row)),
        actions: typeof renderActions === "function" ? renderActions(row) : null,
      })),
    [getRowKey, renderActions, resolvedColumns, resolvedRows, rowKey],
  );

  if (resolvedState === "loading" && hasCards) {
    return (
      <div className={listClassName} id={listId} aria-busy="true">
        <ListSkeleton
          columns={resolvedColumns}
          hasActions={typeof renderActions === "function"}
          message={loadingMessage}
        />
      </div>
    );
  }

  if (resolvedState !== "ready") {
    const stateCopy = {
      loading: loadingMessage,
      empty: emptyMessage,
      "no-results": noResultsMessage,
      error: errorMessage,
    };
    const message = stateCopy[resolvedState] ?? errorMessage;

    const stateClassName = mergeClasses(
      styles.state,
      resolvedState === "loading" ? styles.stateLoading : undefined,
      resolvedState === "error" ? styles.stateError : undefined,
      resolvedState === "empty" ? styles.stateEmpty : undefined,
      resolvedState === "no-results" ? styles.stateNoResults : undefined,
    );
    const stateContent = (
      <>
        <p>{message}</p>
        {resolvedState === "error" && typeof onRetry === "function" ? (
          <button type="button" className="admin-button" onClick={onRetry}>
            Reintentar
          </button>
        ) : null}
      </>
    );

    return (
      <div
        className={listClassName}
        id={listId}
        aria-busy={resolvedState === "loading" ? "true" : undefined}
      >
        {resolvedState === "error" ? (
          <InlineAlert variant="request" className={stateClassName}>
            {stateContent}
          </InlineAlert>
        ) : (
          <div
            className={stateClassName}
            role="status"
            aria-live={resolvedState === "loading" ? "polite" : undefined}
          >
            {stateContent}
          </div>
        )}
      </div>
    );
  }

  return (
    <div className={listClassName} id={listId}>
      <div
        className={styles.tableRegion}
        role="region"
        aria-label={`${ariaLabel} tabla`}
        tabIndex={hasCards || isWideViewport ? 0 : undefined}
      >
        <table className={styles.table} aria-label={ariaLabel}>
          <caption className={styles.visuallyHidden}>
            {caption ?? ariaLabel}
          </caption>
          <thead>
            <tr>
              {resolvedColumns.map((column) => (
                <th
                  key={column.key}
                  className={mergeClasses(
                    column.key === primaryKey ? styles.primaryCell : undefined,
                    column.numeric ? styles.numeric : undefined,
                    isDetailColumn(column) ? styles.detailColumn : undefined,
                  )}
                  scope="col"
                >
                  {getColumnLabel(column)}
                </th>
              ))}
              {detailColumns.length > 0 ? (
                <th className={styles.detailsHeader} scope="col">
                  <span className={styles.visuallyHidden}>{detailsLabel}</span>
                </th>
              ) : null}
              {typeof renderActions === "function" ? (
                <th className={styles.actionsHeader} scope="col">
                  <span className={hasCards ? undefined : styles.visuallyHidden}>Acciones</span>
                </th>
              ) : null}
            </tr>
          </thead>
          <tbody>
            {preparedRows.map(({ actions, cells, rowKey: stableRowKey }) => (
              <tr key={stableRowKey}>
                {resolvedColumns.map((column, index) => (
                  <td
                    key={column.key}
                    className={mergeClasses(
                      column.key === primaryKey ? styles.primaryCell : undefined,
                      column.numeric ? styles.numeric : undefined,
                      isDetailColumn(column) ? styles.detailColumn : undefined,
                    )}
                    data-label={getColumnLabel(column)}
                  >
                    {cells[index]}
                  </td>
                ))}
                {detailColumns.length > 0 ? (
                  <td className={styles.detailsCell}>
                    <Disclosure
                      id={`${listId}-${stableRowKey}-details`}
                      className={styles.details}
                      buttonClassName={styles.detailsTrigger}
                      contentClassName={styles.detailsContent}
                      label={detailsLabel}
                    >
                      <dl>
                        {detailColumns.map((column) => {
                          const columnIndex = resolvedColumns.indexOf(column);
                          return (
                            <div key={column.key}>
                              <dt>{getColumnLabel(column)}</dt>
                              <dd>{cells[columnIndex]}</dd>
                            </div>
                          );
                        })}
                      </dl>
                    </Disclosure>
                  </td>
                ) : null}
                {typeof renderActions === "function" ? (
                  <td className={styles.actionsCell}>{actions}</td>
                ) : null}
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      <div className={styles.compactList} role="region" aria-label={ariaLabel}>
        <ul aria-label={ariaLabel}>
          {preparedRows.map(({ actions, cells, row, rowKey: stableRowKey }) => hasCards ? (
            <li key={stableRowKey} className={styles.recordCard}>{renderCard(row, actions)}</li>
          ) : (
            <li key={stableRowKey} className={styles.compactCard}>
              <dl>
                {resolvedColumns.map((column, index) => (
                  <div key={column.key}>
                    <dt>{getColumnLabel(column)}</dt>
                    <dd className={column.numeric ? styles.numeric : undefined}>
                      {cells[index]}
                    </dd>
                  </div>
                ))}
              </dl>
              {typeof renderActions === "function" ? (
                <div className={styles.compactActions}>{actions}</div>
              ) : null}
            </li>
          ))}
        </ul>
      </div>
    </div>
  );
}
