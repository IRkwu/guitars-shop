import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useLocation, useNavigate } from "react-router-dom";
import { routes } from "../../../app/routes.js";
import { useAuth } from "../../auth/hooks/useAuth.js";
import { useCart } from "../../cart/hooks/useCart.js";
import { presentError } from "../../../shared/errors/errorPresentation.js";
import {
  isPurchaseConfigurationValid,
  selectBody as selectBodyFromCatalog,
  selectEstimatedPriceClp,
  selectMissingRequiredCategories,
  selectPreviewLayers,
  selectSelectedItems,
  selectStageModels,
} from "../model/customizerSelectors.js";
import { isSaveConfigurationEligible } from "../model/customizerReducer.js";
import { useCustomizerCatalog } from "./useCustomizerCatalog.js";
import { useCustomBuildDraft } from "./useCustomBuildDraft.js";
import { useCustomBuildDrafts } from "./useCustomBuildDrafts.js";

const getReturnLocation = (location) => ({
  pathname: location.pathname,
  search: location.search,
  hash: location.hash,
});

const getPanelId = (stageId) =>
  "customizer-panel-" +
  String(stageId)
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9_-]+/g, "-");

const toRailState = (stageState) => {
  if (stageState === "selected") return "complete";
  if (stageState === "incompatible" || stageState === "not-applicable") {
    return "incompatible";
  }
  return "missing";
};

const chooseSafeStage = (stageModels, currentStage) => {
  const current = stageModels.find((stage) => stage.category === currentStage);
  if (current?.isEnabled) return current.category;

  const incompleteRequired = stageModels.find(
    (stage) =>
      stage.category !== "body" &&
      stage.isEnabled &&
      stage.requirement === "required" &&
      stage.state !== "selected",
  );
  if (incompleteRequired) return incompleteRequired.category;

  const firstApplicable = stageModels.find(
    (stage) => stage.category !== "body" && stage.isEnabled,
  );
  return firstApplicable?.category ?? "body";
};

const hasCartScope = (scope, expectedOwnerId) =>
  scope?.authStatus === "authenticated" &&
  Boolean(expectedOwnerId) &&
  scope.ownerId === expectedOwnerId &&
  scope.cartOwnerId === expectedOwnerId &&
  scope.isCartReady === true &&
  scope.activeCartKey === scope.cartKey;

const isValidBuildId = (value) =>
  Number.isSafeInteger(value) && value > 0;

export function useCustomizerController({
  draftMenuIsOpen = false,
  beforePurchaseNavigate,
} = {}) {
  const location = useLocation();
  const navigate = useNavigate();
  const { status: authStatus, user } = useAuth();
  const ownerId = user?.id ?? null;
  const {
    activeCartKey,
    cartKey,
    cartOwnerId,
    isCartReady,
    upsertCustomBuildToCart,
  } = useCart();
  const catalog = useCustomizerCatalog();
  const drafts = useCustomBuildDrafts({ pageSize: 3, enabled: draftMenuIsOpen });
  const draft = useCustomBuildDraft({
    bodies: catalog.bodies,
    components: catalog.components,
    assemblyOptions: catalog.assemblyOptions,
    catalogReady: catalog.status === "success",
    onSaved: drafts.reload,
  });
  const {
    clearComponent: clearComponentDraft,
    cancelOpenDraft,
    clearOpenDraftError,
    isDirty,
    isOpeningDraft,
    isSaving,
    openDraft,
    openDraftError,
    reloadLatest,
    reset,
    save,
    selectBody: selectBodyDraft,
    selectComponent: selectComponentDraft,
    selectAssemblyPair: selectAssemblyPairDraft,
    serverTotalPriceClp,
    state,
  } = draft;
  const [activeStage, setActiveStage] = useState("body");
  const [assemblyNotice, setAssemblyNotice] = useState("");
  const [isCheckoutSheetOpen, setIsCheckoutSheetOpen] = useState(false);
  const [purchaseFeedback, setPurchaseFeedback] = useState(null);
  const [isPurchasing, setIsPurchasing] = useState(false);
  const authScopeRef = useRef(null);
  const beforePurchaseNavigateRef = useRef(beforePurchaseNavigate);
  beforePurchaseNavigateRef.current = beforePurchaseNavigate;

  authScopeRef.current = {
    activeCartKey,
    authStatus,
    cartKey,
    cartOwnerId,
    isCartReady,
    ownerId,
  };

  const body = useMemo(
    () => selectBodyFromCatalog(state, catalog.bodies),
    [catalog.bodies, state],
  );
  const stageModels = useMemo(
    () =>
      selectStageModels(
        state,
        catalog.bodies,
        catalog.components,
        catalog.stageOrder,
        catalog.assemblyOptions,
      ),
    [catalog.assemblyOptions, catalog.bodies, catalog.components, catalog.stageOrder, state],
  );
  const availableComponents = useMemo(
    () =>
      new Map(
        stageModels
          .filter((stage) => stage.category !== "body")
          .map((stage) => [stage.category, stage.options]),
      ),
    [stageModels],
  );
  const selectedItems = useMemo(
    () => selectSelectedItems(state, catalog.components),
    [catalog.components, state],
  );
  const missingRequiredCategories = useMemo(
    () =>
      selectMissingRequiredCategories(
        state,
        catalog.bodies,
        catalog.components,
      ),
    [catalog.bodies, catalog.components, state],
  );
  const estimatedPriceClp = useMemo(
    () =>
      selectEstimatedPriceClp(
        state,
        catalog.bodies,
        catalog.components,
      ),
    [catalog.bodies, catalog.components, state],
  );
  const previewLayers = useMemo(
    () =>
      selectPreviewLayers(
        state,
        catalog.bodies,
        catalog.components,
        catalog.stageOrder,
      ),
    [catalog.bodies, catalog.components, catalog.stageOrder, state],
  );
  const configurationIsValid = useMemo(
    () =>
      isPurchaseConfigurationValid(
        state,
        catalog.bodies,
        catalog.components,
        catalog.assemblyOptions,
      ),
    [catalog.assemblyOptions, catalog.bodies, catalog.components, state],
  );
  const saveConfigurationIsEligible = isSaveConfigurationEligible({
    state,
    body,
    selectedItems,
    missingRequiredCategories,
    assemblyOptions: catalog.assemblyOptions,
  });
  const canSave = catalog.status === "success" && !isOpeningDraft && !isSaving &&
    saveConfigurationIsEligible;

  useEffect(() => {
    setActiveStage((currentStage) => {
      const nextStage = chooseSafeStage(stageModels, currentStage);
      return nextStage === currentStage ? currentStage : nextStage;
    });
  }, [stageModels]);

  const handleStageChange = useCallback(
    (category) => {
      const target = stageModels.find((stage) => stage.category === category);
      if (!target?.isEnabled) return false;
      setActiveStage(target.category);
      return true;
    },
    [stageModels],
  );

  const selectPart = useCallback(
    (category, code) => {
      const stage = stageModels.find((candidate) => candidate.category === category);
      if (!stage?.isEnabled) return false;
      setAssemblyNotice("");

      if (category === "body") {
        if (code !== null && !stage.options.some((option) => option.code === code && option.stockAvailable > 0)) {
          return false;
        }
        selectBodyDraft(code);
        return true;
      }

      if (code === null) {
        clearComponentDraft(category);
        return true;
      }
      if (
        typeof code !== "string" ||
        !stage.options.some((option) => option.code === code && option.stockAvailable > 0 && !option.blockReason)
      ) {
        return false;
      }

      selectComponentDraft(category, code);
      return true;
    },
    [clearComponentDraft, selectBodyDraft, selectComponentDraft, stageModels],
  );

  const recoverAssemblyOption = useCallback((category, code) => {
    const item = stageModels.find((stage) => stage.category === category)
      ?.options.find((option) => option.code === code);
    const recovery = item?.recovery;
    if (recovery?.type === "stage") {
      setAssemblyNotice("");
      return handleStageChange(recovery.category);
    }
    if (recovery?.type === "pair") {
      const other = catalog.components.find((part) => part.code === recovery.otherCode);
      selectAssemblyPairDraft(category, code, recovery.otherCode);
      setAssemblyNotice(`Montaste ${item.name} con ${other.name}.`);
      return true;
    }
    return false;
  }, [catalog.components, handleStageChange, selectAssemblyPairDraft, stageModels]);

  const clearSelection = useCallback(
    (category) => {
      const stage = stageModels.find((candidate) => candidate.category === category);
      if (!stage?.isEnabled) return false;
      if (category === "body") {
        selectBodyDraft(null);
      } else {
        clearComponentDraft(category);
      }
      return true;
    },
    [clearComponentDraft, selectBodyDraft, stageModels],
  );

  const goToNextStage = useCallback(() => {
    const currentIndex = stageModels.findIndex(
      (stage) => stage.category === activeStage,
    );
    const nextStage = stageModels
      .slice(currentIndex + 1)
      .find((stage) => stage.isEnabled);
    if (!nextStage) return null;
    setActiveStage(nextStage.category);
    return nextStage.category;
  }, [activeStage, stageModels]);

  const stages = useMemo(
    () =>
      stageModels.map((stage) => ({
        id: stage.category,
        isEnabled: stage.isEnabled,
        label: stage.label,
        panelId: getPanelId(stage.category),
        state:
          stage.category === activeStage ? "current" : toRailState(stage.state),
      })),
    [activeStage, stageModels],
  );

  const loginReturnLocation = useMemo(
    () => getReturnLocation(location),
    [location],
  );

  const handleRequireLogin = useCallback(() => {
    navigate(routes.login, { state: { from: loginReturnLocation } });
  }, [loginReturnLocation, navigate]);

  const handleSave = useCallback(async (displayName = undefined) => {
    if (!canSave) return { success: false, reason: "configuration_not_saveable" };
    return save(displayName);
  }, [canSave, save]);

  const handlePurchase = useCallback(async () => {
    const scopeAtStart = authScopeRef.current;
    const expectedOwnerId = scopeAtStart?.ownerId ?? null;
    if (
      catalog.status !== "success" ||
      !configurationIsValid ||
      state.requiresExplicitSave ||
      !hasCartScope(scopeAtStart, expectedOwnerId) ||
      isPurchasing ||
      isSaving ||
      isOpeningDraft
    ) {
      setPurchaseFeedback({
        kind: "error",
        message:
          state.requiresExplicitSave
            ? "Revisa y guarda los cambios del borrador antes de comprar."
            : "Completa una configuración válida y espera a que el carrito esté listo.",
      });
      return { success: false, reason: "purchase_unavailable" };
    }

    setIsPurchasing(true);
    setPurchaseFeedback({
      kind: "progress",
      message: "Guardando la configuración en el servidor…",
    });

    try {
      const result = await save();
      if (!result.success) {
        setPurchaseFeedback({
          kind: "error",
          message: presentError(
            result.error,
            "No se pudo guardar la configuración.",
            "customizer",
          ),
        });
        return result;
      }

      const buildId = result.build?.buildId;
      if (!isValidBuildId(buildId)) {
        setPurchaseFeedback({
          kind: "error",
          message:
            "El servidor devolvió una configuración inválida. El carrito no cambió.",
        });
        return { success: false, reason: "invalid_build_id" };
      }

      if (!hasCartScope(authScopeRef.current, expectedOwnerId)) {
        setPurchaseFeedback({
          kind: "error",
          message:
            "La sesión cambió mientras se guardaba. La configuración no se añadió al carrito.",
        });
        return { success: false, reason: "stale_cart_scope" };
      }

      let inserted = false;
      try {
        inserted = upsertCustomBuildToCart({
          itemType: "custom-build",
          itemCode: String(buildId),
          quantity: 1,
          configuration: { buildId: String(buildId) },
        });
      } catch {
        inserted = false;
      }

      if (!inserted || !hasCartScope(authScopeRef.current, expectedOwnerId)) {
        setPurchaseFeedback({
          kind: "error",
          message:
            "No pudimos actualizar el carrito porque su estado cambió. Revisa el carrito e inténtalo nuevamente.",
        });
        return { success: false, reason: "cart_upsert_failed" };
      }

      setPurchaseFeedback({
        kind: "success",
        message: "Configuración guardada y añadida al carrito.",
      });
      beforePurchaseNavigateRef.current?.(routes.cart);
      navigate(routes.cart);
      return { success: true, build: result.build };
    } finally {
      setIsPurchasing(false);
    }
  }, [
    configurationIsValid,
    catalog.status,
    isSaving,
    isOpeningDraft,
    isPurchasing,
    navigate,
    save,
    state.requiresExplicitSave,
    upsertCustomBuildToCart,
  ]);

  const catalogErrorMessage = presentError(
    catalog.error,
    "No se pudo cargar el catálogo. Inténtalo nuevamente.",
    "customizer_catalog",
  );
  const compatibilityErrorMessage = presentError(
    state.error,
    "Algunas selecciones se quitaron porque no son compatibles con el cuerpo seleccionado.",
    "customizer",
  );
  const currentServerTotalPriceClp =
    authStatus === "authenticated" &&
    state.status === "saved" &&
    isValidBuildId(state.draftId) &&
    isValidBuildId(state.revision) &&
    Number.isSafeInteger(serverTotalPriceClp) &&
    serverTotalPriceClp >= 0
      ? serverTotalPriceClp
      : null;
  const controlsDisabled =
    catalog.status !== "success" || isSaving || isOpeningDraft || isPurchasing;
  const pageStatusMessage =
    catalog.status === "loading"
      ? "Cargando datos del catálogo…"
      : isSaving
        ? "Guardando la configuración…"
        : isOpeningDraft
          ? "Abriendo el borrador…"
          : isPurchasing
            ? "Añadiendo la configuración al carrito…"
            : "";
  const openCheckoutSheet = useCallback(() => setIsCheckoutSheetOpen(true), []);
  const closeCheckoutSheet = useCallback(() => setIsCheckoutSheetOpen(false), []);
  const toggleCheckoutSheet = useCallback(
    () => setIsCheckoutSheetOpen((isOpen) => !isOpen),
    [],
  );

  return {
    catalog,
    drafts,
    authStatus,
    state,
    body,
    bodyCode: state.bodyCode,
    selectedItems,
    availableComponents,
    stageModels,
    stages,
    activeStage,
    activePanel: activeStage,
    setActiveStage: handleStageChange,
    handleStageChange,
    selectPart,
    clearSelection,
    recoverAssemblyOption,
    assemblyNotice,
    goToNextStage,
    isCheckoutSheetOpen,
    openCheckoutSheet,
    closeCheckoutSheet,
    toggleCheckoutSheet,
    estimatedPriceClp,
    serverTotalPriceClp: currentServerTotalPriceClp,
    missingRequiredCategories,
    previewLayers,
    canSave,
    isDirty,
    configurationIsValid,
    canPurchase: configurationIsValid && !state.requiresExplicitSave,
    controlsDisabled,
    isSaving,
    isOpeningDraft,
    openDraft,
    cancelOpenDraft,
    openDraftError,
    clearOpenDraftError,
    reset,
    isPurchasing,
    purchaseFeedback,
    loginReturnLocation,
    handleRequireLogin,
    handleSave,
    handlePurchase,
    reloadCatalog: catalog.reload,
    reloadLatest,
    catalogErrorMessage,
    compatibilityErrorMessage,
    pageStatusMessage,
  };
}
