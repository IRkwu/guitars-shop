import { useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";
import { toast } from "react-toastify";
import { useRequestScope } from "../../../../shared/hooks/useRequestScope.js";
import {
  GUITAR_GALLERY_MAX_PHOTOS,
  moveGalleryPhoto,
  removeGalleryPhoto,
  selectGalleryCover,
  validateGallery,
} from "../../../../shared/model/guitarGallery.js";
import { readMediaCapabilities } from "../api/catalogManagementApi.js";
import { mapCatalogError } from "../model/catalogMessages.js";
import { uploadGalleryQueue, validateGalleryFiles } from "../model/galleryUploadQueue.js";

const revokeObjectUrl = (url) => {
  if (typeof URL !== "undefined" && typeof URL.revokeObjectURL === "function") {
    URL.revokeObjectURL(url);
  }
};

const createLocalId = () => {
  const uuid = globalThis.crypto?.randomUUID;
  if (typeof uuid !== "function") throw new TypeError("Secure UUID generation is unavailable.");
  return `local:${uuid.call(globalThis.crypto)}`;
};

const mapFileError = (reason) => {
  if (reason === "dimensions") return "La imagen excede las dimensiones o píxeles permitidos.";
  if (reason === "decode") return "No se pudo decodificar uno de los archivos seleccionados.";
  return "Elige imágenes JPEG, PNG o WebP de hasta 5 MiB.";
};

export function useCatalogGallery({
  enabled = true,
  canRead,
  revision,
  gallery,
  onChange,
  onUpload,
  scopeKey,
  busy = false,
  creationRecovery = null,
  onBatchStateChange = null,
} = {}) {
  const scopeToken = JSON.stringify([
    enabled,
    Boolean(canRead),
    scopeKey ?? "",
    revision?.resourceKind ?? "",
    revision?.id ?? "",
    revision?.version ?? null,
    Boolean(creationRecovery),
  ]);
  const { beginRequest, endRequest } = useRequestScope(`catalog-gallery:${scopeToken}`);
  const [retryVersion, setRetryVersion] = useState(0);
  const [capabilitySnapshot, setCapabilitySnapshot] = useState(null);
  const [entries, setEntries] = useState([]);
  const [fileErrors, setFileErrors] = useState({});
  const [selectionError, setSelectionError] = useState("");
  const [uploading, setUploading] = useState(false);
  const [validating, setValidating] = useState(false);
  const entriesRef = useRef([]);
  const galleryRef = useRef(gallery);
  const onChangeRef = useRef(onChange);
  const onUploadRef = useRef(onUpload);
  const onBatchStateChangeRef = useRef(onBatchStateChange);
  const activeScopeRef = useRef(scopeToken);
  const batchControllerRef = useRef(null);
  const capabilityControllerRef = useRef(null);
  const validatingRef = useRef(false);
  const uploadingRef = useRef(false);
  const requestToken = JSON.stringify([scopeToken, retryVersion, canRead]);
  entriesRef.current = entries;
  galleryRef.current = gallery;
  onChangeRef.current = onChange;
  onUploadRef.current = onUpload;
  onBatchStateChangeRef.current = onBatchStateChange;

  const releaseEntries = useCallback((currentEntries) => {
    currentEntries.forEach((entry) => revokeObjectUrl(entry.previewUrl));
  }, []);

  useLayoutEffect(() => {
    if (activeScopeRef.current === scopeToken) return;
    activeScopeRef.current = scopeToken;
    batchControllerRef.current?.abort();
    batchControllerRef.current = null;
    onBatchStateChangeRef.current?.(false);
    releaseEntries(entriesRef.current);
    entriesRef.current = [];
    setEntries([]);
    setFileErrors({});
    setSelectionError("");
    uploadingRef.current = false;
    validatingRef.current = false;
    setUploading(false);
    setValidating(false);
  }, [releaseEntries, scopeToken]);

  useEffect(() => {
    capabilityControllerRef.current?.abort();
    capabilityControllerRef.current = null;
    if (!enabled || !canRead) {
      setCapabilitySnapshot({ requestToken, status: "idle", value: null, error: "" });
      return undefined;
    }

    const request = beginRequest();
    capabilityControllerRef.current = request.controller;
    setCapabilitySnapshot({ requestToken, status: "loading", value: null, error: "" });
    void readMediaCapabilities({ signal: request.signal })
      .then((value) => {
        if (!request.isCurrent() || activeScopeRef.current !== scopeToken) return;
        setCapabilitySnapshot({ requestToken, status: "ready", value, error: "" });
      })
      .catch((error) => {
        if (!request.isCurrent() || activeScopeRef.current !== scopeToken) return;
        setCapabilitySnapshot({
          requestToken,
          status: "error",
          value: null,
          error: mapCatalogError(error).message,
        });
      })
      .finally(() => {
        endRequest(request);
        if (capabilityControllerRef.current === request.controller) {
          capabilityControllerRef.current = null;
        }
      });
    return () => {
      request.controller.abort();
      endRequest(request);
      if (capabilityControllerRef.current === request.controller) {
        capabilityControllerRef.current = null;
      }
    };
  }, [beginRequest, canRead, enabled, endRequest, requestToken, scopeToken]);

  useEffect(
    () => () => {
      batchControllerRef.current?.abort();
      onBatchStateChangeRef.current?.(false);
      releaseEntries(entriesRef.current);
      entriesRef.current = [];
    },
    [releaseEntries]
  );

  const currentCapability = capabilitySnapshot?.requestToken === requestToken;
  const capabilitiesStatus = !enabled || !canRead
    ? "idle"
    : currentCapability
      ? capabilitySnapshot.status
      : "loading";
  const capabilities =
    currentCapability && capabilitySnapshot.status === "ready"
      ? capabilitySnapshot.value
      : null;
  const capabilitiesError = currentCapability ? capabilitySnapshot?.error ?? "" : "";
  const canSelect = Boolean(
    enabled &&
      canRead &&
      gallery &&
      revision?.resourceKind === "guitar" &&
      revision.status === "open" &&
      Number.isSafeInteger(revision.version) &&
      revision.version >= 1 &&
      creationRecovery === null &&
      !busy &&
      !uploading &&
      !validating
  );

  const updateGallery = useCallback((next) => {
    if (typeof onChangeRef.current !== "function") return false;
    try {
      const validated = validateGallery(next);
      onChangeRef.current(validated);
      galleryRef.current = validated;
      return true;
    } catch {
      return false;
    }
  }, []);

  const onFileChange = useCallback(async (event) => {
    const input = event.currentTarget;
    const files = Array.from(input.files ?? []);
    input.value = "";
    if (files.length === 0) return;
    const tokenAtStart = activeScopeRef.current;
    const currentGallery = galleryRef.current;
    if (
      !canSelect ||
      !currentGallery ||
      !canRead ||
      activeScopeRef.current !== scopeToken ||
      validatingRef.current ||
      uploadingRef.current
    ) {
      setSelectionError("No se pueden agregar imágenes en este estado del borrador.");
      return;
    }
    if (currentGallery.photos.length + files.length > GUITAR_GALLERY_MAX_PHOTOS) {
      setSelectionError(`La galería admite hasta ${GUITAR_GALLERY_MAX_PHOTOS} fotos.`);
      return;
    }

    validatingRef.current = true;
    setValidating(true);
    onBatchStateChangeRef.current?.(true);
    setSelectionError("");
    try {
      const validation = await validateGalleryFiles(files);
      if (activeScopeRef.current !== tokenAtStart) return;
      const invalidIndex = validation.findIndex((result) => !result.valid);
      if (invalidIndex !== -1) {
        setSelectionError(mapFileError(validation[invalidIndex].reason));
        return;
      }

      const created = [];
      try {
        for (const file of files) {
          const previewUrl = URL.createObjectURL(file);
          created.push({ id: createLocalId(), status: "local", file, previewUrl });
        }
      } catch {
        releaseEntries(created);
        setSelectionError("No se pudo crear una vista previa local para la selección.");
        return;
      }
      const photos = created.map((entry) => ({
        id: entry.id,
        assetId: null,
        asset: null,
        imageLink: null,
        altText: "",
      }));
      const nextGallery = {
        photos: [...currentGallery.photos, ...photos],
        coverId: currentGallery.coverId ?? photos[0]?.id ?? null,
      };
      if (!updateGallery(nextGallery)) {
        releaseEntries(created);
        setSelectionError("No se pudo aplicar la selección a la galería.");
        return;
      }
      entriesRef.current = [...entriesRef.current, ...created];
      setEntries(entriesRef.current);
      setFileErrors({});
    } finally {
      if (activeScopeRef.current === tokenAtStart) {
        validatingRef.current = false;
        setValidating(false);
        onBatchStateChangeRef.current?.(false);
      }
    }
  }, [canRead, canSelect, releaseEntries, scopeToken, updateGallery]);

  const remove = useCallback((id) => {
    if (!canSelect || uploadingRef.current || validatingRef.current) return false;
    const currentGallery = galleryRef.current;
    if (!currentGallery?.photos.some((photo) => photo.id === id)) return false;
    const entry = entriesRef.current.find((candidate) => candidate.id === id);
    const nextGallery = removeGalleryPhoto(currentGallery, id);
    if (!updateGallery(nextGallery)) return false;
    if (entry) {
      const remaining = entriesRef.current.filter((candidate) => candidate.id !== id);
      entriesRef.current = remaining;
      setEntries(remaining);
      revokeObjectUrl(entry.previewUrl);
    }
    setFileErrors((current) => {
      const next = { ...current };
      delete next[id];
      return next;
    });
    return true;
  }, [canSelect, updateGallery]);

  const setCover = useCallback((id) => {
    if (!canSelect || uploadingRef.current || validatingRef.current || !galleryRef.current) return false;
    try {
      return updateGallery(selectGalleryCover(galleryRef.current, id));
    } catch {
      return false;
    }
  }, [canSelect, updateGallery]);

  const move = useCallback((id, delta) => {
    if (!canSelect || uploadingRef.current || validatingRef.current || !galleryRef.current) return false;
    return updateGallery(moveGalleryPhoto(galleryRef.current, id, delta));
  }, [canSelect, updateGallery]);

  const editAlt = useCallback((id, altText) => {
    if (
      !canSelect ||
      uploadingRef.current ||
      validatingRef.current ||
      typeof altText !== "string" ||
      [...altText].length > 200 ||
      !galleryRef.current
    ) return false;
    const photos = galleryRef.current.photos.map((photo) =>
      photo.id === id ? { ...photo, altText } : photo
    );
    return updateGallery({ ...galleryRef.current, photos });
  }, [canSelect, updateGallery]);

  const clearLocals = useCallback(() => {
    if (!canSelect || uploadingRef.current || validatingRef.current) return false;
    const localIds = new Set(entriesRef.current.map((entry) => entry.id));
    if (!localIds.size) return true;
    const currentGallery = galleryRef.current;
    const nextGallery = {
      photos: currentGallery.photos.filter((photo) => !localIds.has(photo.id)),
      coverId: localIds.has(currentGallery.coverId)
        ? currentGallery.photos.find((photo) => !localIds.has(photo.id))?.id ?? null
        : currentGallery.coverId,
    };
    if (!updateGallery(nextGallery)) return false;
    releaseEntries(entriesRef.current);
    entriesRef.current = [];
    setEntries([]);
    setFileErrors({});
    return true;
  }, [canSelect, releaseEntries, updateGallery]);

  const upload = useCallback(async () => {
    const currentEntries = entriesRef.current;
    const currentRevision = revision;
    const currentGallery = galleryRef.current;
    if (
      !canSelect ||
      !capabilities?.available ||
      !currentEntries.length ||
      !currentRevision ||
      !currentGallery ||
      typeof onUploadRef.current !== "function" ||
      uploadingRef.current
    ) return false;

    const controller = new AbortController();
    batchControllerRef.current = controller;
    uploadingRef.current = true;
    setUploading(true);
    onBatchStateChangeRef.current?.(true);
    setSelectionError("");
    const tokenAtStart = activeScopeRef.current;
    const queueEntries = currentEntries.map((entry) => ({ ...entry }));
    const isCurrent = () =>
      !controller.signal.aborted &&
      batchControllerRef.current === controller &&
      activeScopeRef.current === tokenAtStart;
    try {
      const result = await uploadGalleryQueue(queueEntries, {
        isCurrent,
        uploadOne: (file) => onUploadRef.current(file, { signal: controller.signal }),
        onSuccess: (localId, asset) => {
          if (!isCurrent()) return;
          const activeGallery = galleryRef.current;
          const index = activeGallery?.photos.findIndex((photo) => photo.id === localId) ?? -1;
          if (index < 0 || asset?.revisionId !== currentRevision.id) {
            throw new TypeError("La imagen subida no coincide con la galería activa.");
          }
          const localPhoto = activeGallery.photos[index];
          const assetPhoto = {
            id: `asset:${asset.id}`,
            assetId: asset.id,
            asset,
            imageLink: null,
            altText: localPhoto.altText,
          };
          const photos = [...activeGallery.photos];
          photos[index] = assetPhoto;
          const nextGallery = {
            photos,
            coverId: activeGallery.coverId === localId ? assetPhoto.id : activeGallery.coverId,
          };
          if (!updateGallery(nextGallery)) throw new TypeError("La galería recibida no es válida.");

          const uploaded = entriesRef.current.find((entry) => entry.id === localId);
          entriesRef.current = entriesRef.current.filter((entry) => entry.id !== localId);
          setEntries(entriesRef.current);
          setFileErrors((current) => {
            const next = { ...current };
            delete next[localId];
            return next;
          });
          if (uploaded) {
            const revokeAfterTransition = () => revokeObjectUrl(uploaded.previewUrl);
            if (typeof requestAnimationFrame === "function") requestAnimationFrame(revokeAfterTransition);
            else setTimeout(revokeAfterTransition, 0);
          }
        },
      });

      if (isCurrent()) {
        if (result.failedId) {
          const failed = queueEntries.find((entry) => entry.id === result.failedId);
          setFileErrors((current) => ({
            ...current,
            [result.failedId]: mapCatalogError(result.error).message,
          }));
          toast.error(
            `Se cargó parte de la galería. ${failed?.file?.name ?? "La siguiente foto"} quedó pendiente; puedes reintentar. Un fallo ambiguo puede dejar un objeto privado huérfano, que esta interfaz no elimina.`
          );
        } else if (!result.cancelled) {
          toast.success("Las fotos de la galería se cargaron correctamente.");
        }
      }
      return !result.cancelled && result.failedId === null;
    } finally {
      if (batchControllerRef.current === controller) {
        batchControllerRef.current = null;
        uploadingRef.current = false;
        onBatchStateChangeRef.current?.(false);
        if (activeScopeRef.current === tokenAtStart) setUploading(false);
      }
    }
  }, [canSelect, capabilities, revision, updateGallery]);

  const retryCapabilities = useCallback(() => setRetryVersion((value) => value + 1), []);
  const hasLocalFile = entries.length > 0;
  const canUpload = Boolean(
    canSelect && hasLocalFile && capabilities?.available && !uploading && !validating
  );

  return {
    capabilities,
    capabilitiesError,
    capabilitiesStatus,
    canSelect,
    canUpload,
    pendingFiles: entries.map(({ id, file, previewUrl, status }) => ({
      id,
      name: file.name,
      previewUrl,
      status,
      error: fileErrors[id] ?? "",
    })),
    fileErrors,
    selectionError,
    hasLocalFile,
    uploading,
    validating,
    onFileChange,
    upload,
    remove,
    setCover,
    move,
    editAlt,
    clearLocals,
    retryCapabilities,
  };
}
