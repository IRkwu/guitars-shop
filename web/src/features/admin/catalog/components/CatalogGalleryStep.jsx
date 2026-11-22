import { useEffect, useId, useMemo, useRef, useState } from "react";
import InlineAlert from "../../../../shared/ui/InlineAlert.jsx";
import { GUITAR_GALLERY_MAX_PHOTOS } from "../../../../shared/model/guitarGallery.js";
import styles from "../styles/CatalogGallery.module.css";
import { catalogPreviewSource } from "../model/catalogPreviewSource.js";

const ACCEPTED_IMAGE_TYPES = "image/jpeg,image/png,image/webp";
const ACTION_ICON_PATHS = Object.freeze({
  cover: "M12 3.5l2.6 5.3 5.9.9-4.3 4.2 1 5.9-5.2-2.8-5.2 2.8 1-5.9-4.3-4.2 5.9-.9L12 3.5z",
  before: "M12 19V5M6 11l6-6 6 6",
  after: "M12 5v14m-6-6 6 6 6-6",
  remove: "M18 6 6 18M6 6l12 12",
  image: "M4 5h16v14H4zM4 15l4-4 4 4 3-3 5 5M15 9h.01",
});

function GalleryActionIcon({ name }) {
  return (
    <svg aria-hidden="true" focusable="false" height="20" viewBox="0 0 24 24" width="20">
      <path
        d={ACTION_ICON_PATHS[name]}
        fill="none"
        stroke="currentColor"
        strokeLinecap="round"
        strokeLinejoin="round"
        strokeWidth="2"
      />
    </svg>
  );
}

const photoSource = (photo, localPreviews) =>
  catalogPreviewSource(photo, localPreviews.get(photo.id));

const statusForPhoto = (photo, savedGallery, localPreviews) => {
  if (localPreviews.has(photo.id)) return "Vista previa local · no subida";
  if (photo.asset) {
    return savedGallery?.photos?.some((saved) => saved.id === photo.id)
      ? "Guardada en el borrador"
      : "Subida al borrador · cambios sin guardar";
  }
  return "Imagen pública heredada";
};

const capabilityMessage = (controller) => {
  if (controller.capabilities?.available) {
    return "La subida está disponible. La selección local solo se incorpora al borrador después de subir cada foto.";
  }
  return "Puedes previsualizar fotos localmente, pero tendrás que subirlas o quitarlas antes de guardar o publicar.";
};

const initialSelection = (gallery) =>
  gallery?.photos?.find((photo) => photo.id === gallery.coverId)?.id ??
  gallery?.photos?.[0]?.id ??
  null;

export default function CatalogGalleryStep({
  controller,
  gallery,
  savedGallery = null,
  revision,
  busy = false,
  readOnly = false,
  productName = "Guitarra",
}) {
  const generatedId = useId();
  const inputId = `catalog-gallery-files-${generatedId}`;
  const hintId = `${inputId}-hint`;
  const pickerRef = useRef(null);
  const photoButtonsRef = useRef(new Map());
  const pendingFocusRef = useRef(null);
  const localPreviews = useMemo(
    () => new Map((controller?.pendingFiles ?? []).map((entry) => [entry.id, entry.previewUrl])),
    [controller?.pendingFiles]
  );
  const photos = useMemo(() => gallery?.photos ?? [], [gallery?.photos]);
  const [selectedPhotoId, setSelectedPhotoId] = useState(() => initialSelection(gallery));
  const previousPhotosRef = useRef(photos);
  const saveRequired = Boolean(revision && revision.version < 1);
  const canEdit = Boolean(
    !readOnly &&
    !saveRequired &&
    revision?.status === "open" &&
    revision?.galleryAvailable === true &&
    controller?.canSelect
  );
  const galleryUnavailable = Boolean(revision && revision.galleryAvailable !== true);
  const readOnlyGallery = readOnly || revision?.status !== "open";
  const maxReached = photos.length >= GUITAR_GALLERY_MAX_PHOTOS;
  const selectedPhoto = photos.find((photo) => photo.id === selectedPhotoId) ?? null;
  const activePhoto = selectedPhoto ??
    photos.find((photo) => photo.id === gallery?.coverId) ?? photos[0] ?? null;
  const activeIndex = activePhoto ? photos.findIndex((photo) => photo.id === activePhoto.id) : -1;
  const activeLocal = activePhoto ? localPreviews.has(activePhoto.id) : false;
  const pendingFiles = controller?.pendingFiles ?? [];
  const failedUpload = pendingFiles.find((entry) => entry.error);
  const hasLocalFile = Boolean(controller?.hasLocalFile);
  const showUploader = Boolean(
    !readOnly && revision?.status === "open" &&
    (saveRequired || revision?.galleryAvailable === true)
  );
  const capabilityError = controller?.capabilitiesStatus === "error";
  const capabilityUnavailable =
    controller?.capabilitiesStatus === "ready" && controller.capabilities?.available === false;
  const shouldShowCapabilityAlert = !saveRequired && !galleryUnavailable && !readOnlyGallery &&
    (capabilityError || capabilityUnavailable);

  useEffect(() => {
    const previousPhotos = previousPhotosRef.current;
    previousPhotosRef.current = photos;
    if (photos.length === 0) {
      if (selectedPhotoId !== null) setSelectedPhotoId(null);
      return;
    }
    if (selectedPhotoId && photos.some((photo) => photo.id === selectedPhotoId)) return;

    const previousIndex = previousPhotos.findIndex((photo) => photo.id === selectedPhotoId);
    const replacementAtIndex = previousIndex >= 0 ? photos[previousIndex] : null;
    const replacementBefore = previousIndex > 0 ? photos[previousIndex - 1] : null;
    const nextPhoto = replacementAtIndex ?? replacementBefore ??
      photos.find((photo) => photo.id === gallery?.coverId) ?? photos[0];
    if (nextPhoto && selectedPhotoId !== nextPhoto.id) setSelectedPhotoId(nextPhoto.id);
  }, [gallery?.coverId, photos, selectedPhotoId]);

  useEffect(() => {
    const target = pendingFocusRef.current;
    if (!target) return;
    pendingFocusRef.current = null;
    if (target === "picker") pickerRef.current?.focus();
    else photoButtonsRef.current.get(target)?.focus();
  }, [gallery?.coverId, photos, selectedPhotoId]);

  const removePhoto = (photo) => {
    if (!photo || typeof controller?.remove !== "function") return;
    const index = photos.findIndex((candidate) => candidate.id === photo.id);
    const neighbor = photos[index + 1] ?? photos[index - 1] ??
      photos.find((candidate) => candidate.id === gallery?.coverId && candidate.id !== photo.id) ?? null;
    if (!controller.remove(photo.id)) return;
    if (activePhoto?.id === photo.id) {
      setSelectedPhotoId(neighbor?.id ?? null);
      pendingFocusRef.current = neighbor?.id ?? "picker";
    }
  };

  const clearPendingPhotos = () => {
    if (typeof controller?.clearLocals !== "function") return;
    const remaining = photos.filter((photo) => !localPreviews.has(photo.id));
    const nextPhoto = activeLocal
      ? remaining.find((photo) => photo.id === gallery?.coverId) ?? remaining[0] ?? null
      : activePhoto;
    if (!controller.clearLocals()) return;
    if (activeLocal) setSelectedPhotoId(nextPhoto?.id ?? null);
    pendingFocusRef.current = nextPhoto?.id ?? "picker";
  };

  const setPhotoCover = (photo) => {
    if (controller?.setCover(photo.id)) pendingFocusRef.current = photo.id;
  };

  const movePhoto = (photo, delta) => {
    if (!controller?.move(photo.id, delta)) return;
    const nextIndex = activeIndex + delta;
    if (nextIndex === 0 || nextIndex === photos.length - 1) {
      pendingFocusRef.current = photo.id;
    }
  };

  return (
    <section className={styles.step} aria-labelledby={`${inputId}-title`}>
      <div className={styles.heading}>
        <h3 id={`${inputId}-title`}>Galería de la guitarra</h3>
        <p className={styles.count} aria-live="polite">
          {photos.length} de {GUITAR_GALLERY_MAX_PHOTOS} fotos
        </p>
      </div>

      <div className={styles.workspace}>
        <section className={styles.panel} aria-labelledby={`${inputId}-list-title`}>
          <div className={styles.panelHeading}>
            <h4 id={`${inputId}-list-title`}>{photos.length ? "Fotos del borrador" : "Añadir fotos"}</h4>
          </div>

          {showUploader ? (
            <div className={styles.filePickerRow}>
              <input
                accept={ACCEPTED_IMAGE_TYPES}
                aria-describedby={hintId}
                aria-label="Elegir fotos para la galería"
                className={styles.fileInput}
                disabled={saveRequired || !canEdit || busy || maxReached}
                id={inputId}
                multiple
                onChange={controller?.onFileChange}
                ref={pickerRef}
                type="file"
              />
              <p className={styles.hint} id={hintId}>
                JPEG, PNG o WebP · hasta 5 MiB por foto
              </p>
            </div>
          ) : null}

          {saveRequired ? (
            <InlineAlert className={styles.stateAlert} variant="warning">
              <p><strong>Guarda el borrador para añadir fotos.</strong></p>
              <p>El botón «Guardar borrador» está al pie del editor.</p>
            </InlineAlert>
          ) : null}

          {!saveRequired && galleryUnavailable ? (
            <InlineAlert className={styles.stateAlert} variant="warning">
              <p><strong>La galería no está disponible con esta versión del servidor.</strong></p>
              <p>Los demás datos del borrador siguen editables.</p>
            </InlineAlert>
          ) : null}

          {!saveRequired && !galleryUnavailable && readOnlyGallery ? (
            <InlineAlert className={styles.stateAlert} variant="warning">
              <p><strong>Galería de solo lectura.</strong></p>
              <p>Las fotos y sus descripciones se pueden consultar; no se modificarán.</p>
            </InlineAlert>
          ) : null}

          {!saveRequired && !galleryUnavailable && !readOnlyGallery && maxReached ? (
            <InlineAlert className={styles.stateAlert} variant="warning">
              <p><strong>Llegaste al máximo de {GUITAR_GALLERY_MAX_PHOTOS} fotos.</strong></p>
              <p>Quita una foto para liberar un espacio.</p>
            </InlineAlert>
          ) : null}

          {!saveRequired && !galleryUnavailable && !readOnlyGallery && controller?.selectionError ? (
            <InlineAlert className={styles.stateAlert} variant="request">
              <p><strong>No se pudo añadir la selección.</strong></p>
              <p>{controller.selectionError}</p>
            </InlineAlert>
          ) : null}

          {shouldShowCapabilityAlert ? (
            <InlineAlert className={styles.stateAlert} variant={capabilityError ? "request" : "warning"}>
              <p><strong>{capabilityError ? "No se pudo comprobar la subida." : "La subida no está configurada."}</strong></p>
              <p>{capabilityError ? controller.capabilitiesError : capabilityMessage(controller)}</p>
              {capabilityError ? (
                <button
                  className="catalog-admin-control"
                  disabled={busy}
                  onClick={controller.retryCapabilities}
                  type="button"
                >
                  Reintentar consulta
                </button>
              ) : null}
            </InlineAlert>
          ) : null}

          {!saveRequired && !galleryUnavailable && hasLocalFile ? (
            <InlineAlert
              className={`${styles.stateAlert} ${styles.localNotice}`}
              variant={failedUpload ? "request" : "warning"}
            >
              <p>
                <strong>
                  {pendingFiles.length} {pendingFiles.length === 1 ? "foto pendiente" : "fotos pendientes"} de subir
                </strong>
              </p>
              <p>
                {failedUpload
                  ? `${failedUpload.name}: ${failedUpload.error}`
                  : "Súbelas o quítalas antes de guardar el borrador."}
              </p>
              <div className={`${styles.actions} ${styles.localNoticeActions}`}>
                <button
                  className="catalog-admin-control catalog-editor-publish"
                  disabled={!controller.canUpload || busy}
                  onClick={() => void controller.upload()}
                  type="button"
                >
                  {controller.uploading
                    ? "Subiendo fotos…"
                    : failedUpload
                      ? "Reintentar subida"
                      : pendingFiles.length === 1
                        ? "Subir foto"
                        : "Subir fotos"}
                </button>
                {pendingFiles.length > 0 ? (
                  <button
                    className="catalog-admin-control"
                    disabled={!canEdit || busy}
                    onClick={clearPendingPhotos}
                    type="button"
                  >
                    {pendingFiles.length === 1 ? "Quitar local" : "Quitar locales"}
                  </button>
                ) : null}
              </div>
            </InlineAlert>
          ) : null}

          {photos.length > 0 ? (
            <>
              <h5 className={styles.orderHeading}>Orden de la galería</h5>
              <ul
                className={`${styles.grid} ${photos.length >= 6 ? styles.compactGrid : ""}`}
                aria-label="Fotos ordenadas de la galería"
              >
                {photos.map((photo, index) => {
                  const isCover = gallery?.coverId === photo.id;
                  const source = photoSource(photo, localPreviews);
                  const selected = activePhoto?.id === photo.id;
                  return (
                    <li className={styles.photoItem} key={photo.id}>
                      <button
                        aria-label={`Seleccionar foto ${index + 1}${isCover ? ", portada" : ""}. ${statusForPhoto(photo, savedGallery, localPreviews)}`}
                        aria-pressed={selected}
                        className={`${styles.photoButton} ${selected ? styles.selectedPhoto : ""}`}
                        onClick={() => setSelectedPhotoId(photo.id)}
                        ref={(element) => {
                          if (element) photoButtonsRef.current.set(photo.id, element);
                          else photoButtonsRef.current.delete(photo.id);
                        }}
                        type="button"
                      >
                        {source ? (
                          <img alt="" className={styles.thumbnail} loading="lazy" src={source} />
                        ) : (
                          <span className={styles.thumbnailPlaceholder} aria-hidden="true">
                            <GalleryActionIcon name="image" />
                          </span>
                        )}
                        <span className={styles.photoDetails}>
                          <strong>Foto {index + 1}</strong>
                          <span className={styles.status}>
                            {isCover ? "Portada · " : ""}{statusForPhoto(photo, savedGallery, localPreviews)}
                          </span>
                        </span>
                        <span className={styles.selectMarker} aria-hidden="true">›</span>
                      </button>
                    </li>
                  );
                })}
              </ul>
            </>
          ) : gallery ? (
            <div className={styles.emptyList} role="status">Todavía no hay fotos en esta galería.</div>
          ) : null}

          {photos.length > 0 ? (
            <p className={styles.removeNote}>
              Quitar una foto la retirará al publicar; el archivo no se borrará del almacenamiento.
            </p>
          ) : null}
        </section>

        <section className={styles.panel} aria-labelledby={`${inputId}-preview-title`}>
          <div className={styles.panelHeading}>
            <h4 id={`${inputId}-preview-title`}>Vista previa</h4>
          </div>
          {activePhoto ? (
            <>
              <div className={styles.previewFrame}>
                {photoSource(activePhoto, localPreviews) ? (
                  <img
                    alt={activePhoto.altText || `Foto ${activeIndex + 1} de ${productName}`}
                    className={styles.previewImage}
                    src={photoSource(activePhoto, localPreviews)}
                  />
                ) : (
                  <span className={styles.noPreview}>Vista previa no disponible</span>
                )}
                {gallery?.coverId === activePhoto.id ? (
                  <span className={styles.coverBadge}>Portada</span>
                ) : null}
              </div>

              <div className={styles.previewMeta} aria-live="polite">
                <h5>{activePhoto.altText || `Foto ${activeIndex + 1}`}</h5>
                <p>Foto {activeIndex + 1}</p>
              </div>
              <p className={styles.status}>{statusForPhoto(activePhoto, savedGallery, localPreviews)}</p>

              <div className={styles.altField}>
                <label className={styles.altLabel} htmlFor={`${inputId}-alt-selected`}>
                  Texto alternativo
                </label>
                {canEdit ? (
                  <input
                    className={styles.altInput}
                    id={`${inputId}-alt-selected`}
                    maxLength={200}
                    onChange={(event) => controller.editAlt(activePhoto.id, event.currentTarget.value)}
                    type="text"
                    value={activePhoto.altText}
                  />
                ) : (
                  <p className={styles.readOnlyAlt} id={`${inputId}-alt-selected`}>
                    {activePhoto.altText || "Sin descripción"}
                  </p>
                )}
                <p className={styles.hint}>{[...activePhoto.altText].length}/200 caracteres</p>
              </div>

              {failedUpload?.id === activePhoto.id ? (
                <InlineAlert className={styles.stateAlert} variant="request">
                  <p><strong>No se pudo subir esta foto.</strong></p>
                  <p>{failedUpload.error}</p>
                </InlineAlert>
              ) : null}

              {canEdit ? (
                <div className={styles.actions} aria-label={`Acciones de foto ${activeIndex + 1}`}>
                  {gallery?.coverId !== activePhoto.id ? (
                    <button
                      aria-label={`Usar portada: foto ${activeIndex + 1}`}
                      className={`catalog-admin-control ${styles.photoAction}`}
                      disabled={busy}
                      onClick={() => setPhotoCover(activePhoto)}
                      type="button"
                    >
                      <GalleryActionIcon name="cover" />
                      <span>Usar portada</span>
                    </button>
                  ) : null}
                  <button
                    aria-label={`Mover antes: foto ${activeIndex + 1}`}
                    className={`catalog-admin-control ${styles.photoAction}`}
                    disabled={busy || activeIndex === 0}
                    onClick={() => movePhoto(activePhoto, -1)}
                    type="button"
                  >
                    <GalleryActionIcon name="before" />
                    <span>Mover antes</span>
                  </button>
                  <button
                    aria-label={`Mover después: foto ${activeIndex + 1}`}
                    className={`catalog-admin-control ${styles.photoAction}`}
                    disabled={busy || activeIndex === photos.length - 1}
                    onClick={() => movePhoto(activePhoto, 1)}
                    type="button"
                  >
                    <GalleryActionIcon name="after" />
                    <span>Mover después</span>
                  </button>
                  <button
                    aria-label={`Quitar ${activeLocal ? "local: foto" : "foto"} ${activeIndex + 1}`}
                    className={`catalog-admin-control ${styles.photoAction} ${styles.removeAction}`}
                    disabled={busy}
                    onClick={() => removePhoto(activePhoto)}
                    type="button"
                  >
                    <GalleryActionIcon name="remove" />
                    <span>{activeLocal ? "Quitar local" : "Quitar foto"}</span>
                  </button>
                </div>
              ) : null}
            </>
          ) : (
            <div className={styles.emptyPreview} role="status">
              <span className={styles.emptyIcon} aria-hidden="true">
                <GalleryActionIcon name="image" />
              </span>
              <strong>Aún no hay fotos</strong>
              <span>Aquí verás la guitarra al seleccionar una foto.</span>
            </div>
          )}
        </section>
      </div>
    </section>
  );
}
