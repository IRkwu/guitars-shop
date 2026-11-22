import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useLocation, useNavigate, useSearchParams } from "react-router-dom";
import { useAuth } from "../../../auth/hooks/useAuth.js";
import Dialog from "../../../../shared/ui/Dialog.jsx";
import DestructiveTextButton from "../../../../shared/ui/DestructiveTextButton.jsx";
import { setInventoryAvailability } from "../api/catalogManagementApi.js";
import { mapCatalogError } from "../model/catalogMessages.js";
import AdminCatalogCard from "../components/AdminCatalogCard.jsx";
import AdminCatalogFilters from "../components/AdminCatalogFilters.jsx";
import AdminCatalogPagination from "../components/AdminCatalogPagination.jsx";
import { useCatalogInventory } from "../hooks/useCatalogInventory.js";
import {
  buildCatalogFormPath,
  parseCatalogQuery,
  serializeCatalogQuery,
  updateCatalogQuery,
} from "../model/catalogQuery.js";
import "../styles/catalogAdmin.css";

const DEFAULT_QUERY = Object.freeze({
  page: 1,
  search: "",
  publication: "all",
  category: null,
  sort: "name",
});

const filteredQuery = (query) =>
  query.search !== "" ||
  query.publication !== "all" ||
  query.category !== null ||
  query.sort !== "name";

const availabilityKey = (item) => `${item.resourceKind}:${item.code}`;
const availabilityTitle = (item) => item.name ?? item.code;
const AVAILABILITY_REFRESH_ERROR_CODES = new Set([
  "catalog_pending_revision",
  "guitar_not_found",
  "body_not_found",
  "component_not_found",
]);

function InventorySkeleton() {
  return (
    <div className="catalog-admin-grid" role="status" aria-label="Cargando inventario">
      {Array.from({ length: 6 }, (_, index) => (
        <div className="catalog-admin-skeleton" aria-hidden="true" key={index}>
          <div className="catalog-admin-skeleton__image" />
          <div className="catalog-admin-skeleton__line" />
          <div className="catalog-admin-skeleton__line is-short" />
          <div className="catalog-admin-skeleton__facts" />
        </div>
      ))}
      <span className="sr-only">Cargando el inventario del catálogo…</span>
    </div>
  );
}

function InventoryError({ status, message, onRetry }) {
  const content = {
    unauthorized: {
      title: "La sesión ya no está autorizada",
      message: "Vuelve a comprobar tu sesión antes de consultar el inventario.",
    },
    forbidden: {
      title: "Acceso denegado",
      message: "Tu cuenta no tiene permisos para consultar este inventario.",
    },
    error: {
      title: "No se pudo cargar el inventario",
      message: message || "No se pudo completar la consulta del catálogo.",
    },
  }[status];

  return (
    <div className="catalog-admin-state is-error" role="alert">
      <h3>{content.title}</h3>
      <p>{content.message}</p>
      <button className="catalog-admin-control" type="button" onClick={onRetry}>
        Reintentar
      </button>
    </div>
  );
}

export default function AdminCatalogInventoryPage({ section }) {
  const location = useLocation();
  const navigate = useNavigate();
  const [, setSearchParams] = useSearchParams();
  const { canManageCatalog } = useAuth();
  const parsedQuery = useMemo(() => {
    try {
      return { query: parseCatalogQuery(location.search, section), invalid: false };
    } catch {
      return { query: DEFAULT_QUERY, invalid: true };
    }
  }, [location.search, section]);
  const query = parsedQuery.query;
  const inventory = useCatalogInventory(section, query);
  const isFiltered = filteredQuery(query);
  const { retry: retryInventory } = inventory;
  const [availabilityTarget, setAvailabilityTarget] = useState(null);
  const [availabilityBusyKey, setAvailabilityBusyKey] = useState(null);
  const [availabilityResult, setAvailabilityResult] = useState(null);
  const availabilityResultRef = useRef(null);

  const applyAvailability = useCallback(
    async (item) => {
      const nextActive = item.publicationState === "inactive";
      const title = availabilityTitle(item);
      setAvailabilityBusyKey(availabilityKey(item));
      setAvailabilityResult(null);
      try {
        await setInventoryAvailability(item.resourceKind, item.code, nextActive);
        setAvailabilityResult({
          tone: "success",
          text: nextActive
            ? `${title} volvió a estar disponible en el catálogo público.`
            : `${title} quedó deshabilitado y fuera del catálogo público.`,
        });
        retryInventory();
      } catch (error) {
        const mapped = mapCatalogError(error, item.resourceKind);
        setAvailabilityResult({ tone: "error", text: mapped.message });
        if (AVAILABILITY_REFRESH_ERROR_CODES.has(mapped.code)) retryInventory();
      } finally {
        setAvailabilityBusyKey(null);
      }
    },
    [retryInventory]
  );

  const handleToggleAvailability = useCallback(
    (item) => {
      if (!canManageCatalog || availabilityBusyKey !== null) return;
      if (item.publicationState === "published") {
        setAvailabilityTarget(item);
        return;
      }
      void applyAvailability(item);
    },
    [applyAvailability, availabilityBusyKey, canManageCatalog]
  );

  const confirmDisable = () => {
    const item = availabilityTarget;
    setAvailabilityTarget(null);
    if (item) void applyAvailability(item);
  };

  useEffect(() => {
    if (!availabilityResult) return;
    const node = availabilityResultRef.current;
    if (!node) return;
    node.focus({ preventScroll: true });
    node.scrollIntoView({ block: "nearest" });
  }, [availabilityResult]);

  useEffect(() => {
    setAvailabilityResult(null);
  }, [section, query]);

  useEffect(() => {
    if (parsedQuery.invalid) setSearchParams("", { replace: true });
  }, [parsedQuery.invalid, setSearchParams]);

  const changeQuery = useCallback(
    (changes, { replace = false } = {}) => {
      const nextQuery = updateCatalogQuery(query, changes, section);
      setSearchParams(serializeCatalogQuery(nextQuery, section), { replace });
    },
    [query, section, setSearchParams]
  );
  const handleFilterChange = useCallback(
    (changes) => changeQuery(changes, { replace: true }),
    [changeQuery]
  );
  const handleResetFilters = useCallback(
    () =>
      changeQuery(
        { page: 1, search: "", publication: "all", category: null, sort: "name" },
        { replace: true }
      ),
    [changeQuery]
  );

  const handleEdit = useCallback(
    (item) => {
      if (!canManageCatalog) return;
      const target = item.revisionId
        ? buildCatalogFormPath({
            resourceKind: item.resourceKind,
            revisionId: item.revisionId,
            query,
          })
        : item.code
          ? buildCatalogFormPath({
              resourceKind: item.resourceKind,
              code: item.code,
              query,
            })
          : null;
      if (target) navigate(target);
    },
    [canManageCatalog, navigate, query]
  );

  const handleCreate = useCallback(() => {
    if (!canManageCatalog) return;
    navigate(
      buildCatalogFormPath({
        resourceKind: section === "guitars" ? "guitar" : "component",
        query,
      })
    );
  }, [canManageCatalog, navigate, query, section]);

  const title = section === "guitars" ? "Guitarras" : "Componentes";
  return (
    <section
      className="admin-panel catalog-admin-panel"
      aria-labelledby="catalog-admin-title"
      aria-busy={inventory.status === "loading" ? "true" : undefined}
    >
      <div className="admin-panel__heading catalog-admin-heading">
        <div>
          <p className="admin-panel__eyebrow">Inventario visual</p>
          <h2 id="catalog-admin-title">{title}</h2>
        </div>
        {canManageCatalog ? (
          <button
            className="catalog-admin-control catalog-admin-create"
            type="button"
            onClick={handleCreate}
          >
            {section === "guitars" ? "Nueva guitarra" : "Nuevo componente"}
          </button>
        ) : null}
      </div>

      <AdminCatalogFilters
        section={section}
        query={query}
        onChange={handleFilterChange}
        onReset={handleResetFilters}
        hasFilters={isFiltered}
      />

      {parsedQuery.invalid ? (
        <p className="catalog-admin-query-notice" role="status">
          Se restablecieron los filtros que no eran válidos.
        </p>
      ) : null}

      <p
        ref={availabilityResultRef}
        className={
          availabilityResult
            ? `catalog-admin-availability-result is-${availabilityResult.tone}`
            : "catalog-admin-availability-result"
        }
        role="status"
        tabIndex={-1}
      >
        {availabilityResult ? availabilityResult.text : null}
      </p>
      <div className="catalog-admin-results" aria-busy={inventory.status === "loading"}>
        {inventory.status === "loading" ? <InventorySkeleton /> : null}
        {inventory.status === "idle" ? (
          <div className="catalog-admin-state" role="status">
            <p>Verificando permisos de administración…</p>
          </div>
        ) : null}
        {["unauthorized", "forbidden", "error"].includes(
          inventory.status
        ) ? (
          <InventoryError
            status={inventory.status}
            message={inventory.errorMessage}
            onRetry={inventory.retry}
          />
        ) : null}
        {inventory.status === "ready" && inventory.items.length === 0 ? (
          <div className="catalog-admin-state" role="status">
            <h3>
              {query.page > Math.max(1, Math.ceil(inventory.total / inventory.pageSize))
                ? "No hay resultados en esta página"
                : isFiltered
                  ? "No hay coincidencias con estos filtros"
                  : "El inventario está vacío"}
            </h3>
            <p>
              {query.page > Math.max(1, Math.ceil(inventory.total / inventory.pageSize))
                ? "Usa la paginación para volver a una página con resultados."
                : isFiltered
                  ? "Prueba otros criterios o limpia los filtros aplicados."
                  : "Cuando existan recursos del catálogo, aparecerán aquí."}
            </p>
            {isFiltered ? (
              <button
                className="catalog-admin-control"
                type="button"
                onClick={handleResetFilters}
              >
                Limpiar filtros
              </button>
            ) : null}
          </div>
        ) : null}
        {inventory.status === "ready" && inventory.items.length > 0 ? (
          <ul className="catalog-admin-grid" aria-label={`Resultados de ${title}`}>
            {inventory.items.map((item, index) => (
              <li
                key={
                  item.revisionId ??
                  `${item.resourceKind}:${item.code ?? `item-${index}`}`
                }
              >
                <AdminCatalogCard
                  item={item}
                  canManageCatalog={canManageCatalog}
                  onEdit={handleEdit}
                  onToggleAvailability={handleToggleAvailability}
                  availabilityBusy={
                    item.code !== null && availabilityBusyKey === availabilityKey(item)
                  }
                />
              </li>
            ))}
          </ul>
        ) : null}
      </div>

      {inventory.status === "ready" ? (
        <AdminCatalogPagination
          page={inventory.page}
          pageSize={inventory.pageSize}
          total={inventory.total}
          onPageChange={(page) => changeQuery({ page })}
        />
      ) : null}

      <Dialog
        open={availabilityTarget !== null}
        id="catalog-availability-confirmation"
        title="Deshabilitar producto"
        description={
          availabilityTarget
            ? `${availabilityTitle(availabilityTarget)} quedará inactivo y dejará de estar disponible en el catálogo público. Podrás habilitarlo de nuevo desde aquí.`
            : ""
        }
        onClose={() => setAvailabilityTarget(null)}
        initialFocusSelector="[data-dialog-initial]"
        className="catalog-lifecycle-dialog"
      >
        <div className="catalog-editor-action-buttons">
          <button
            className="catalog-admin-control"
            type="button"
            data-dialog-initial="true"
            onClick={() => setAvailabilityTarget(null)}
          >
            Cancelar
          </button>
          <DestructiveTextButton data-dialog-confirm="true" onClick={confirmDisable}>
            Deshabilitar
          </DestructiveTextButton>
        </div>
      </Dialog>
    </section>
  );
}
