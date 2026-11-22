import { useId } from "react";
import CatalogProductPreview from "./CatalogProductPreview.jsx";

const imageUploadState = ({ image, currentAsset, savedAsset, imageLink }) => {
  if (image.hasLocalFile) return "Vista previa local, sin subir.";
  if (currentAsset && currentAsset.id !== savedAsset?.id) {
    return "Imagen subida; guarda el borrador antes de publicar.";
  }
  if (currentAsset) return "Imagen guardada en el borrador; pendiente de publicar.";
  if (imageLink) {
    return "Imagen pública actual. Los cambios se harán efectivos al publicar.";
  }
  return "Sin imagen propuesta; el recurso puede publicarse sin una imagen.";
};

const uploadAvailability = (image) => {
  if (image.capabilitiesStatus === "loading") {
    return { message: "Comprobando la disponibilidad de subida…", tone: "status" };
  }
  if (image.capabilitiesStatus === "error") {
    return {
      message: image.capabilitiesError || "No se pudo comprobar la configuración de subida.",
      tone: "error",
    };
  }
  if (image.capabilitiesStatus === "ready" && !image.capabilities?.available) {
    return {
      message: image.hasLocalFile
        ? "Subida no disponible; descarta la vista previa local para guardar sin cambios."
        : "Subida no disponible. Puedes continuar sin cambiar la imagen.",
      tone: "status",
    };
  }
  return null;
};

export default function CatalogImageStep({
  busy = false,
  canEdit = false,
  currentAsset = null,
  image,
  imageLink = null,
  onRemoveImage,
  productName,
  revision,
  savedAsset = null,
}) {
  const inputId = useId();
  const hintId = `${inputId}-hint`;
  const errorId = `${inputId}-error`;
  const availabilityId = `${inputId}-availability`;
  const title = productName || revision?.code || "Producto de catálogo";
  const hasSavedImage = currentAsset !== null || Boolean(imageLink);
  const availability = uploadAvailability(image);
  const describedBy = [
    hintId,
    availability ? availabilityId : null,
    image.fileError ? errorId : null,
  ].filter(Boolean).join(" ");

  return (
    <section className="catalog-image-step" aria-labelledby={`${inputId}-title`}>
      <div className="catalog-image-step__layout">
        <div className="catalog-image-step__controls">
          <h3 id={`${inputId}-title`}>Imagen del producto</h3>
          {revision?.version < 1 ? (
            <p className="catalog-editor-intro">
              Guarda primero los datos del borrador. La imagen se asocia a una revisión ya creada y así no se pierde al cambiar de ruta.
            </p>
          ) : null}
          {revision?.status !== "open" ? (
            <p className="catalog-editor-intro">
              Esta revisión es de solo lectura. La imagen pública existente se conserva.
            </p>
          ) : null}

          <div className="catalog-image-step__field">
            <label className="catalog-image-step__label" htmlFor={inputId}>
              Elegir archivo de imagen
            </label>
            <input
              accept=".jpg,.jpeg,.png,.webp,image/jpeg,image/png,image/webp"
              aria-describedby={describedBy}
              aria-invalid={image.fileError ? "true" : undefined}
              className="catalog-image-step__file"
              disabled={!image.canSelect}
              id={inputId}
              onChange={image.onFileChange}
              type="file"
            />
            <p className="catalog-image-step__hint" id={hintId}>
              JPEG, PNG o WebP · máximo 5 MiB. La vista previa es local y no se guarda ni se sube al elegir el archivo.
            </p>
            {image.fileError ? (
              <p className="catalog-editor-inline-error" id={errorId} role="alert">
                {image.fileError}
              </p>
            ) : null}
          </div>

          {availability ? (
            <div className={`catalog-image-step__availability ${availability.tone === "error" ? "is-error" : ""}`}>
              <p id={availabilityId} role={availability.tone === "error" ? "alert" : "status"}>
                {availability.message}
              </p>
              {availability.tone === "error" ? (
                <button
                  className="catalog-admin-control"
                  disabled={busy}
                  onClick={image.retryCapabilities}
                  type="button"
                >
                  Reintentar consulta de configuración
                </button>
              ) : null}
            </div>
          ) : null}

          {image.hasLocalFile ? (
            <div className="catalog-image-step__selection" role="status">
              <p>
                <strong>Vista previa local, sin subir.</strong>{" "}
                {image.selectedFile?.name ?? "Archivo seleccionado"}
              </p>
              <div className="catalog-editor-action-buttons">
                <button
                  className="catalog-admin-control catalog-editor-publish"
                  disabled={!image.canUpload || busy}
                  onClick={() => void image.upload()}
                  type="button"
                >
                  {image.uploading ? "Subiendo imagen…" : "Subir imagen al borrador"}
                </button>
                <button
                  className="catalog-admin-control"
                  disabled={busy}
                  onClick={image.clearLocalPreview}
                  type="button"
                >
                  Descartar vista previa local
                </button>
              </div>
            </div>
          ) : null}

          {canEdit && hasSavedImage ? (
            <>
              <button
                className="catalog-admin-control"
                disabled={busy || image.hasLocalFile}
                onClick={onRemoveImage}
                type="button"
              >
                Quitar imagen del borrador
              </button>
              <p className="catalog-image-step__note">
                Quitar una imagen solo cambia este borrador. La imagen pública permanece hasta publicar el cambio; quitarla no elimina activos remotos.
              </p>
            </>
          ) : null}
        </div>

        <div className="catalog-image-step__preview">
          <h3>Vista previa</h3>
          <CatalogProductPreview
            asset={currentAsset}
            imageLink={imageLink}
            localPreviewUrl={image.localPreviewUrl}
            status={imageUploadState({ image, currentAsset, savedAsset, imageLink })}
            title={title}
          />
        </div>
      </div>
    </section>
  );
}
