import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
} from "react";
import { useLocation, useNavigate } from "react-router-dom";
import AppHeader from "../../../app/components/AppHeader.jsx";
import { useAuth } from "../../auth/hooks/useAuth.js";
import Dialog from "../../../shared/ui/Dialog.jsx";
import InlineAlert from "../../../shared/ui/InlineAlert.jsx";
import { presentError } from "../../../shared/errors/errorPresentation.js";
import useCatalogFailureToast from "../../../shared/ui/useCatalogFailureToast.js";
import CustomizerCanvas from "../components/CustomizerCanvas.jsx";
import CustomizerCheckout from "../components/CustomizerCheckout.jsx";
import CustomizerCheckoutSheet from "../components/CustomizerCheckoutSheet.jsx";
import CustomizerDraftMenu from "../components/CustomizerDraftMenu.jsx";
import CustomizerPartTray from "../components/CustomizerPartTray.jsx";
import CustomizerStageTabs from "../components/CustomizerStageTabs.jsx";
import { useCustomizerController } from "../hooks/useCustomizerController.js";
import { useCustomizerNavigationGuard } from "../hooks/useCustomizerNavigationGuard.js";
import { parseCustomBuildDraftId } from "../model/customBuildDraftPresentation.js";
import styles from "./CustomizerPage.module.css";

const COMPACT_PHONE_QUERY = "(max-width: 39.99rem) and (min-height: 34rem)";
const FIXED_DESKTOP_QUERY = "(min-width: 80rem) and (min-height: 37rem)";
const CONTENT_OVERFLOW_TOLERANCE_PX = 1;

export default function CustomizerPage() {
  const location = useLocation();
  const navigate = useNavigate();
  const { user, isSubmitting } = useAuth();
  const locationKey = `${location.pathname}${location.search}${location.hash}`;
  const locationKeyRef = useRef(locationKey);
  locationKeyRef.current = locationKey;
  const draftRouteKeyRef = useRef(null);
  draftRouteKeyRef.current = user?.id == null ? null : `${user.id}:${locationKey}`;
  const pageRef = useRef(null);
  const desktopCheckoutFallbackRef = useRef(null);
  const draftNameInputRef = useRef(null);
  const isDirtyRef = useRef(false);
  const handledDraftLocationRef = useRef(null);
  const previousUrlDraftIdRef = useRef(null);
  const invalidDraftCleanupRef = useRef(false);
  const [hasContentDrivenFlowFallback, setHasContentDrivenFlowFallback] =
    useState(false);
  const [isDraftMenuOpen, setIsDraftMenuOpen] = useState(false);
  const [isNameDialogOpen, setIsNameDialogOpen] = useState(false);
  const [draftName, setDraftName] = useState("");
  const [saveDialogError, setSaveDialogError] = useState("");
  const [leaveAction, setLeaveAction] = useState(null);
  const [openingDraftId, setOpeningDraftId] = useState(null);
  const [lastOpenDraftId, setLastOpenDraftId] = useState(null);
  const [invalidDraftParam, setInvalidDraftParam] = useState(false);
  const { blocker, allowNextNavigation } =
    useCustomizerNavigationGuard(isDirtyRef);

  useLayoutEffect(() => {
    const page = pageRef.current;
    if (!page) return undefined;

    const contentFlowViewports = [
      window.matchMedia(COMPACT_PHONE_QUERY),
      window.matchMedia(FIXED_DESKTOP_QUERY),
    ];
    let flowFallbackLatched = false;
    let pendingFrame = null;
    let resizeObserver = null;
    let contentObserver = null;

    const activateDocumentFlow = () => {
      if (flowFallbackLatched) return;
      flowFallbackLatched = true;
      resizeObserver?.disconnect();
      contentObserver?.disconnect();
      setHasContentDrivenFlowFallback(true);
    };

    const inspectOverflow = () => {
      pendingFrame = null;
      const desktopFixedViewport = contentFlowViewports[1].matches;
      const desktopStageBand = desktopFixedViewport
        ? page.querySelector(`.${styles.tabsSlot}`)
        : null;
      const pageHasOverflow =
        page.scrollHeight > page.clientHeight + CONTENT_OVERFLOW_TOLERANCE_PX;
      const desktopStageBandIsClipped =
        desktopStageBand &&
        desktopStageBand.scrollHeight >
          desktopStageBand.clientHeight + CONTENT_OVERFLOW_TOLERANCE_PX;

      if (
        flowFallbackLatched ||
        !contentFlowViewports.some((viewport) => viewport.matches) ||
        (!pageHasOverflow && !desktopStageBandIsClipped)
      ) {
        return;
      }

      activateDocumentFlow();
    };

    const scheduleOverflowCheck = () => {
      if (flowFallbackLatched || pendingFrame !== null) return;
      pendingFrame = window.requestAnimationFrame(inspectOverflow);
    };

    const observeSubtree = (node) => {
      if (!resizeObserver || !(node instanceof Element)) return;
      resizeObserver.observe(node);
      node.querySelectorAll("*").forEach((element) => {
        resizeObserver.observe(element);
      });
    };

    if (typeof ResizeObserver === "function") {
      resizeObserver = new ResizeObserver(scheduleOverflowCheck);
    }

    contentObserver = new MutationObserver((records) => {
      records.forEach((record) => {
        record.addedNodes.forEach(observeSubtree);
      });
      scheduleOverflowCheck();
    });

    observeSubtree(page);
    contentObserver.observe(page, {
      attributes: true,
      attributeFilter: ["aria-expanded", "class", "hidden", "style"],
      characterData: true,
      childList: true,
      subtree: true,
    });

    window.addEventListener("resize", scheduleOverflowCheck);
    window.visualViewport?.addEventListener("resize", scheduleOverflowCheck);
    contentFlowViewports.forEach((viewport) =>
      viewport.addEventListener("change", scheduleOverflowCheck),
    );
    if (document.fonts?.ready) {
      document.fonts.ready.then(scheduleOverflowCheck);
    }

    inspectOverflow();

    return () => {
      flowFallbackLatched = true;
      if (pendingFrame !== null) {
        window.cancelAnimationFrame(pendingFrame);
      }
      resizeObserver?.disconnect();
      contentObserver?.disconnect();
      window.removeEventListener("resize", scheduleOverflowCheck);
      window.visualViewport?.removeEventListener(
        "resize",
        scheduleOverflowCheck,
      );
      contentFlowViewports.forEach((viewport) =>
        viewport.removeEventListener("change", scheduleOverflowCheck),
      );
    };
  }, []);

  const {
    activeStage,
    authStatus,
    body,
    bodyCode,
    canPurchase,
    canSave,
    catalog,
    catalogErrorMessage,
    compatibilityErrorMessage,
    controlsDisabled,
    estimatedPriceClp,
    serverTotalPriceClp,
    drafts,
    handlePurchase,
    handleRequireLogin,
    handleSave,
    isCheckoutSheetOpen,
    isPurchasing,
    isSaving,
    isOpeningDraft,
    isDirty,
    missingRequiredCategories,
    pageStatusMessage,
    previewLayers,
    purchaseFeedback,
    openCheckoutSheet,
    closeCheckoutSheet,
    reloadCatalog,
    reloadLatest,
    openDraft,
    cancelOpenDraft,
    openDraftError,
    reset,
    clearSelection,
    recoverAssemblyOption,
    assemblyNotice,
    goToNextStage,
    selectPart,
    selectedItems,
    setActiveStage,
    stageModels,
    state,
  } = useCustomizerController({
    draftMenuIsOpen: isDraftMenuOpen,
    beforePurchaseNavigate: allowNextNavigation,
  });
  isDirtyRef.current = isDirty;
  useCatalogFailureToast(
    catalog.status,
    catalogErrorMessage,
    "customizer-catalog-error",
  );
  const hasCompatibilityNotice = state.error?.code === "incompatible_selection";
  const stageLabelsByCategory = new Map(
    stageModels.map((stage) => [stage.category, stage.label]),
  );
  const clearedStageLabels =
    hasCompatibilityNotice && Array.isArray(state.error.categories)
      ? [
          ...new Set(
            state.error.categories.map(
              (category) =>
                stageLabelsByCategory.get(category) || "Etapa de configuración",
            ),
          ),
        ]
      : [];
  const compatibilityNotice = hasCompatibilityNotice
    ? clearedStageLabels.length > 0
      ? `${compatibilityErrorMessage} Etapas retiradas: ${clearedStageLabels.join(", ")}.`
      : compatibilityErrorMessage
    : "";

  const requestedDraftParam = new URLSearchParams(location.search).get("draft");
  const requestedDraftId = parseCustomBuildDraftId(requestedDraftParam);
  const hasDraftRouteMismatch = requestedDraftParam === null
    ? previousUrlDraftIdRef.current !== null && state.draftId !== null
    : requestedDraftId === null ||
      state.draftId !== requestedDraftId ||
      (isOpeningDraft && openingDraftId !== requestedDraftId);
  const canSaveForRoute = canSave && !hasDraftRouteMismatch;
  const canPurchaseForRoute = canPurchase && !hasDraftRouteMismatch;
  const syncDraftUrl = useCallback(
    (buildId, { replace = true } = {}) => {
      const params = new URLSearchParams(location.search);
      if (buildId === null) params.delete("draft");
      else params.set("draft", String(buildId));
      const query = params.toString();
      const nextLocation = {
        pathname: location.pathname,
        search: query ? `?${query}` : "",
        hash: location.hash,
      };
      const currentKey = `${location.pathname}${location.search}${location.hash}`;
      const nextKey = `${nextLocation.pathname}${nextLocation.search}${nextLocation.hash}`;
      if (nextKey === currentKey) return;
      allowNextNavigation(nextLocation, { replace });
      navigate(nextLocation, { replace });
    },
    [allowNextNavigation, location.hash, location.pathname, location.search, navigate],
  );

  const performOpenDraft = useCallback(
    async (buildId, { updateUrl = true, replaceUrl = false } = {}) => {
      const id = parseCustomBuildDraftId(String(buildId));
      if (id === null) return { success: false, reason: "invalid_build_id" };
      const sourceRouteKey = draftRouteKeyRef.current;
      setLastOpenDraftId(id);
      setOpeningDraftId(id);
      const result = await openDraft(id, {
        isRequestCurrent: () => draftRouteKeyRef.current === sourceRouteKey,
      });
      setOpeningDraftId((current) => (current === id ? null : current));
      if (result.success) {
        setIsDraftMenuOpen(false);
        setInvalidDraftParam(false);
        if (updateUrl) syncDraftUrl(id, { replace: replaceUrl });
      }
      return result;
    },
    [openDraft, syncDraftUrl],
  );

  const requestOpenDraft = useCallback(
    (buildId) => {
      const id = parseCustomBuildDraftId(String(buildId));
      if (id === null || isOpeningDraft || isSaving || isPurchasing) return;
      setLastOpenDraftId(id);
      if (state.draftId === id) {
        setIsDraftMenuOpen(false);
        setInvalidDraftParam(false);
        syncDraftUrl(id, { replace: true });
        return;
      }
      if (isDirty) {
        setLeaveAction({ type: "open-draft", buildId: id });
        return;
      }
      void performOpenDraft(id, { updateUrl: true });
    },
    [isDirty, isOpeningDraft, isPurchasing, isSaving, performOpenDraft, state.draftId, syncDraftUrl],
  );

  const startNewGuitar = useCallback(() => {
    reset();
    setIsDraftMenuOpen(false);
    setLastOpenDraftId(null);
    setInvalidDraftParam(false);
    setSaveDialogError("");
    syncDraftUrl(null, { replace: true });
  }, [reset, syncDraftUrl]);

  const requestNewGuitar = useCallback(() => {
    if (isOpeningDraft || isSaving || isPurchasing) return;
    if (isDirty) {
      setLeaveAction({ type: "reset" });
      return;
    }
    startNewGuitar();
  }, [isDirty, isOpeningDraft, isPurchasing, isSaving, startNewGuitar]);

  const cancelLeave = useCallback(() => {
    if (blocker.state === "blocked") blocker.reset();
    setLeaveAction(null);
  }, [blocker]);

  const continueWithoutSaving = useCallback(() => {
    if (blocker.state === "blocked") {
      setLeaveAction(null);
      blocker.proceed();
      return;
    }
    const action = leaveAction;
    setLeaveAction(null);
    if (action?.type === "reset") {
      startNewGuitar();
    } else if (action?.type === "open-draft") {
      void performOpenDraft(action.buildId, { updateUrl: true });
    }
  }, [blocker, leaveAction, performOpenDraft, startNewGuitar]);

  const openSaveDialog = useCallback(() => {
    setDraftName(state.displayName ?? "");
    setSaveDialogError("");
    setIsNameDialogOpen(true);
  }, [state.displayName]);

  const handleHeaderSave = useCallback(() => {
    if (hasDraftRouteMismatch) return;
    if (state.draftId !== null) {
      if (canSave && !isSaving && !isOpeningDraft && !isPurchasing) {
        void handleSave();
      }
      return;
    }
    openSaveDialog();
  }, [canSave, handleSave, hasDraftRouteMismatch, isOpeningDraft, isPurchasing, isSaving, openSaveDialog, state.draftId]);

  const submitSave = useCallback(
    async (event) => {
      event.preventDefault();
      if (!canSaveForRoute || isSaving || isOpeningDraft || isPurchasing) return;
      setSaveDialogError("");
      const sourceLocationKey = locationKeyRef.current;
      const result = await handleSave(draftName.trim());
      if (!result.success) {
        setSaveDialogError(
          presentError(
            result.error,
            "No pudimos guardar este borrador. Inténtalo nuevamente.",
            "customizer",
          ),
        );
        return;
      }
      setIsNameDialogOpen(false);
      if (
        result.build?.buildId &&
        locationKeyRef.current === sourceLocationKey
      ) {
        syncDraftUrl(result.build.buildId, { replace: true });
      }
    },
    [canSaveForRoute, draftName, handleSave, isOpeningDraft, isPurchasing, isSaving, syncDraftUrl],
  );

  const handleInvalidDraftRetry = useCallback(() => {
    const retryId = lastOpenDraftId ?? requestedDraftId;
    if (retryId !== null) requestOpenDraft(retryId);
  }, [lastOpenDraftId, requestOpenDraft, requestedDraftId]);

  const handlePurchaseForRoute = useCallback(() => {
    if (hasDraftRouteMismatch) return;
    return handlePurchase();
  }, [handlePurchase, hasDraftRouteMismatch]);

  useEffect(() => {
    if (
      authStatus !== "authenticated" ||
      user?.id == null ||
      isSubmitting ||
      catalog.status !== "success"
    ) {
      return;
    }

    const routeKey = `${user.id}:${location.pathname}${location.search}${location.hash}`;
    if (isSaving) return;
    if (handledDraftLocationRef.current === routeKey) return;
    handledDraftLocationRef.current = routeKey;

    if (requestedDraftParam === null) {
      if (isOpeningDraft || openingDraftId !== null) {
        cancelOpenDraft();
        setOpeningDraftId(null);
      }
      if (invalidDraftCleanupRef.current) {
        invalidDraftCleanupRef.current = false;
        return;
      }
      setInvalidDraftParam(false);
      const previousDraftId = previousUrlDraftIdRef.current;
      previousUrlDraftIdRef.current = null;
      if (previousDraftId !== null && state.draftId !== null) reset();
      return;
    }

    if (requestedDraftId === null) {
      if (isOpeningDraft || openingDraftId !== null) {
        cancelOpenDraft();
        setOpeningDraftId(null);
      }
      setInvalidDraftParam(true);
      invalidDraftCleanupRef.current = true;
      previousUrlDraftIdRef.current = null;
      syncDraftUrl(null, { replace: true });
      return;
    }

    invalidDraftCleanupRef.current = false;
    setInvalidDraftParam(false);
    previousUrlDraftIdRef.current = requestedDraftId;
    if (state.draftId === requestedDraftId) {
      if (isOpeningDraft && openingDraftId !== requestedDraftId) {
        cancelOpenDraft();
        setOpeningDraftId(null);
      }
      return;
    }

    setLastOpenDraftId(requestedDraftId);
    setOpeningDraftId(requestedDraftId);
    void openDraft(requestedDraftId, {
      isRequestCurrent: () => draftRouteKeyRef.current === routeKey,
    })
      .then((result) => {
        if (
          (result.reason === "opening_draft" || result.reason === "saving") &&
          draftRouteKeyRef.current === routeKey
        ) {
          handledDraftLocationRef.current = null;
        }
        return result;
      })
      .finally(() => {
        setOpeningDraftId((current) =>
          current === requestedDraftId ? null : current,
        );
      });
  }, [
    authStatus,
    catalog.status,
    cancelOpenDraft,
    isSubmitting,
    isOpeningDraft,
    isSaving,
    location.hash,
    location.pathname,
    location.search,
    openDraft,
    openingDraftId,
    requestedDraftId,
    requestedDraftParam,
    reset,
    state.draftId,
    syncDraftUrl,
    user?.id,
  ]);

  const checkoutProps = {
    authStatus,
    body,
    canPurchase: canPurchaseForRoute,
    compatibilityNotice,
    estimatedPriceClp,
    serverTotalPriceClp,
    isPurchasing,
    isSaving,
    missingRequiredCategories,
    onPurchase: handlePurchaseForRoute,
    onReload: reloadLatest,
    onRequireLogin: handleRequireLogin,
    purchaseFeedback,
    selectedItems,
    stageModels,
    state,
  };

  return (
    <div
      ref={pageRef}
      className={styles.page}
      data-customizer-page=""
      data-content-flow-fallback={
        hasContentDrivenFlowFallback ? "true" : undefined
      }
    >
      <AppHeader />
      <main
        id="main-content"
        tabIndex={-1}
        className={styles.main}
        aria-labelledby="customizer-page-title"
        aria-busy={catalog.status === "loading" || isSaving || isOpeningDraft || isPurchasing}
      >
        <header className={styles.intro}>
          <div className={styles.titleBlock}>
            <h1 id="customizer-page-title">Arma tu guitarra</h1>
            <p className={styles.draftContext}>
              {state.displayName?.trim() || body?.name?.trim() || "Nueva configuración"}
            </p>
          </div>
          {authStatus === "authenticated" ? (
            <div className={styles.draftActions}>
              <CustomizerDraftMenu
                isOpen={isDraftMenuOpen}
                drafts={drafts}
                catalog={catalog}
                selectedDraftId={state.draftId}
                openingDraftId={openingDraftId}
                openDraftError={openDraftError}
                disabled={isOpeningDraft || isSaving || isPurchasing}
                onToggle={() => setIsDraftMenuOpen((current) => !current)}
                onClose={() => setIsDraftMenuOpen(false)}
                onNewDraft={requestNewGuitar}
                onOpenDraft={requestOpenDraft}
                onRetryOpenDraft={handleInvalidDraftRetry}
              />
              <button
                type="button"
                className={styles.saveDraftButton}
                disabled={
                  !canSave ||
                  hasDraftRouteMismatch ||
                  isSaving ||
                  isOpeningDraft ||
                  isPurchasing ||
                  (state.draftId !== null && !isDirty)
                }
                aria-busy={isSaving}
                onClick={handleHeaderSave}
              >
                {isSaving
                  ? "Guardando borrador…"
                  : state.draftId
                    ? "Guardar cambios"
                    : "Guardar borrador"}
              </button>
            </div>
          ) : null}
        </header>

        {pageStatusMessage ? (
          <div className="sr-only" role="status" aria-live="polite" aria-atomic="true">
            {pageStatusMessage}
          </div>
        ) : null}

        <div className="sr-only" role="status" aria-live="polite" aria-atomic="true">
          {compatibilityNotice}
        </div>

        {invalidDraftParam ? (
          <InlineAlert variant="warning" className={styles.pageNotice}>
            El identificador del borrador no es válido. Puedes empezar una guitarra nueva.
          </InlineAlert>
        ) : null}

        {openDraftError && !isDraftMenuOpen ? (
          <InlineAlert variant="request" className={styles.pageNotice}>
            <p>{presentError(openDraftError, "No pudimos abrir este borrador.", "customizer")}</p>
            {openDraftError.canRetry ? (
              <button
                type="button"
                className={styles.inlineRetry}
                disabled={Boolean(openingDraftId)}
                onClick={handleInvalidDraftRetry}
              >
                Reintentar
              </button>
            ) : null}
          </InlineAlert>
        ) : null}

        <div className={styles.layout} data-customizer-layout="">
          <div className={styles.tabsSlot} data-customizer-tabs="">
            <CustomizerStageTabs
              stageModels={stageModels}
              activeStage={activeStage}
              disabled={controlsDisabled}
              onStageChange={setActiveStage}
            />
          </div>

          <div className={styles.canvasSlot} data-customizer-canvas="">
            <CustomizerCanvas
              layers={previewLayers}
              status={catalog.status}
              activeStage={activeStage}
              estimatedPriceClp={estimatedPriceClp}
              serverTotalPriceClp={serverTotalPriceClp}
            />
          </div>

          <section
            className={styles.traySlot}
            aria-label="Opciones de configuración de la guitarra"
          >
            <CustomizerPartTray
              stageModels={stageModels}
              activeStage={activeStage}
              bodyCode={bodyCode}
              selections={state.selections}
              catalogStatus={catalog.status}
              onRetryCatalog={reloadCatalog}
              disabled={controlsDisabled}
              onSelectPart={selectPart}
              onRecoverOption={recoverAssemblyOption}
              assemblyNotice={assemblyNotice}
              onClearSelection={clearSelection}
              onNextStage={goToNextStage}
            />
          </section>

          <div className={styles.checkoutTriggerSlot} data-customizer-trigger="">
            <CustomizerCheckoutSheet
              {...checkoutProps}
              fallbackFocusRef={desktopCheckoutFallbackRef}
              isOpen={isCheckoutSheetOpen}
              onOpen={openCheckoutSheet}
              onClose={closeCheckoutSheet}
            />
          </div>

          <div className={styles.checkoutSlot}>
            <CustomizerCheckout
              {...checkoutProps}
              focusBoundaryRef={desktopCheckoutFallbackRef}
              idPrefix="customizer-desktop-checkout"
            />
          </div>
        </div>
      </main>

      <Dialog
        className={styles.nameDialog}
        open={isNameDialogOpen}
        title={state.draftId ? "Guardar cambios" : "Guardar borrador"}
        description="El nombre es opcional."
        initialFocusRef={draftNameInputRef}
        onClose={() => {
          setIsNameDialogOpen(false);
          setSaveDialogError("");
        }}
      >
        <form className={styles.dialogForm} onSubmit={submitSave}>
          <label htmlFor="customizer-draft-name">
            Nombre <span>(opcional)</span>
          </label>
          <input
            ref={draftNameInputRef}
            id="customizer-draft-name"
            type="text"
            autoComplete="off"
            maxLength={200}
            value={draftName}
            disabled={isSaving}
            onChange={(event) => setDraftName(event.target.value)}
          />
          <p className={styles.characterHint}>Hasta 200 caracteres.</p>
          {saveDialogError ? (
            <InlineAlert variant="request">{saveDialogError}</InlineAlert>
          ) : null}
          <div className={styles.dialogActions}>
            <button
              type="button"
              className={styles.cancelButton}
              disabled={isSaving}
              onClick={() => setIsNameDialogOpen(false)}
            >
              Cancelar
            </button>
            <button
              type="submit"
              className={styles.saveDialogButton}
              disabled={!canSaveForRoute || isSaving || isOpeningDraft || isPurchasing}
            >
              {isSaving ? "Guardando…" : state.draftId ? "Guardar cambios" : "Guardar borrador"}
            </button>
          </div>
        </form>
      </Dialog>

      <Dialog
        className={styles.leaveDialog}
        open={blocker.state === "blocked" || Boolean(leaveAction)}
        title="Tienes cambios sin guardar"
        description="Si continúas, perderás los cambios de esta sesión."
        routeKey={`${location.pathname}${location.search}${location.hash}`}
        onClose={cancelLeave}
      >
        <div className={styles.dialogActions}>
          <button
            type="button"
            className={styles.cancelButton}
            onClick={cancelLeave}
          >
            Seguir editando
          </button>
          <button
            type="button"
            className={styles.saveDialogButton}
            onClick={continueWithoutSaving}
          >
            Continuar sin guardar
          </button>
        </div>
      </Dialog>
    </div>
  );
}
