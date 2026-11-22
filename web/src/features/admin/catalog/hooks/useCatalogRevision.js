import { useCallback, useEffect, useLayoutEffect, useMemo, useReducer, useRef, useState } from "react";
import { toast } from "react-toastify";
import { useAuth } from "../../../auth/hooks/useAuth.js";
import { useRequestScope } from "../../../../shared/hooks/useRequestScope.js";
import {
  createRevision,
  discardRevision,
  openRevision,
  publishRevision,
  readResource,
  readRevision,
  rebaseRevision,
  restoreRevision,
  saveRevision,
  uploadRevisionImage,
} from "../api/catalogManagementApi.js";
import {
  assertCatalogCode,
  assertCatalogResourceKind,
  assertCatalogUuid,
  getCatalogFieldDescriptors,
  validateCatalogInput,
} from "../model/catalogFields.js";
import { mapCatalogError } from "../model/catalogMessages.js";
import { mapAssetRead } from "../model/catalogManagementMappers.js";
import { buildCatalogDraftPath } from "../model/catalogQuery.js";
import {
  createCatalogFormReducer,
  createCatalogFormState,
  isCatalogFormDirty,
  validateCatalogDraftSave,
} from "../model/catalogFormState.js";
import { useCatalogImage } from "./useCatalogImage.js";
import { useCatalogGallery } from "./useCatalogGallery.js";
import { galleryEqual, validateGallery } from "../../../../shared/model/guitarGallery.js";

const equalValue = (left, right) => {
  const normalize = (value) => {
    if (Array.isArray(value)) return value.map(normalize);
    if (value && typeof value === "object") {
      return Object.fromEntries(
        Object.keys(value)
          .sort()
          .map((key) => [key, normalize(value[key])])
      );
    }
    return typeof value === "string" && value.trim() === "" ? null : value;
  };
  return JSON.stringify(normalize(left)) === JSON.stringify(normalize(right));
};

const cloneData = (value) => {
  if (Array.isArray(value)) return value.map(cloneData);
  if (value && typeof value === "object") {
    return Object.fromEntries(
      Object.entries(value).map(([key, entry]) => [key, cloneData(entry)])
    );
  }
  return value;
};

const kindMatchesSection = (kind, section) =>
  (section === "guitars" && kind === "guitar") ||
  (section === "components" && (kind === "component" || kind === "body"));

const isFreshCreation = (revision, requestedData) =>
  revision.status === "open" &&
  revision.version === 1 &&
  revision.baselineData === null &&
  revision.publicationResult === null &&
  equalValue(revision.data, requestedData);

const isAmbiguousMutationFailure = (error) =>
  !Number.isInteger(error?.status) || error.status < 400 || error.status >= 500;

const hasExactOpenRevision = (conflict) => {
  const latest = conflict?.latestRevision;
  const opened = conflict?.detail?.openRevision;
  return (
    latest?.status === "open" &&
    opened?.status === "open" &&
    latest.id === opened.id &&
    latest.version === opened.version &&
    latest.resourceKind === opened.resourceKind &&
    latest.code === opened.code
  );
};

const formReducer = (state, action) => {
  const resourceKind =
    action?.type === "LOAD" && action.revision
      ? action.revision.resourceKind
      : state?.revision?.resourceKind ?? action?.resourceKind ?? "guitar";
  return createCatalogFormReducer(resourceKind, {
    initialType: action?.initialType,
  })(state, action);
};

const isLocalRevision = (revision) =>
  revision?.isLocal === true && revision.version === 0;

const mapErrorMessage = (error, resourceKind) =>
  mapCatalogError(error, resourceKind).message;

const isGalleryProposalValidForRevision = (proposal, revision) => {
  if (proposal === null || proposal === undefined) return true;
  if (revision?.resourceKind !== "guitar") return false;
  try {
    validateGallery(proposal);
  } catch {
    return false;
  }
  const currentPhotos = revision.gallery?.photos ?? [];
  const baselinePhotos = revision.baselineGallery?.photos ?? [];
  return proposal.photos.every((photo) => {
    if (photo.id.startsWith("local:")) return false;
    if (photo.assetId === null) {
      return [...currentPhotos, ...baselinePhotos].some(
        (candidate) => candidate.id === photo.id && candidate.imageLink === photo.imageLink
      );
    }
    try {
      const asset = mapAssetRead({
        id: photo.asset?.id,
        revision_id: photo.asset?.revisionId,
        mime_type: photo.asset?.mimeType,
        byte_size: photo.asset?.byteSize,
        width: photo.asset?.width,
        height: photo.asset?.height,
        preview_path: photo.asset?.previewPath,
      });
      if (
        photo.id === `asset:${asset.id}` &&
        photo.assetId === asset.id &&
        photo.imageLink === null &&
        asset.revisionId === revision.id
      ) return true;
    } catch {
      return false;
    }
    return baselinePhotos.some(
      (candidate) =>
        candidate.id === photo.id &&
        candidate.assetId === photo.assetId &&
        candidate.asset?.id === photo.asset?.id &&
        candidate.asset?.revisionId === photo.asset?.revisionId &&
        candidate.asset?.mimeType === photo.asset?.mimeType &&
        candidate.asset?.byteSize === photo.asset?.byteSize &&
        candidate.asset?.width === photo.asset?.width &&
        candidate.asset?.height === photo.asset?.height &&
        candidate.asset?.previewPath === photo.asset?.previewPath
    );
  });
};

export function useCatalogRevision({
  mode,
  section = null,
  resourceKind: requestedKind = null,
  initialType = null,
  code = null,
  revisionId = null,
  query = {},
  navigate,
  currentLocationKey = "",
  allowNextNavigation = null,
  recoveryHandoff = null,
  onPrepareRecoveryHandoff = null,
  onConsumeRecoveryHandoff = null,
} = {}) {
  const { status: authStatus, user, canManageCatalog } = useAuth();
  const accountScope = `${authStatus}:${user?.id ?? "anonymous"}:${user?.role ?? "none"}`;
  const recoveryHandoffRef = useRef(recoveryHandoff);
  const consumedRecoveryHandoffRef = useRef(null);
  recoveryHandoffRef.current = recoveryHandoff;
  const resourceKind = requestedKind ? assertCatalogResourceKind(requestedKind) : null;
  const routeScope = `${mode}:${section ?? "unknown"}:${resourceKind ?? "unknown"}:${code ?? ""}:${revisionId ?? ""}`;
  const scopeKey = `${accountScope}:${routeScope}`;
  const canRead =
    authStatus === "authenticated" &&
    canManageCatalog &&
    user?.id !== null &&
    user?.id !== undefined;
  const { beginRequest, endRequest } = useRequestScope(scopeKey);
  const [formState, dispatch] = useReducer(
    formReducer,
    null,
    () => createCatalogFormState(resourceKind ?? "guitar", { initialType })
  );
  const [loadSnapshot, setLoadSnapshot] = useState({ scopeKey: null, status: "loading" });
  const [retryVersion, setRetryVersion] = useState(0);
  const [action, setAction] = useState({ message: "", error: "" });
  const [focusKey, setFocusKey] = useState(0);
  const [conflict, setConflict] = useState(null);
  const [creationRecovery, setCreationRecovery] = useState(null);
  const [terminalPublication, setTerminalPublication] = useState(null);
  const previousControllerRef = useRef(null);
  const activeScopeRef = useRef(scopeKey);
  const mutationRef = useRef(false);
  const galleryBatchBusyRef = useRef(false);
  const creationAttemptRef = useRef(null);

  useLayoutEffect(() => {
    activeScopeRef.current = scopeKey;
  }, [scopeKey]);

  const startRequest = useCallback(() => {
    previousControllerRef.current?.abort();
    const request = beginRequest();
    previousControllerRef.current = request.controller;
    return {
      ...request,
      isCurrent: () =>
        request.isCurrent() && activeScopeRef.current === scopeKey,
    };
  }, [beginRequest, scopeKey]);

  const navigateInternally = useCallback(
    (destination, options, handoff = null) => {
      if (typeof navigate !== "function") return false;
      if (handoff) onPrepareRecoveryHandoff?.(handoff);
      const clearAllowance = allowNextNavigation?.(destination);
      try {
        const navigation = navigate(destination, options);
        if (
          navigation !== null &&
          navigation !== undefined &&
          typeof navigation.catch === "function"
        ) {
          void navigation.catch(() => {
            clearAllowance?.();
            if (handoff) onConsumeRecoveryHandoff?.(handoff);
          });
        }
        return true;
      } catch (error) {
        clearAllowance?.();
        if (handoff) onConsumeRecoveryHandoff?.(handoff);
        throw error;
      }
    },
    [allowNextNavigation, navigate, onConsumeRecoveryHandoff, onPrepareRecoveryHandoff]
  );

  const navigateToDraft = useCallback(
    (revision, {
      inputs = null,
      gallery = null,
      step = "basics",
      preserveInputs = false,
    } = {}) => {
      const destination = buildCatalogDraftPath(
        revision.resourceKind,
        revision.id,
        query
      );
      const handoff = preserveInputs
        ? {
            accountScope,
            section,
            revisionId: revision.id,
            resourceKind: revision.resourceKind,
            source: currentLocationKey,
            destination,
            inputs: cloneData(inputs),
            gallery:
              revision.resourceKind === "guitar" && gallery !== null
                ? cloneData(gallery)
                : null,
            step,
          }
        : null;
      return navigateInternally(destination, { replace: true }, handoff);
    },
    [accountScope, currentLocationKey, navigateInternally, query, section]
  );

  const endRequestIfCurrent = useCallback(
    (request) => {
      endRequest(request);
      if (previousControllerRef.current === request.controller) {
        previousControllerRef.current = null;
      }
    },
    [endRequest]
  );

  useLayoutEffect(() => {
    dispatch({ type: "RESET_SCOPE", resourceKind: resourceKind ?? "guitar", initialType });
    setConflict(null);
    setCreationRecovery(null);
    setTerminalPublication(null);
    setAction({ message: "", error: "" });
    setLoadSnapshot({ scopeKey: null, status: "loading" });
    creationAttemptRef.current = null;
  }, [scopeKey, resourceKind, initialType]);

  useEffect(() => {
    previousControllerRef.current?.abort();

    if (!canRead) {
      dispatch({ type: "RESET_SCOPE", resourceKind: resourceKind ?? "guitar", initialType });
      setConflict(null);
      setCreationRecovery(null);
      setTerminalPublication(null);
      setAction({ message: "", error: "" });
      setLoadSnapshot({ scopeKey, status: "idle", error: "" });
      return undefined;
    }

    if (mode === "new") {
      if (resourceKind && !kindMatchesSection(resourceKind, section)) {
        setLoadSnapshot({
          scopeKey,
          status: "error",
          error: "El tipo de recurso no corresponde a esta sección del inventario.",
        });
        return undefined;
      }
      dispatch({ type: "LOAD", revision: null, resourceKind, initialType, step: "basics" });
      setLoadSnapshot({ scopeKey, status: "ready", error: "" });
      return undefined;
    }

    let safeCode;
    let safeRevisionId;
    try {
      if (mode === "edit") {
        if (!resourceKind) throw new TypeError("Catalog resource kind is invalid.");
        safeCode = assertCatalogCode(code);
      } else if (mode === "draft") {
        safeRevisionId = assertCatalogUuid(revisionId);
      } else {
        throw new TypeError("Catalog editor route is invalid.");
      }
    } catch (error) {
      setLoadSnapshot({
        scopeKey,
        status: "error",
        error: mapErrorMessage(error, resourceKind),
      });
      return undefined;
    }

    const request = startRequest();
    setLoadSnapshot({ scopeKey, status: "loading", error: "" });
    const loader =
      mode === "edit"
        ? openRevision(resourceKind, safeCode, { signal: request.signal })
        : readRevision(safeRevisionId, { signal: request.signal });

    void loader
      .then((revision) => {
        if (!request.isCurrent()) return;
        const pendingHandoff = recoveryHandoffRef.current;
        const handoffForRequest =
          pendingHandoff &&
          consumedRecoveryHandoffRef.current !== pendingHandoff &&
          pendingHandoff.accountScope === accountScope &&
          pendingHandoff.section === section &&
          pendingHandoff.revisionId === safeRevisionId &&
          pendingHandoff.destination === currentLocationKey;
        if (
          handoffForRequest &&
          (revision.id !== pendingHandoff.revisionId ||
            revision.resourceKind !== pendingHandoff.resourceKind ||
            revision.status !== "open")
        ) {
          const remoteState =
            revision.status === "published"
              ? "publicada"
              : revision.status === "discarded"
                ? "descartada"
                : "no editable";
          setLoadSnapshot({
            scopeKey,
            status: "error",
            error: `El servidor devolvió una revisión ${remoteState} o distinta de la esperada. No se aplicaron ni guardaron tus entradas locales; siguen preservadas solo en memoria para este destino. Reintenta la lectura o vuelve al inventario para abandonarlas.`,
          });
          return;
        }
        if (!kindMatchesSection(revision.resourceKind, section)) {
          throw new TypeError("Catalog revision kind does not match its section.");
        }
        if (resourceKind && revision.resourceKind !== resourceKind) {
          throw new TypeError("Catalog revision kind does not match the route.");
        }
        if (mode === "edit" && revision.code !== safeCode) {
          throw new TypeError("Catalog revision code does not match the route.");
        }
        const canReconcileHandoff =
          handoffForRequest &&
          pendingHandoff.resourceKind === revision.resourceKind &&
          pendingHandoff.revisionId === revision.id &&
          pendingHandoff.inputs !== null &&
          typeof pendingHandoff.inputs === "object" &&
          !Array.isArray(pendingHandoff.inputs) &&
          (pendingHandoff.gallery === undefined ||
            isGalleryProposalValidForRevision(pendingHandoff.gallery, revision));
        if (handoffForRequest && !canReconcileHandoff) {
          setLoadSnapshot({
            scopeKey,
            status: "error",
            error:
              "No se pudo validar el traspaso local. Tus entradas siguen preservadas solo en memoria para este destino; reintenta la lectura o vuelve al inventario para abandonarlas.",
          });
          return;
        }
        if (canReconcileHandoff) {
          dispatch({
            type: "RECONCILE",
            revision,
            inputs: cloneData(pendingHandoff.inputs),
            ...(pendingHandoff.gallery === undefined
              ? {}
              : { gallery: cloneData(pendingHandoff.gallery) }),
            step: pendingHandoff.step ?? "basics",
          });
          consumedRecoveryHandoffRef.current = pendingHandoff;
          onConsumeRecoveryHandoff?.(pendingHandoff);
        } else {
          dispatch({ type: "LOAD", revision, step: "basics" });
        }
        setConflict(null);
        setCreationRecovery(null);
        setTerminalPublication(
          revision.status === "published" ? revision.publicationResult : null
        );
        setLoadSnapshot({ scopeKey, status: "ready", error: "" });
      })
      .catch((error) => {
        if (!request.isCurrent()) return;
        const pendingHandoff = recoveryHandoffRef.current;
        const handoffForRequest =
          pendingHandoff &&
          consumedRecoveryHandoffRef.current !== pendingHandoff &&
          pendingHandoff.accountScope === accountScope &&
          pendingHandoff.section === section &&
          pendingHandoff.revisionId === safeRevisionId &&
          pendingHandoff.destination === currentLocationKey;
        const errorMessage = mapErrorMessage(error, resourceKind);
        setLoadSnapshot({
          scopeKey,
          status: "error",
          error: handoffForRequest
            ? `${errorMessage} Tus entradas locales siguen preservadas solo en memoria para este destino; reintenta la lectura o vuelve al inventario para abandonarlas.`
            : errorMessage,
        });
      })
      .finally(() => endRequestIfCurrent(request));

    return () => {
      request.controller.abort();
      endRequestIfCurrent(request);
    };
  }, [
    canRead,
    accountScope,
    code,
    currentLocationKey,
    endRequestIfCurrent,
    initialType,
    mode,
    resourceKind,
    section,
    retryVersion,
    revisionId,
    scopeKey,
    startRequest,
    onConsumeRecoveryHandoff,
  ]);

  const stateIsCurrent = loadSnapshot.scopeKey === scopeKey && canRead;
  const loadStatus = stateIsCurrent ? loadSnapshot.status : canRead ? "loading" : "idle";
  const state = stateIsCurrent && loadSnapshot.status === "ready" ? formState : null;
  const formIsDirty = state
    ? isCatalogFormDirty(state.revision.resourceKind, state)
    : false;

  const clearNotice = useCallback(() => {
    setAction({ message: "", error: "" });
  }, []);

  const setNotice = useCallback((message) => {
    setAction({ message: "", error: "" });
    if (message) toast.info(message);
  }, []);

  const retryLoad = useCallback(() => {
    setRetryVersion((current) => current + 1);
  }, []);

  const finishMutation = useCallback(
    (request) => {
      mutationRef.current = false;
      endRequestIfCurrent(request);
    },
    [endRequestIfCurrent]
  );

  const addMutationError = useCallback(
    (error, currentState, request) => {
      const kind = currentState.revision.resourceKind;
      if (error?.status === 409 && error?.code === "catalog_identity_conflict") {
        const codeMessage = "Ese código ya está asociado a otro recurso o borrador.";
        dispatch({ type: "FAIL", errors: { code: codeMessage } });
        setAction({ message: "", error: codeMessage });
        setFocusKey((value) => value + 1);
        return Promise.resolve();
      }

      const conflictCodes = new Set([
        "catalog_revision_stale",
        "catalog_live_conflict",
        "catalog_stock_conflict",
      ]);
      if (error?.status !== 409 || !conflictCodes.has(error?.code)) {
        dispatch({ type: "FAIL", error });
        setAction({ message: "", error: mapErrorMessage(error, kind) });
        if (mapCatalogError(error, kind).fields.length > 0) {
          setFocusKey((value) => value + 1);
        }
        return Promise.resolve();
      }

      const readLatest = async () => {
        let latestRevision = null;
        let detail = null;
        const revisionIdValue = currentState.revision.id;
        if (error.code === "catalog_revision_stale") {
          latestRevision = await readRevision(revisionIdValue, {
            signal: request.signal,
          });
          if (
            latestRevision.status === "open" &&
            latestRevision.code !== null &&
            latestRevision.baselineData !== null
          ) {
            detail = await readResource(kind, latestRevision.code, {
              signal: request.signal,
            });
            if (
              detail.openRevision?.id === revisionIdValue &&
              detail.openRevision.status === "open"
            ) {
              latestRevision = detail.openRevision;
            } else {
              detail = null;
            }
          }
        } else {
          const currentCode = currentState.revision.code ?? currentState.inputs.code;
          if (!currentCode) throw new TypeError("A current catalog identity is required.");
          detail = await readResource(kind, currentCode, { signal: request.signal });
          latestRevision = detail.openRevision;
          if (!latestRevision || latestRevision.id !== revisionIdValue) {
            latestRevision = await readRevision(revisionIdValue, {
              signal: request.signal,
            });
          }
        }

        if (!request.isCurrent()) return;
        const mapped = mapCatalogError(error, kind);
        const nextConflict = {
          code: error.code,
          message: mapped.message,
          latestRevision,
          detail,
          fetchError: "",
        };
        setConflict(nextConflict);
        dispatch({
          type: "CONFLICT",
          errors: { message: mapped.message, fields: mapped.fields },
          conflict: nextConflict,
        });
        setAction({ message: "", error: mapped.message });
      };

      return readLatest().catch((readError) => {
        if (!request.isCurrent()) return;
        const mapped = mapCatalogError(error, kind);
        const nextConflict = {
          code: error.code,
          message: mapped.message,
          latestRevision: null,
          detail: null,
          fetchError: mapErrorMessage(readError, kind),
        };
        setConflict(nextConflict);
        dispatch({
          type: "CONFLICT",
          errors: { message: mapped.message, fields: mapped.fields },
          conflict: nextConflict,
        });
        setAction({ message: "", error: mapped.message });
      });
    },
    []
  );

  const runMutation = useCallback(
    async (perform, { successMessage, onSuccess, onError } = {}) => {
      if (
        !state ||
        !canRead ||
        mutationRef.current ||
        galleryBatchBusyRef.current ||
        formState.busy
      ) return false;
      mutationRef.current = true;
      const currentState = state;
      dispatch({ type: "SUBMIT_START" });
      setAction({ message: "", error: "" });
      const request = startRequest();
      try {
        const result = await perform(currentState, request);
        if (!request.isCurrent()) return false;
        const successOutcome = onSuccess
          ? await onSuccess(result, currentState, request)
          : null;
        if (!request.isCurrent()) return false;
        const resolvedSuccessMessage =
          successOutcome?.successMessage ?? successMessage;
        if (successOutcome?.suppressSuccess !== true && resolvedSuccessMessage) {
          setAction({ message: "", error: "" });
          toast.success(resolvedSuccessMessage);
        }
        return true;
      } catch (error) {
        if (!request.isCurrent()) return false;
        if (onError) await onError(error, currentState, request);
        if (!request.isCurrent()) return false;
        await addMutationError(error, currentState, request);
        return false;
      } finally {
        finishMutation(request);
        if (request.isCurrent()) dispatch({ type: "SUBMIT_END" });
      }
    },
    [addMutationError, canRead, finishMutation, formState.busy, startRequest, state]
  );

  const uploadCurrentImage = useCallback(
    (file) => {
      if (
        !state ||
        !canRead ||
        creationRecovery !== null ||
        state.revision.status !== "open" ||
        state.revision.version < 1
      ) {
        return Promise.resolve(false);
      }

      return runMutation(
        (currentState, request) =>
          uploadRevisionImage(
            currentState.revision.id,
            currentState.revision.version,
            file,
            { signal: request.signal }
          ),
        {
          onSuccess: (asset, currentState) => {
            if (asset.revisionId !== currentState.revision.id) {
              throw new TypeError("Catalog image does not match the open revision.");
            }
            dispatch({ type: "SET_ASSET", asset });
            toast.success("Imagen subida; guarda el borrador.");
            return { suppressSuccess: true };
          },
        }
      );
    },
    [canRead, creationRecovery, runMutation, state]
  );

  const setGalleryBatchBusy = useCallback((busy) => {
    galleryBatchBusyRef.current = Boolean(busy);
  }, []);
  const setGallery = useCallback((gallery) => {
    dispatch({ type: "SET_GALLERY", gallery });
  }, []);

  const uploadCurrentGalleryImage = useCallback(async (file, { signal } = {}) => {
    if (
      !state ||
      !canRead ||
      creationRecovery !== null ||
      state.revision.resourceKind !== "guitar" ||
      state.revision.status !== "open" ||
      state.revision.version < 1 ||
      mutationRef.current ||
      (formState.busy && !galleryBatchBusyRef.current)
    ) {
      throw new TypeError("El borrador no está disponible para cargar fotos.");
    }
    mutationRef.current = true;
    dispatch({ type: "SUBMIT_START" });
    const currentRevision = state.revision;
    const request = startRequest();
    const abortRequest = () => request.controller.abort();
    if (signal?.aborted) abortRequest();
    else signal?.addEventListener("abort", abortRequest, { once: true });
    try {
      const asset = await uploadRevisionImage(
        currentRevision.id,
        currentRevision.version,
        file,
        { signal: request.signal }
      );
      if (!request.isCurrent() || signal?.aborted) {
        throw new DOMException("The gallery upload was cancelled.", "AbortError");
      }
      if (asset.revisionId !== currentRevision.id) {
        throw new TypeError("La foto subida no pertenece al borrador activo.");
      }
      return asset;
    } finally {
      signal?.removeEventListener("abort", abortRequest);
      finishMutation(request);
      if (request.isCurrent()) dispatch({ type: "SUBMIT_END" });
    }
  }, [canRead, creationRecovery, finishMutation, formState.busy, startRequest, state]);

  const notifyLocalSelectionDiscarded = useCallback(() => {
    toast.info(
      "La selección local de imagen se descartó al cambiar el acceso o salir del editor. Vuelve a elegirla si aún deseas subirla."
    );
  }, []);

  const galleryMedia = useCatalogGallery({
    enabled:
      state?.revision?.resourceKind === "guitar" &&
      state.revision.galleryAvailable === true,
    canRead,
    revision: state?.revision ?? null,
    gallery: state?.gallery ?? null,
    onChange: setGallery,
    onUpload: uploadCurrentGalleryImage,
    onBatchStateChange: setGalleryBatchBusy,
    scopeKey,
    busy: Boolean(state?.busy || mutationRef.current || galleryBatchBusyRef.current),
    creationRecovery,
  });
  const removeGalleryPhoto = galleryMedia.remove;
  const image = useCatalogImage({
    enabled: Boolean(state && state.revision.resourceKind !== "guitar"),
    canRead,
    creationRecovery,
    onUpload: uploadCurrentImage,
    onLocalSelectionDiscard: notifyLocalSelectionDiscarded,
    revision: state?.revision ?? null,
    scopeKey,
    busy: Boolean(state?.busy || mutationRef.current || galleryBatchBusyRef.current),
  });
  const activeMedia = state?.revision.resourceKind === "guitar" ? galleryMedia : image;
  const hasPendingLocalMedia = activeMedia.hasLocalFile || activeMedia.validating === true;
  const galleryChanged =
    state?.revision.resourceKind === "guitar" &&
    state.revision.galleryAvailable === true &&
    state.gallery !== null &&
    state.savedGallery !== null &&
    !galleryEqual(state.gallery, state.savedGallery);
  const isDirty = formIsDirty || hasPendingLocalMedia;

  const save = useCallback(async () => {
    if (
      !state ||
      creationRecovery ||
      mutationRef.current ||
      galleryBatchBusyRef.current ||
      formState.busy
    ) return false;
    if (hasPendingLocalMedia) {
      setAction({
        message: "",
        error:
          "Las fotos locales no se guardan. Súbelas o descártalas explícitamente antes de guardar.",
      });
      return false;
    }
    const kind = state.revision.resourceKind;
    let normalized;
    try {
      normalized = validateCatalogDraftSave(state);
    } catch (error) {
      dispatch({ type: "FAIL", error });
      setAction({ message: "", error: mapErrorMessage(error, kind) });
      setFocusKey((value) => value + 1);
      return false;
    }

    const local = isLocalRevision(state.revision);
    if (local) {
      const previousAttempt = creationAttemptRef.current;
      if (
        previousAttempt === null ||
        previousAttempt.revisionId !== state.revision.id ||
        previousAttempt.resourceKind !== kind
      ) {
        creationAttemptRef.current = {
          revisionId: state.revision.id,
          resourceKind: kind,
          data: cloneData(normalized),
        };
      }
    }
    const creationAttempt = local ? creationAttemptRef.current : null;
    const creationData = creationAttempt?.data ?? normalized;
    const changedData = local
      ? normalized
      : Object.fromEntries(
          getCatalogFieldDescriptors(kind)
            .filter((descriptor) =>
              !equalValue(normalized[descriptor.key], state.savedInputs[descriptor.key]) &&
              !(kind === "guitar" && galleryChanged && descriptor.key === "imageLink")
            )
            .map((descriptor) => [descriptor.key, normalized[descriptor.key]])
        );
    const assetChanged = state.primaryAsset?.id !== state.savedPrimaryAsset?.id;
    const options = kind === "guitar" && galleryChanged
      ? { gallery: state.gallery }
      : assetChanged
      ? { primaryAssetId: state.primaryAsset?.id ?? null }
      : {};

    let navigateAfterSave = false;
    const saved = await runMutation(
      (currentState, request) =>
        local
          ? createRevision(
              currentState.revision.id,
              kind,
              creationData,
              { signal: request.signal }
            )
          : saveRevision(currentState.revision, changedData, {
              ...options,
              baselineData: currentState.revision.baselineData,
              signal: request.signal,
            }),
      {
        successMessage: "Borrador guardado.",
        onError: (error, currentState) => {
          if (!local || !creationAttempt) return;
          if (!isAmbiguousMutationFailure(error)) {
            if (creationAttemptRef.current === creationAttempt) {
              creationAttemptRef.current = null;
            }
            setCreationRecovery(null);
            return;
          }
          setCreationRecovery({
            phase: "needs-read",
            revisionId: currentState.revision.id,
            resourceKind: kind,
            originalData: creationAttempt.data,
            revision: null,
            error: "",
          });
        },
        onSuccess: (revision) => {
          if (local && !isFreshCreation(revision, creationData)) {
            setCreationRecovery({
              phase: "found",
              revisionId: revision.id,
              resourceKind: revision.resourceKind,
              originalData: creationData,
              revision,
              error: "",
            });
            return { suppressSuccess: true };
          }
          dispatch({
            type: "SAVE_OK",
            revision,
            inputs: revision.data,
            primaryAsset: revision.primaryAsset,
            result: "Borrador guardado.",
          });
          setConflict(null);
          setCreationRecovery(null);
          setTerminalPublication(null);
          if (local && creationAttemptRef.current === creationAttempt) {
            creationAttemptRef.current = null;
          }
          navigateAfterSave = local;
          return null;
        },
      }
    );
    if (
      saved &&
      navigateAfterSave &&
      activeScopeRef.current === scopeKey &&
      typeof navigate === "function"
    ) {
      navigateToDraft(state.revision, { gallery: state.gallery });
    }
    return saved;
  }, [
    creationRecovery,
    formState.busy,
    galleryChanged,
    hasPendingLocalMedia,
    navigate,
    navigateToDraft,
    runMutation,
    scopeKey,
    state,
  ]);

  const closeCreationRecovery = useCallback(() => {
    setCreationRecovery((current) =>
      current ? { ...current, dialogDismissed: true } : null
    );
  }, []);

  const openCreationRecovery = useCallback(() => {
    setCreationRecovery((current) =>
      current ? { ...current, dialogDismissed: false } : null
    );
  }, []);

  const checkCreationRecovery = useCallback(async () => {
    if (
      !state ||
      !canRead ||
      !creationRecovery ||
      mutationRef.current ||
      galleryBatchBusyRef.current ||
      formState.busy ||
      !["needs-read", "missing"].includes(creationRecovery.phase)
    ) {
      return false;
    }
    mutationRef.current = true;
    dispatch({ type: "SUBMIT_START" });
    setCreationRecovery((current) =>
      current ? { ...current, phase: "checking", error: "" } : current
    );
    const request = startRequest();
    try {
      const revision = await readRevision(creationRecovery.revisionId, {
        signal: request.signal,
      });
      if (!request.isCurrent()) return false;
      if (
        revision.resourceKind !== creationRecovery.resourceKind ||
        !kindMatchesSection(revision.resourceKind, section)
      ) {
        throw new TypeError("Recovered catalog revision does not match its route.");
      }
      setCreationRecovery((current) =>
        current
          ? { ...current, phase: "found", revision, error: "", dialogDismissed: false }
          : current
      );
      return true;
    } catch (error) {
      if (!request.isCurrent()) return false;
      if (error?.status === 404) {
        setCreationRecovery((current) =>
          current
            ? { ...current, phase: "missing", revision: null, error: "", dialogDismissed: false }
            : current
        );
      } else {
        setCreationRecovery((current) =>
          current
            ? {
                ...current,
                phase: "needs-read",
                error: mapErrorMessage(error, creationRecovery.resourceKind),
                dialogDismissed: false,
              }
            : current
        );
      }
      return false;
    } finally {
      mutationRef.current = false;
      endRequestIfCurrent(request);
      if (request.isCurrent()) dispatch({ type: "SUBMIT_END" });
    }
  }, [
    canRead,
    creationRecovery,
    endRequestIfCurrent,
    formState.busy,
    section,
    startRequest,
    state,
  ]);

  const retryInitialCreation = useCallback(async () => {
    if (
      !state ||
      !creationRecovery ||
      creationRecovery.phase !== "missing" ||
      !isLocalRevision(state.revision) ||
      mutationRef.current ||
      formState.busy
    ) {
      return false;
    }
    const attempt = creationAttemptRef.current;
    if (
      !attempt ||
      attempt.revisionId !== state.revision.id ||
      attempt.revisionId !== creationRecovery.revisionId ||
      attempt.resourceKind !== state.revision.resourceKind
    ) {
      setCreationRecovery((current) =>
        current
          ? {
              ...current,
              phase: "needs-read",
              error: "No se pudo validar la solicitud inicial. Vuelve a consultar la revisión.",
              dialogDismissed: false,
            }
          : current
      );
      return false;
    }

    let retryTransition = null;
    const retried = await runMutation(
      (currentState, request) =>
        createRevision(
          attempt.revisionId,
          attempt.resourceKind,
          attempt.data,
          { signal: request.signal }
        ),
      {
        successMessage: "Borrador guardado.",
        onError: (error) => {
          if (isAmbiguousMutationFailure(error)) {
            setCreationRecovery((current) =>
              current
                ? { ...current, phase: "needs-read", error: "", dialogDismissed: false }
                : current
            );
          } else {
            if (creationAttemptRef.current === attempt) creationAttemptRef.current = null;
            setCreationRecovery(null);
          }
        },
        onSuccess: (revision, currentState) => {
          if (!isFreshCreation(revision, attempt.data)) {
            setCreationRecovery((current) =>
              current
                ? {
                    ...current,
                    phase: "found",
                    revision,
                    error: "",
                    dialogDismissed: false,
                  }
                : current
            );
            return { suppressSuccess: true };
          }

          const hasLaterLocalEdits = !equalValue(currentState.inputs, revision.data);
          const notice = hasLaterLocalEdits
            ? "Se guardó el primer borrador; tus cambios posteriores siguen sin guardar."
            : "Borrador guardado.";
          dispatch({
            type: "RECONCILE",
            revision,
            inputs: currentState.inputs,
            gallery: currentState.gallery,
            step: currentState.step,
          });
          setCreationRecovery(null);
          setTerminalPublication(null);
          if (creationAttemptRef.current === attempt) creationAttemptRef.current = null;
          retryTransition = {
            revision,
            inputs: currentState.inputs,
            gallery: currentState.gallery,
            step: currentState.step,
          };
          return { successMessage: notice };
        },
      }
    );
    if (
      retried &&
      retryTransition &&
      activeScopeRef.current === scopeKey
    ) {
      navigateToDraft(retryTransition.revision, {
        preserveInputs: true,
        inputs: retryTransition.inputs,
        gallery: retryTransition.gallery,
        step: retryTransition.step,
      });
    }
    return retried;
  }, [
    creationRecovery,
    formState.busy,
    navigateToDraft,
    runMutation,
    scopeKey,
    state,
  ]);

  const useRecoveredRevision = useCallback(() => {
    const revision = creationRecovery?.revision;
    if (
      !canRead ||
      activeScopeRef.current !== scopeKey ||
      !state ||
      !revision ||
      creationRecovery?.phase !== "found" ||
      revision.id !== creationRecovery.revisionId ||
      revision.resourceKind !== creationRecovery.resourceKind ||
      !kindMatchesSection(revision.resourceKind, section)
    ) {
      return false;
    }
    dispatch({ type: "LOAD", revision, step: "basics" });
    setCreationRecovery(null);
    setTerminalPublication(
      revision.status === "published" ? revision.publicationResult : null
    );
    if (creationAttemptRef.current?.revisionId === revision.id) {
      creationAttemptRef.current = null;
    }
    navigateToDraft(revision);
    return true;
  }, [canRead, creationRecovery, navigateToDraft, scopeKey, section, state]);

  const keepLocalWithRecoveredRevision = useCallback(async () => {
    const recovered = creationRecovery?.revision;
    if (
      !canRead ||
      activeScopeRef.current !== scopeKey ||
      !state ||
      !recovered ||
      creationRecovery?.phase !== "found" ||
      recovered.id !== creationRecovery.revisionId ||
      recovered.resourceKind !== creationRecovery.resourceKind ||
      mutationRef.current ||
      galleryBatchBusyRef.current ||
      formState.busy
    ) {
      return false;
    }

    if (recovered.status === "open") {
      const inputs = cloneData(state.inputs);
      const galleryProposal = isGalleryProposalValidForRevision(state.gallery, recovered)
        ? state.gallery
        : recovered.gallery ?? null;
      const adoptedImmutableCode =
        recovered.baselineData !== null && inputs.code !== recovered.data.code;
      if (adoptedImmutableCode) inputs.code = recovered.data.code;
      const hasLocalChanges = !equalValue(inputs, recovered.data);
      const notice = adoptedImmutableCode
        ? "Tus entradas se conservaron sobre el borrador actual; se adoptó su código inmutable."
        : hasLocalChanges
          ? "Tus entradas locales se conservaron sobre el borrador actual y siguen sin guardar."
          : "El borrador actual coincide con tus entradas locales; no quedan cambios por guardar.";
      dispatch({
        type: "RECONCILE",
        revision: recovered,
        inputs,
        gallery: galleryProposal,
        step: state.step,
      });
      setCreationRecovery(null);
      setTerminalPublication(null);
      if (creationAttemptRef.current?.revisionId === recovered.id) {
        creationAttemptRef.current = null;
      }
      toast.info(notice);
      navigateToDraft(recovered, {
        preserveInputs: true,
        inputs,
        gallery: galleryProposal,
        step: state.step,
      });
      return true;
    }

    if (recovered.status !== "discarded" && recovered.status !== "published") {
      return false;
    }

    mutationRef.current = true;
    dispatch({ type: "SUBMIT_START" });
    setCreationRecovery((current) =>
      current ? { ...current, phase: "reconciling", error: "" } : current
    );
    const request = startRequest();
    try {
      const editableRevision =
        recovered.status === "discarded"
          ? await restoreRevision(recovered, { signal: request.signal })
          : await openRevision(recovered.resourceKind, recovered.code, {
              signal: request.signal,
            });
      if (!request.isCurrent()) return false;
      if (
        editableRevision.status !== "open" ||
        editableRevision.resourceKind !== recovered.resourceKind ||
        !kindMatchesSection(editableRevision.resourceKind, section)
      ) {
        throw new TypeError("The recovered catalog revision is not editable.");
      }
      const inputs = cloneData(state.inputs);
      const galleryProposal = isGalleryProposalValidForRevision(state.gallery, editableRevision)
        ? state.gallery
        : editableRevision.gallery ?? null;
      const adoptedImmutableCode =
        editableRevision.baselineData !== null &&
        inputs.code !== editableRevision.data.code;
      if (adoptedImmutableCode) inputs.code = editableRevision.data.code;
      const hasLocalChanges = !equalValue(inputs, editableRevision.data);
      const notice =
        recovered.status === "discarded"
          ? hasLocalChanges
            ? "Se recuperó el borrador y tus entradas locales se conservaron sin guardar."
            : "Se recuperó el borrador y coincide con tus entradas locales."
          : hasLocalChanges
            ? "Se abrió una nueva revisión y tus entradas locales se conservaron sin guardar."
            : "Se abrió una nueva revisión que coincide con tus entradas locales.";
      dispatch({
        type: "RECONCILE",
        revision: editableRevision,
        inputs,
        gallery: galleryProposal,
        step: state.step,
      });
      setCreationRecovery(null);
      setTerminalPublication(null);
      if (creationAttemptRef.current?.revisionId === recovered.id) {
        creationAttemptRef.current = null;
      }
      const recoveryNotice = adoptedImmutableCode
        ? `${notice} Se adoptó el código actual, que ya es inmutable.`
        : notice;
      toast.success(recoveryNotice);
      navigateToDraft(editableRevision, {
        preserveInputs: true,
        inputs,
        gallery: galleryProposal,
        step: state.step,
      });
      return true;
    } catch (error) {
      if (!request.isCurrent()) return false;
      setCreationRecovery((current) =>
        current
          ? {
              ...current,
              phase: "needs-read",
              error: mapErrorMessage(error, recovered.resourceKind),
              dialogDismissed: false,
            }
          : current
      );
      setAction({ message: "", error: mapErrorMessage(error, recovered.resourceKind) });
      return false;
    } finally {
      mutationRef.current = false;
      endRequestIfCurrent(request);
      if (request.isCurrent()) dispatch({ type: "SUBMIT_END" });
    }
  }, [
    creationRecovery,
    canRead,
    endRequestIfCurrent,
    formState.busy,
    navigateToDraft,
    scopeKey,
    section,
    startRequest,
    state,
  ]);

  const publish = useCallback(async () => {
    if (
      !state ||
      mutationRef.current ||
      galleryBatchBusyRef.current ||
      formState.busy
    ) return false;
    if (hasPendingLocalMedia) {
      setAction({
        message: "",
        error:
          "Las fotos locales no se publicarán. Súbelas o descártalas explícitamente antes de publicar.",
      });
      return false;
    }
    if (isLocalRevision(state.revision) || isDirty) {
      toast.info("Guarda el borrador antes de publicar.");
      return false;
    }
    if (state.revision.status !== "open") return false;
    try {
      validateCatalogInput(state.revision.resourceKind, state.savedInputs, {
        mode: "publish",
      });
    } catch (error) {
      dispatch({ type: "FAIL", error });
      setAction({ message: "", error: mapErrorMessage(error, state.revision.resourceKind) });
      setFocusKey((value) => value + 1);
      return false;
    }

    return runMutation(
      (currentState, request) =>
        publishRevision(currentState.revision, { signal: request.signal }),
      {
        successMessage: "El recurso se publicó correctamente.",
        onSuccess: async (publication, currentState, request) => {
          if (
            publication.revisionId !== currentState.revision.id ||
            publication.resourceKind !== currentState.revision.resourceKind
          ) {
            throw new TypeError("Catalog publication does not match the open form.");
          }
          setTerminalPublication(publication);
          try {
            const fetched = await readRevision(publication.revisionId, {
              signal: request.signal,
            });
            if (
              request.isCurrent() &&
              fetched.status === "published" &&
              fetched.id === publication.revisionId &&
              fetched.version === publication.revisionVersion &&
              fetched.resourceKind === publication.resourceKind &&
              fetched.code === publication.code &&
              fetched.publicationResult?.revisionId === publication.revisionId &&
              fetched.publicationResult?.revisionVersion === publication.revisionVersion &&
              fetched.publicationResult?.code === publication.code
            ) {
              dispatch({ type: "LOAD", revision: fetched, step: "basics" });
            }
          // eslint-disable-next-line no-empty
          } catch {
          }
        },
      }
    );
  }, [formState.busy, hasPendingLocalMedia, isDirty, runMutation, state]);

  const removeImage = useCallback(() => {
    if (
      !state ||
      !canRead ||
      mutationRef.current ||
      galleryBatchBusyRef.current ||
      formState.busy ||
      state.revision.status !== "open" ||
      state.revision.version < 1
    ) {
      return false;
    }
    if (state.revision.resourceKind === "guitar") {
      const coverId = state.gallery?.coverId;
      if (!coverId || !removeGalleryPhoto(coverId)) return false;
      setAction({ message: "", error: "" });
      toast.info("La foto de portada se quitará cuando guardes el borrador.");
      return true;
    }
    dispatch({ type: "SET_ASSET", asset: null });
    dispatch({ type: "EDIT", field: "imageLink", value: null });
    setAction({ message: "", error: "" });
    toast.info("La imagen se quitará del catálogo cuando publiques este cambio.");
    return true;
  }, [canRead, formState.busy, removeGalleryPhoto, state]);

  const discard = useCallback(async () => {
    if (!state || isDirty || state.revision.status !== "open") return false;
    return runMutation(
      (currentState, request) =>
        discardRevision(currentState.revision, { signal: request.signal }),
      {
        successMessage: "El borrador quedó descartado y se puede recuperar.",
        onSuccess: (revision) => {
          dispatch({ type: "LOAD", revision, step: "basics" });
          setTerminalPublication(null);
          setConflict(null);
        },
      }
    );
  }, [isDirty, runMutation, state]);

  const restore = useCallback(async () => {
    if (!state || state.revision.status !== "discarded") return false;
    return runMutation(
      (currentState, request) =>
        restoreRevision(currentState.revision, { signal: request.signal }),
      {
        successMessage: "El borrador se recuperó y ya se puede editar.",
        onSuccess: (revision) => {
          dispatch({ type: "LOAD", revision, step: "basics" });
          setConflict(null);
          setTerminalPublication(null);
        },
      }
    );
  }, [runMutation, state]);

  const reloadConflict = useCallback(() => {
    if (!conflict?.latestRevision) return false;
    dispatch({ type: "LOAD", revision: conflict.latestRevision, step: "basics" });
    setConflict(null);
    setAction({ message: "", error: "" });
    toast.success("Se recargó el último borrador guardado.");
    return true;
  }, [conflict]);

  const closeConflict = useCallback(() => {
    setConflict(null);
  }, []);

  const rebaseConflict = useCallback(
    async (resolvedData, { gallery: resolvedGallery } = {}) => {
      if (
        !state ||
        !conflict?.latestRevision ||
        !conflict.detail?.currentLiveToken ||
        !hasExactOpenRevision(conflict) ||
        conflict.latestRevision.id !== state.revision.id ||
        mutationRef.current ||
        galleryBatchBusyRef.current ||
        formState.busy
      ) {
        return false;
      }
      const latestRevision = conflict.latestRevision;
      const kind = latestRevision.resourceKind;
      if (
        kind === "guitar" &&
        (galleryMedia.hasLocalFile ||
          state.gallery?.photos?.some((photo) => photo.id.startsWith("local:")))
      ) {
        setAction({
          message: "",
          error: "Sube o retira las fotos locales antes de resolver el conflicto.",
        });
        return false;
      }
      if (
        kind === "guitar" &&
        latestRevision.galleryAvailable === true &&
        resolvedGallery === undefined
      ) {
        setAction({ message: "", error: "Elige una galería antes de rebasar el borrador." });
        return false;
      }
      const isReviewedCurrentGallery =
        kind === "guitar" &&
        latestRevision.galleryAvailable === true &&
        conflict.detail.galleryAvailable === true &&
        resolvedGallery === conflict.detail.liveGallery;
      try {
        validateCatalogInput(kind, resolvedData, { mode: "draft" });
        if (
          kind === "guitar" &&
          latestRevision.galleryAvailable === true &&
          !isReviewedCurrentGallery &&
          !isGalleryProposalValidForRevision(resolvedGallery, latestRevision)
        ) {
          throw new TypeError("La galería resuelta no coincide con los activos disponibles.");
        }
      } catch (error) {
        dispatch({ type: "FAIL", error });
        setAction({ message: "", error: mapErrorMessage(error, kind) });
        setFocusKey((value) => value + 1);
        return false;
      }

      return runMutation(
        (currentState, request) =>
          rebaseRevision(latestRevision, {
            reviewedLiveToken: conflict.detail.currentLiveToken,
            resolvedData,
            ...(kind === "guitar" && latestRevision.galleryAvailable === true
              ? { gallery: resolvedGallery }
              : {}),
            baselineData: conflict.detail.liveData,
            signal: request.signal,
          }),
        {
          successMessage: "El conflicto se revisó y el borrador quedó actualizado.",
          onSuccess: (revision) => {
            dispatch({ type: "SAVE_OK", revision, inputs: revision.data });
            setConflict(null);
            setTerminalPublication(null);
          },
        }
      );
    },
    [conflict, formState.busy, galleryMedia.hasLocalFile, runMutation, state]
  );

  const pendingPublication = useMemo(() => {
    if (
      terminalPublication !== null ||
      !state?.revision ||
      state.revision.status !== "open"
    ) {
      return false;
    }
    if (state.revision.baselineData === null) return state.revision.version >= 1;
    if (
      state.revision.resourceKind === "guitar" &&
      state.revision.galleryAvailable === true &&
      state.revision.baselineGallery !== null &&
      !galleryEqual(state.revision.gallery, state.revision.baselineGallery)
    ) return true;
    if (state.revision.resourceKind !== "guitar" && state.revision.primaryAsset !== null) {
      return true;
    }
    return isCatalogFormDirty(state.revision.resourceKind, {
      inputs: state.revision.data,
      savedInputs: state.revision.baselineData,
      primaryAsset: state.revision.primaryAsset,
      savedPrimaryAsset: state.revision.primaryAsset,
      gallery: state.revision.gallery,
      savedGallery: state.revision.baselineGallery,
    });
  }, [state, terminalPublication]);

  const loadError =
    loadSnapshot.scopeKey === scopeKey ? loadSnapshot.error ?? "" : "";

  return {
    state,
    canRead,
    loadStatus,
    loadError,
    retryLoad,
    isDirty,
    pendingPublication,
    image,
    activeMedia,
    gallery: galleryMedia,
    removeImage,
    busy: Boolean(state?.busy || mutationRef.current || galleryBatchBusyRef.current),
    actionMessage: action.message,
    actionError: action.error,
    setNotice,
    clearNotice,
    focusKey,
    conflict,
    closeConflict,
    creationRecovery,
    closeCreationRecovery,
    openCreationRecovery,
    checkCreationRecovery,
    retryInitialCreation,
    useRecoveredRevision,
    keepLocalWithRecoveredRevision,
    terminalPublication,
    save,
    publish,
    discard,
    restore,
    reloadConflict,
    rebaseConflict,
    edit: useCallback(
      (field, value, bodyOptions) => {
        dispatch({ type: "EDIT", field, value, bodyOptions });
        setAction({ message: "", error: "" });
      },
      []
    ),
    setStep: useCallback((step) => dispatch({ type: "SET_STEP", step }), []),
  };
}
