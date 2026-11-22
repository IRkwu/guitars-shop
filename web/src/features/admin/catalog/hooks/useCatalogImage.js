import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
} from "react";
import { useRequestScope } from "../../../../shared/hooks/useRequestScope.js";
import { readMediaCapabilities } from "../api/catalogManagementApi.js";
import {
  CATALOG_IMAGE_MAX_BYTES,
  CATALOG_IMAGE_MIME_TYPES,
} from "../model/catalogFields.js";
import { mapCatalogError } from "../model/catalogMessages.js";

const revokeObjectUrl = (url) => {
  if (typeof URL !== "undefined" && typeof URL.revokeObjectURL === "function") {
    URL.revokeObjectURL(url);
  }
};

export function useCatalogImage({
  enabled = true,
  canRead,
  onUpload,
  onLocalSelectionDiscard = null,
  revision,
  scopeKey,
  busy = false,
  creationRecovery = null,
} = {}) {
  const activeCanRead = enabled && canRead;
  const requestScope = `${scopeKey}:catalog-image:${enabled ? "enabled" : "disabled"}`;
  const { beginRequest, endRequest } = useRequestScope(requestScope);
  const [retryVersion, setRetryVersion] = useState(0);
  const [capabilitySnapshot, setCapabilitySnapshot] = useState(null);
  const [selection, setSelection] = useState({ scopeKey: null, file: null, previewUrl: null });
  const [selectionError, setSelectionError] = useState(null);
  const [uploadingSnapshot, setUploadingSnapshot] = useState({ scopeKey: null, value: false });
  const requestRef = useRef(null);
  const selectionRef = useRef(null);
  const activeScopeRef = useRef(scopeKey);
  const activeTokenRef = useRef("");
  const requestToken = JSON.stringify([requestScope, retryVersion, activeCanRead]);

  useLayoutEffect(() => {
    activeScopeRef.current = scopeKey;
    activeTokenRef.current = requestToken;
    const pendingSelection = selectionRef.current;
    if (pendingSelection && (!activeCanRead || pendingSelection.scopeKey !== scopeKey)) {
      revokeObjectUrl(pendingSelection.previewUrl);
      selectionRef.current = null;
      setSelection({ scopeKey, file: null, previewUrl: null });
      setSelectionError(null);
      setUploadingSnapshot({ scopeKey, value: false });
      onLocalSelectionDiscard?.();
    }
  }, [activeCanRead, onLocalSelectionDiscard, requestToken, scopeKey]);

  useEffect(() => {
    requestRef.current?.abort();
    requestRef.current = null;

    if (!activeCanRead) {
      setCapabilitySnapshot({ requestToken, status: "idle", value: null, error: "" });
      return undefined;
    }

    const request = beginRequest();
    const tokenAtStart = requestToken;
    const isCurrent = () =>
      request.isCurrent() && activeTokenRef.current === tokenAtStart;
    requestRef.current = request.controller;
    setCapabilitySnapshot({ requestToken, status: "loading", value: null, error: "" });

    void readMediaCapabilities({ signal: request.signal })
      .then((value) => {
        if (!isCurrent()) return;
        setCapabilitySnapshot({ requestToken, status: "ready", value, error: "" });
      })
      .catch((error) => {
        if (!isCurrent()) return;
        setCapabilitySnapshot({
          requestToken,
          status: "error",
          value: null,
          error: mapCatalogError(error).message,
        });
      })
      .finally(() => {
        endRequest(request);
        if (requestRef.current === request.controller) requestRef.current = null;
      });

    return () => {
      request.controller.abort();
      endRequest(request);
      if (requestRef.current === request.controller) requestRef.current = null;
    };
  }, [activeCanRead, beginRequest, endRequest, requestToken]);

  useEffect(
    () => () => {
      const pendingSelection = selectionRef.current;
      if (pendingSelection) {
        revokeObjectUrl(pendingSelection.previewUrl);
        selectionRef.current = null;
        onLocalSelectionDiscard?.();
      }
    },
    [onLocalSelectionDiscard]
  );

  const currentSelection =
    activeCanRead && selection.scopeKey === scopeKey ? selection : null;
  const selectedFile = currentSelection?.file ?? null;
  const localPreviewUrl = currentSelection?.previewUrl ?? null;
  const hasLocalFile = selectedFile !== null;
  const isUploading =
    uploadingSnapshot.scopeKey === scopeKey && uploadingSnapshot.value;
  const snapshotIsCurrent = capabilitySnapshot?.requestToken === requestToken;
  const capabilitiesStatus = !activeCanRead
    ? "idle"
    : snapshotIsCurrent
      ? capabilitySnapshot.status
      : "loading";
  const capabilities =
    snapshotIsCurrent && capabilitySnapshot.status === "ready"
      ? capabilitySnapshot.value
      : null;
  const capabilitiesError = snapshotIsCurrent ? capabilitySnapshot?.error ?? "" : "";
  const canSelect =
    activeCanRead &&
    revision?.status === "open" &&
    Number.isSafeInteger(revision?.version) &&
    revision.version >= 1 &&
    creationRecovery === null &&
    !busy &&
    !isUploading;

  const clearLocalPreview = useCallback(() => {
    const current = selectionRef.current;
    if (current) revokeObjectUrl(current.previewUrl);
    selectionRef.current = null;
    setSelection({ scopeKey, file: null, previewUrl: null });
    setSelectionError(null);
  }, [scopeKey]);

  const onFileChange = useCallback(
    (event) => {
      const input = event.currentTarget;
      const candidate = input.files?.[0] ?? null;
      input.value = "";
      if (candidate === null) return;
      if (!canSelect) {
        setSelectionError({
          scopeKey,
          message: "Guarda primero los datos del borrador antes de elegir una imagen.",
        });
        return;
      }
      if (
        !CATALOG_IMAGE_MIME_TYPES.includes(candidate.type) ||
        !Number.isSafeInteger(candidate.size) ||
        candidate.size < 1 ||
        candidate.size > CATALOG_IMAGE_MAX_BYTES
      ) {
        setSelectionError({
          scopeKey,
          message: "Elige una imagen JPEG, PNG o WebP de hasta 5 MiB.",
        });
        return;
      }

      let previewUrl;
      try {
        previewUrl = URL.createObjectURL(candidate);
      } catch {
        setSelectionError({
          scopeKey,
          message: "No se pudo crear una vista previa local para este archivo.",
        });
        return;
      }

      const previous = selectionRef.current;
      if (previous) revokeObjectUrl(previous.previewUrl);
      const next = { scopeKey, file: candidate, previewUrl };
      selectionRef.current = next;
      setSelection(next);
      setSelectionError(null);
    },
    [canSelect, scopeKey]
  );

  const upload = useCallback(async () => {
    const selected = selectionRef.current;
    if (
      !selected ||
      selected.scopeKey !== scopeKey ||
      !selected.file ||
      !capabilities?.available ||
      !canSelect ||
      typeof onUpload !== "function"
    ) {
      return false;
    }

    setUploadingSnapshot({ scopeKey, value: true });
    try {
      const succeeded = await onUpload(selected.file);
      if (
        succeeded &&
        activeScopeRef.current === scopeKey &&
        selectionRef.current === selected
      ) {
        clearLocalPreview();
      }
      return succeeded;
    } finally {
      if (activeScopeRef.current === scopeKey) {
        setUploadingSnapshot({ scopeKey, value: false });
      }
    }
  }, [canSelect, capabilities, clearLocalPreview, onUpload, scopeKey]);

  const retryCapabilities = useCallback(() => {
    setRetryVersion((current) => current + 1);
  }, []);

  return {
    capabilities,
    capabilitiesError,
    capabilitiesStatus,
    canSelect,
    canUpload: Boolean(canSelect && hasLocalFile && capabilities?.available && !isUploading),
    clearLocalPreview,
    fileError:
      selectionError?.scopeKey === scopeKey ? selectionError.message : "",
    hasLocalFile,
    localPreviewUrl,
    onFileChange,
    retryCapabilities,
    selectedFile,
    uploading: isUploading,
    upload,
  };
}
