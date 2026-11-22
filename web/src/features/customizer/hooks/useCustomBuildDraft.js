import { useCallback, useEffect, useLayoutEffect, useReducer, useRef, useState } from "react";
import { useAuth } from "../../auth/hooks/useAuth.js";
import {
  createCustomBuild,
  getCustomBuild,
  updateCustomBuild,
} from "../api/customizerApi.js";
import {
  readAnonymousCustomizerConfiguration,
  removeAnonymousCustomizerConfiguration,
  writeAnonymousCustomizerConfiguration,
} from "../model/customizerStorage.js";
import {
  customizerReducer,
  isCustomizerDirty,
  initialCustomizerState,
} from "../model/customizerReducer.js";

const normalizeError = (error, fallbackMessage) => {
  const status = Number.isSafeInteger(error?.status) ? error.status : 0;
  const code = typeof error?.code === "string" ? error.code : "application_error";
  const canReload = code === "stale_custom_build";
  return {
    code,
    status,
    message:
      typeof error?.message === "string" && error.message
        ? error.message
        : fallbackMessage,
    canReload,
  };
};

const isAbortError = (error) =>
  error?.name === "AbortError" || error?.code === "abort_error";

const createScopeKey = (status, ownerId, isSubmitting) =>
  `${status}:${ownerId ?? "anonymous"}:${isSubmitting ? "submitting" : "ready"}`;

const sameScope = (left, right) =>
  Boolean(left) &&
  Boolean(right) &&
  left.scopeKey === right.scopeKey &&
  left.ownerId === right.ownerId &&
  left.authStatus === right.authStatus &&
  left.isSubmitting === right.isSubmitting;

export const isCurrentDraftRequest = (capturedScope, currentScope, signal) =>
  !signal?.aborted && sameScope(capturedScope, currentScope);

const getServerTotal = (build) =>
  Number.isSafeInteger(build?.totalPriceClp) && build.totalPriceClp >= 0
    ? build.totalPriceClp
    : null;

const isPositiveInteger = (value) => Number.isSafeInteger(value) && value > 0;

export function useCustomBuildDraft({
  bodies = [],
  components = [],
  assemblyOptions,
  catalogReady = false,
  onSaved,
} = {}) {
  const { status: authStatus, user, isSubmitting } = useAuth();
  const ownerId = user?.id ?? null;
  const scopeKey = createScopeKey(authStatus, ownerId, isSubmitting);
  const currentScope = { scopeKey, ownerId, authStatus, isSubmitting };
  const [state, dispatch] = useReducer(customizerReducer, initialCustomizerState);
  const [isStorageHydrated, setIsStorageHydrated] = useState(false);
  const [serverTotalPriceClp, setServerTotalPriceClp] = useState(null);
  const [isOpeningDraft, setIsOpeningDraft] = useState(false);
  const [openDraftError, setOpenDraftError] = useState(null);
  const operationRef = useRef(0);
  const controllerRef = useRef(null);
  const saveLockRef = useRef(false);
  const stateRef = useRef(state);
  const scopeRef = useRef(currentScope);
  const catalogRef = useRef(null);
  const onSavedRef = useRef(null);
  const privateDraftScopeRef = useRef(null);
  const lastRenderedScopeKeyRef = useRef(scopeKey);
  const lastRenderedScopeRef = useRef(currentScope);
  const scopeResetPendingRef = useRef(false);
  const preserveConfigurationRef = useRef(false);
  const pendingScopeIdentityRef = useRef({ ownerId, authStatus });
  const mountedRef = useRef(true);
  const skipPersistRef = useRef(false);
  const openingRef = useRef(false);
  catalogRef.current = { bodies, components, assemblyOptions, catalogReady };
  onSavedRef.current = onSaved;

  if (lastRenderedScopeKeyRef.current !== scopeKey) {
    if (!scopeResetPendingRef.current) {
      const previousScope = lastRenderedScopeRef.current;
      preserveConfigurationRef.current =
        (previousScope.authStatus === authStatus && previousScope.ownerId === ownerId) ||
        (previousScope.authStatus !== "authenticated" &&
          !previousScope.ownerId &&
          authStatus === "authenticated" &&
          Boolean(ownerId));
      pendingScopeIdentityRef.current = { ownerId, authStatus };
    } else if (
      pendingScopeIdentityRef.current.ownerId !== ownerId ||
      pendingScopeIdentityRef.current.authStatus !== authStatus
    ) {
      preserveConfigurationRef.current = false;
      pendingScopeIdentityRef.current = { ownerId, authStatus };
    }
    lastRenderedScopeKeyRef.current = scopeKey;
    lastRenderedScopeRef.current = currentScope;
    scopeResetPendingRef.current = true;
    privateDraftScopeRef.current = null;
  }
  scopeRef.current = currentScope;

  const privateDraftMatchesCurrentScope = sameScope(
    privateDraftScopeRef.current,
    currentScope
  );
  const shouldClearConfiguration =
    scopeResetPendingRef.current && !preserveConfigurationRef.current;
  const shouldMaskPrivateState =
    scopeResetPendingRef.current ||
    ((state.draftId !== null || state.revision !== null || state.displayName !== null ||
      state.serverSnapshot !== null) && !privateDraftMatchesCurrentScope);
  const scopedState = shouldMaskPrivateState
    ? {
        ...state,
        bodyCode: shouldClearConfiguration ? null : state.bodyCode,
        selections: shouldClearConfiguration ? Object.freeze({}) : state.selections,
        displayName: null,
        draftId: null,
        revision: null,
        status: "idle",
        error: null,
        serverSnapshot: null,
        affectedCategories: Object.freeze([]),
        requiresExplicitSave: false,
      }
    : state;
  stateRef.current = scopedState;

  useLayoutEffect(() => {
    if (authStatus === "authenticated") {
      removeAnonymousCustomizerConfiguration();
    } else {
      const storedConfiguration = readAnonymousCustomizerConfiguration();
      if (storedConfiguration) {
        dispatch({ type: "hydrate-config", ...storedConfiguration });
      }
    }
    setIsStorageHydrated(true);
  }, [authStatus]);

  useLayoutEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
      operationRef.current += 1;
      controllerRef.current?.abort();
      controllerRef.current = null;
      privateDraftScopeRef.current = null;
    };
  }, []);

  useLayoutEffect(() => {
    if (!mountedRef.current || !scopeResetPendingRef.current) return;
    operationRef.current += 1;
    controllerRef.current?.abort();
    controllerRef.current = null;
    privateDraftScopeRef.current = null;
    openingRef.current = false;
    setIsOpeningDraft(false);
    setOpenDraftError(null);
    if (!preserveConfigurationRef.current) {
      removeAnonymousCustomizerConfiguration();
    }
    dispatch({
      type: "scope-reset",
      preserveConfiguration: preserveConfigurationRef.current,
    });
    setServerTotalPriceClp(null);
    scopeResetPendingRef.current = false;
    preserveConfigurationRef.current = false;
    pendingScopeIdentityRef.current = { ownerId, authStatus };
  }, [authStatus, ownerId, scopeKey]);

  useEffect(() => {
    if (!isStorageHydrated || !mountedRef.current) return;
    if (skipPersistRef.current) {
      skipPersistRef.current = false;
      return;
    }
    if (scopeResetPendingRef.current) return;
    if (
      authStatus === "authenticated" ||
      scopedState.draftId ||
      scopedState.revision ||
      scopedState.displayName !== null
    ) {
      return;
    }

    if (!scopedState.bodyCode && Object.keys(scopedState.selections).length === 0) {
      removeAnonymousCustomizerConfiguration();
      return;
    }

    writeAnonymousCustomizerConfiguration({
      bodyCode: scopedState.bodyCode,
      selections: scopedState.selections,
    });
  }, [
    authStatus,
    isStorageHydrated,
    scopedState.bodyCode,
    scopedState.draftId,
    scopedState.displayName,
    scopedState.revision,
    scopedState.selections,
  ]);

  const selectBody = useCallback(
    (bodyCode) => {
      if (!mountedRef.current || openingRef.current) return;
      setServerTotalPriceClp(null);
      dispatch({ type: "set-body", bodyCode, bodies, components, assemblyOptions });
    },
    [assemblyOptions, bodies, components]
  );

  const selectComponent = useCallback((category, componentCode) => {
    if (!mountedRef.current || openingRef.current) return;
    setServerTotalPriceClp(null);
    dispatch({ type: "set-selection", category, componentCode, assemblyOptions });
  }, [assemblyOptions]);

  const selectAssemblyPair = useCallback((category, componentCode, otherCode) => {
    if (!mountedRef.current || openingRef.current) return;
    setServerTotalPriceClp(null);
    dispatch({ type: "set-assembly-pair", category, componentCode, otherCode, assemblyOptions, components });
  }, [assemblyOptions, components]);

  const clearComponent = useCallback((category) => {
    if (!mountedRef.current || openingRef.current) return;
    setServerTotalPriceClp(null);
    dispatch({ type: "clear-selection", category });
  }, []);

  const reset = useCallback(() => {
    if (!mountedRef.current) return;
    operationRef.current += 1;
    controllerRef.current?.abort();
    controllerRef.current = null;
    privateDraftScopeRef.current = null;
    openingRef.current = false;
    setIsOpeningDraft(false);
    setOpenDraftError(null);
    skipPersistRef.current = true;
    setServerTotalPriceClp(null);
    removeAnonymousCustomizerConfiguration();
    dispatch({ type: "reset" });
  }, []);

  const clearOpenDraftError = useCallback(() => {
    setOpenDraftError(null);
  }, []);

  const cancelOpenDraft = useCallback(() => {
    if (!mountedRef.current || !openingRef.current) return false;
    operationRef.current += 1;
    controllerRef.current?.abort();
    controllerRef.current = null;
    openingRef.current = false;
    setIsOpeningDraft(false);
    setOpenDraftError(null);
    return true;
  }, []);

  const save = useCallback(async (displayName = undefined) => {
    if (!mountedRef.current) return { success: false, reason: "unmounted" };
    if (saveLockRef.current) return { success: false, reason: "saving" };
    if (openingRef.current) return { success: false, reason: "opening_draft" };

    const current = stateRef.current;
    const capturedScope = scopeRef.current;
    const isCurrentScope = () =>
      mountedRef.current && isCurrentDraftRequest(capturedScope, scopeRef.current);

    if (
      capturedScope.authStatus !== "authenticated" ||
      capturedScope.isSubmitting ||
      !capturedScope.ownerId
    ) {
      const error = normalizeError(
        { code: "authentication_required", status: 401 },
        "Authentication is required to save a custom build."
      );
      if (isCurrentScope()) dispatch({ type: "save-error", error });
      return { success: false, error };
    }
    if (!current.bodyCode) {
      const error = normalizeError(
        { code: "body_required" },
        "A body is required before saving a custom build."
      );
      if (isCurrentScope()) dispatch({ type: "save-error", error });
      return { success: false, error };
    }
    if (current.draftId && !isPositiveInteger(current.revision)) {
      const error = normalizeError(
        { code: "invalid_custom_build_revision" },
        "The custom build cannot be updated without its current revision."
      );
      if (isCurrentScope()) dispatch({ type: "save-error", error });
      return { success: false, error };
    }
    if (current.status === "saving") return { success: false, reason: "saving" };

    saveLockRef.current = true;
    const requestDisplayName = displayName === undefined
      ? current.displayName
      : displayName;
    if (displayName !== undefined) {
      dispatch({ type: "set-display-name", displayName });
    }

    const operationId = operationRef.current + 1;
    operationRef.current = operationId;
    controllerRef.current?.abort();
    const controller = new AbortController();
    controllerRef.current = controller;
    setServerTotalPriceClp(null);
    dispatch({ type: "save-start" });

    const isCurrentOperation = () =>
      operationRef.current === operationId &&
      controllerRef.current === controller &&
      mountedRef.current &&
      isCurrentDraftRequest(capturedScope, scopeRef.current, controller.signal);

    try {
      const build = current.draftId
        ? await updateCustomBuild({
            buildId: current.draftId,
            bodyCode: current.bodyCode,
            selections: current.selections,
            displayName: requestDisplayName,
            revision: current.revision,
            signal: controller.signal,
          })
        : await createCustomBuild({
            bodyCode: current.bodyCode,
            selections: current.selections,
            displayName: requestDisplayName,
            signal: controller.signal,
          });

      if (!isCurrentOperation()) return { success: false, reason: "stale_operation" };
      if (
        build.status !== "draft" ||
        (current.draftId && build.buildId !== current.draftId)
      ) {
        throw new Error("The server returned an unexpected custom-build result.");
      }
      privateDraftScopeRef.current = capturedScope;
      setServerTotalPriceClp(getServerTotal(build));
      dispatch({ type: "save-success", build });
      removeAnonymousCustomizerConfiguration();
      try {
        onSavedRef.current?.();
      // eslint-disable-next-line no-empty
      } catch {
      }
      return {
        success: true,
        build,
        totalPriceClp: getServerTotal(build),
      };
    } catch (rawError) {
      if (!isCurrentOperation() || isAbortError(rawError)) {
        return { success: false, reason: "aborted" };
      }
      const error = normalizeError(rawError, "The custom build could not be saved.");
      dispatch({ type: "save-error", error });
      return { success: false, error };
    } finally {
      saveLockRef.current = false;
      if (controllerRef.current === controller) controllerRef.current = null;
    }
  }, []);

  const openDraft = useCallback(async (buildId, { isRequestCurrent } = {}) => {
    if (!mountedRef.current) return { success: false, reason: "unmounted" };
    if (saveLockRef.current || stateRef.current.status === "saving") {
      return { success: false, reason: "saving" };
    }

    const requestedBuildId = Number(buildId);
    if (!isPositiveInteger(requestedBuildId)) {
      const error = { code: "invalid_custom_build_id", status: 0, message: "El borrador solicitado no es válido.", canRetry: true };
      setOpenDraftError(error);
      return { success: false, error };
    }

    const capturedScope = scopeRef.current;
    if (
      capturedScope.authStatus !== "authenticated" ||
      capturedScope.isSubmitting ||
      !capturedScope.ownerId
    ) {
      return { success: false, reason: "session_not_ready" };
    }
    const catalog = catalogRef.current;
    if (!catalog.catalogReady) return { success: false, reason: "catalog_not_ready" };

    const operationId = operationRef.current + 1;
    operationRef.current = operationId;
    controllerRef.current?.abort();
    const controller = new AbortController();
    controllerRef.current = controller;
    openingRef.current = true;
    setIsOpeningDraft(true);
    setOpenDraftError(null);

    const isCurrentOperation = () =>
      operationRef.current === operationId &&
      controllerRef.current === controller &&
      mountedRef.current &&
      (typeof isRequestCurrent !== "function" || isRequestCurrent()) &&
      isCurrentDraftRequest(capturedScope, scopeRef.current, controller.signal);

    try {
      const build = await getCustomBuild(requestedBuildId, controller.signal);
      if (!isCurrentOperation()) return { success: false, reason: "stale_operation" };
      if (build.buildId !== requestedBuildId) {
        throw Object.assign(new Error("El servidor devolvió otro borrador."), {
          code: "custom_build_id_mismatch",
        });
      }
      if (build.status !== "draft") {
        throw Object.assign(new Error("Esta configuración ya no está disponible como borrador."), {
          code: "custom_build_not_draft",
        });
      }
      if (!catalog.bodies.some((body) => body.code === build.bodyCode && body.stockAvailable > 0)) {
        throw Object.assign(new Error("El cuerpo de este borrador ya no está disponible"), {
          code: "custom_build_body_unavailable",
        });
      }

      const current = stateRef.current;
      const action = {
        type: "hydrate-draft",
        build,
        bodies: catalog.bodies,
        components: catalog.components,
        assemblyOptions: catalog.assemblyOptions,
      };
      const hydratedState = customizerReducer(current, action);
      dispatch(action);
      privateDraftScopeRef.current = capturedScope;
      setServerTotalPriceClp(
        hydratedState.requiresExplicitSave ? null : getServerTotal(build),
      );
      setOpenDraftError(null);
      return {
        success: true,
        build,
        affectedCategories: hydratedState.affectedCategories,
        requiresExplicitSave: hydratedState.requiresExplicitSave,
        isDirty: isCustomizerDirty(hydratedState),
      };
    } catch (rawError) {
      if (!isCurrentOperation() || isAbortError(rawError)) {
        return { success: false, reason: "aborted" };
      }
      const error = {
        ...normalizeError(rawError, "No se pudo abrir este borrador."),
        canRetry: true,
      };
      setOpenDraftError(error);
      return { success: false, error };
    } finally {
      if (controllerRef.current === controller) {
        controllerRef.current = null;
        openingRef.current = false;
        setIsOpeningDraft(false);
      }
    }
  }, []);

  const reloadLatest = useCallback(async () => {
    if (!mountedRef.current) return { success: false, reason: "unmounted" };
    if (saveLockRef.current || openingRef.current) {
      return { success: false, reason: saveLockRef.current ? "saving" : "opening_draft" };
    }

    const current = stateRef.current;
    const capturedScope = scopeRef.current;
    const catalog = catalogRef.current;
    if (
      !current.draftId ||
      capturedScope.authStatus !== "authenticated" ||
      capturedScope.isSubmitting ||
      !capturedScope.ownerId
    ) {
      return { success: false, reason: "draft_reload_unavailable" };
    }
    if (!catalog.catalogReady) return { success: false, reason: "catalog_not_ready" };

    const operationId = operationRef.current + 1;
    operationRef.current = operationId;
    controllerRef.current?.abort();
    const controller = new AbortController();
    controllerRef.current = controller;
    setServerTotalPriceClp(null);
    const isCurrentOperation = () =>
      operationRef.current === operationId &&
      controllerRef.current === controller &&
      mountedRef.current &&
      isCurrentDraftRequest(capturedScope, scopeRef.current, controller.signal);

    try {
      const build = await getCustomBuild(current.draftId, controller.signal);
      if (!isCurrentOperation()) return { success: false, reason: "stale_operation" };
      if (build.buildId !== current.draftId || build.status !== "draft") {
        throw new Error("The latest custom build is no longer an editable draft.");
      }
      if (!catalog.bodies.some((body) => body.code === build.bodyCode && body.stockAvailable > 0)) {
        throw new Error("El cuerpo de este borrador ya no está disponible");
      }

      const action = {
        type: "hydrate-draft",
        build,
        bodies: catalog.bodies,
        components: catalog.components,
        assemblyOptions: catalog.assemblyOptions,
      };
      const hydratedState = customizerReducer(current, action);
      privateDraftScopeRef.current = capturedScope;
      dispatch(action);
      setServerTotalPriceClp(
        hydratedState.requiresExplicitSave ? null : getServerTotal(build),
      );
      return {
        success: true,
        build,
        affectedCategories: hydratedState.affectedCategories,
        requiresExplicitSave: hydratedState.requiresExplicitSave,
        isDirty: isCustomizerDirty(hydratedState),
        totalPriceClp: hydratedState.requiresExplicitSave ? null : getServerTotal(build),
      };
    } catch (rawError) {
      if (!isCurrentOperation() || isAbortError(rawError)) {
        return { success: false, reason: "aborted" };
      }
      const error = normalizeError(
        rawError,
        "The latest custom build could not be loaded."
      );
      dispatch({ type: "reload-error", error });
      return { success: false, error };
    } finally {
      if (controllerRef.current === controller) controllerRef.current = null;
    }
  }, []);

  return {
    state: scopedState,
    selectBody,
    selectComponent,
    selectAssemblyPair,
    clearComponent,
    reset,
    save,
    openDraft,
    cancelOpenDraft,
    openDraftError,
    clearOpenDraftError,
    isOpeningDraft,
    isDirty: isCustomizerDirty(scopedState),
    reloadLatest,
    isSaving: scopedState.status === "saving",
    serverTotalPriceClp,
  };
}
