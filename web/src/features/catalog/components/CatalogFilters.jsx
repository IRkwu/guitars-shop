import { useCallback, useEffect, useRef, useState, useSyncExternalStore } from "react";
import { useLocation, useNavigationType } from "react-router-dom";
import Dialog from "../../../shared/ui/Dialog.jsx";
import { normalizeCatalogFilters } from "../model/catalogFiltersModel.js";
import CatalogFacetFields from "./CatalogFacetFields.jsx";
import drawerStyles from "./CatalogFilters.module.css";

const FILTER_DIALOG_ID = "catalog-filter-drawer";
const FILTER_DIALOG_TITLE_ID = "catalog-filter-drawer-title";
const COMPACT_MEDIA_QUERY = "(min-width: 640px)";
const EMPTY_FACETS = Object.freeze({ brands: [], colors: [], woods: [], frets: [] });
const EMPTY_PREVIEW = () => ({ total: 0, facets: EMPTY_FACETS });
const NOOP = () => {};

const getCompactMedia = () => {
  if (typeof window === "undefined" || typeof window.matchMedia !== "function") {
    return null;
  }
  return window.matchMedia(COMPACT_MEDIA_QUERY);
};

const subscribeCompactMedia = (onChange) => {
  const media = getCompactMedia();
  if (!media) return () => undefined;
  if (typeof media.addEventListener === "function") {
    media.addEventListener("change", onChange);
    return () => media.removeEventListener("change", onChange);
  }
  media.addListener?.(onChange);
  return () => media.removeListener?.(onChange);
};

const getCompactSnapshot = () => {
  const media = getCompactMedia();
  return media ? !media.matches : false;
};
const getCompactServerSnapshot = () => false;

export default function CatalogFilters({ filters, facets = EMPTY_FACETS, onChange, onReset,
  previewFilters = EMPTY_PREVIEW, status = "idle", open = false, onClose = NOOP,
  triggerRef = null, fallbackFocusRef = null, resetRevision = 0 }) {
  const location = useLocation();
  const navigationType = useNavigationType();
  const [draft, setDraft] = useState(filters);
  const [priceValid, setPriceValid] = useState(true);
  const [priceResetKey, setPriceResetKey] = useState(0);
  const openingUrlRef = useRef(null);
  const previousLocationKeyRef = useRef(location.key);
  const isCompactViewport = useSyncExternalStore(
    subscribeCompactMedia,
    getCompactSnapshot,
    getCompactServerSnapshot,
  );
  const appliedKey = location.pathname + location.search;

  useEffect(() => {
    if (previousLocationKeyRef.current !== location.key && navigationType === "POP") {
      setPriceResetKey((key) => key + 1);
      setPriceValid(true);
    }
    previousLocationKeyRef.current = location.key;
  }, [location.key, navigationType]);

  useEffect(() => {
    if (!open) { openingUrlRef.current = null; return; }
    if (!isCompactViewport) { onClose(); return; }
    if (openingUrlRef.current === null) {
      openingUrlRef.current = appliedKey;
      setDraft(filters); setPriceValid(true); setPriceResetKey((key) => key + 1);
    } else if (openingUrlRef.current !== appliedKey) onClose();
  }, [open, isCompactViewport, appliedKey, filters, onClose]);

  const updateDraft = useCallback((changes) => setDraft((current) =>
    normalizeCatalogFilters({ ...current, ...changes, page: 1 })), []);
  const clearDraft = () => {
    setDraft((current) => normalizeCatalogFilters({ ...current,
      brands: [], colors: [], woods: [], frets: [], minPrice: null, maxPrice: null, inStock: false }));
    setPriceValid(true); setPriceResetKey((key) => key + 1);
  };
  const draftPreview = previewFilters(draft);
  const applyDraft = () => {
    if (!priceValid || !isCompactViewport || status !== "success" || openingUrlRef.current !== appliedKey) return;
    onChange({ brands: draft.brands, colors: draft.colors, woods: draft.woods,
      frets: draft.frets, minPrice: draft.minPrice, maxPrice: draft.maxPrice, inStock: draft.inStock });
    onClose();
  };
  const resetDesktop = () => {
    setPriceResetKey((key) => key + 1); setPriceValid(true); onReset();
  };

  return <div className={drawerStyles.backdropFocusGuard} onPointerDownCapture={(event) => {
    if (event.target?.matches?.('[data-dialog-overlay="true"].catalog-filters-overlay')) {
      event.preventDefault();
    }
  }}>
    {!isCompactViewport ? <div className="catalog-filters-desktop">
      <CatalogFacetFields filters={filters} facets={facets} onChange={onChange} onReset={resetDesktop}
        onValidityChange={setPriceValid} resetKey={priceResetKey + ":" + resetRevision} idPrefix="catalog-desktop" />
    </div> : null}
    <Dialog open={open && isCompactViewport} id={FILTER_DIALOG_ID} title="Filtrar la colección"
      titleId={FILTER_DIALOG_TITLE_ID} className={`catalog-filters-drawer ${drawerStyles.drawer}`}
      overlayClassName={`catalog-filters-overlay ${drawerStyles.overlay}`}
      placement="end" closeOnEscape closeOnBackdrop triggerRef={triggerRef} fallbackFocusRef={fallbackFocusRef}
      routeKey={appliedKey} initialFocusSelector="#catalog-filters-close"
      restoreFocusOnClose={isCompactViewport} onClose={onClose}
      renderHeader={({ close, closeButtonRef, titleId }) => <div className="catalog-filters-drawer__header">
        <h2 id={titleId}>Filtrar la colección</h2>
        <button id="catalog-filters-close" type="button" ref={closeButtonRef}
          className={`catalog-filters-drawer__close ${drawerStyles.close}`} data-dialog-close="true" onClick={close}>Cerrar</button>
      </div>}>
      {open && isCompactViewport ? <div className={drawerStyles.body}>
        <CatalogFacetFields filters={draft} facets={draftPreview.facets} onChange={updateDraft} onReset={clearDraft}
          onValidityChange={setPriceValid} resetKey={priceResetKey + ":" + resetRevision} idPrefix="catalog-mobile" />
        <button type="button" className="catalog-filter-reset" onClick={applyDraft}
          disabled={!priceValid || status !== "success"}>Ver {draftPreview.total} guitarras</button>
      </div> : null}
    </Dialog>
  </div>;
}
