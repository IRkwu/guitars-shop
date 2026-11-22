import DestructiveTextButton from "../../../../shared/ui/DestructiveTextButton.jsx";

export default function CatalogEditorActions({
  actionError = "",
  actionMessage = "",
  busy = false,
  busyMessage = "Guardando cambios…",
  canDiscard = false,
  canPublish = false,
  canRestore = false,
  canSave = false,
  creationRecovery = null,
  dirty = false,
  galleryMode = false,
  imageSelectionPending = false,
  pendingPublication = false,
  readOnly = false,
  revision = null,
  saveButtonRef,
  onDiscard,
  onOpenCreationRecovery,
  onPublish,
  onRestore,
  onSave,
}) {
  const hasSavedDraft =
    revision?.version >= 1 && revision?.status === "open";
  let galleryStatus = "";
  let galleryStatusClass = "";

  if (busy) {
    galleryStatus = busyMessage;
  } else if (dirty) {
    galleryStatus = "Cambios sin guardar";
    galleryStatusClass = "is-unsaved";
  } else if (hasSavedDraft && pendingPublication) {
    galleryStatus = "Borrador guardado · pendiente de publicar";
    galleryStatusClass = "is-pending";
  } else if (hasSavedDraft) {
    galleryStatus = "Borrador guardado";
    galleryStatusClass = "is-saved";
  } else if (pendingPublication) {
    galleryStatus = "Cambios pendientes de publicar";
    galleryStatusClass = "is-pending";
  }
  const galleryStatusClassName = [
    "catalog-editor-status",
    "catalog-editor-gallery-status",
    galleryStatusClass,
  ].filter(Boolean).join(" ");

  return (
    <footer className="catalog-editor-actions">
      <div className="catalog-editor-statuses" aria-live="polite" aria-atomic="true">
        {creationRecovery ? (
          <div className="catalog-editor-recovery" role="status">
            <p>
              El primer guardado necesita reconciliación. Tus entradas locales se conservan
              y no se volverá a enviar un contenido distinto con el mismo UUID.
            </p>
            <button
              className="catalog-admin-control"
              type="button"
              disabled={busy}
              onClick={onOpenCreationRecovery}
            >
              Revisar el primer guardado
            </button>
          </div>
        ) : null}
        {galleryMode ? (
          galleryStatus ? (
            <p
              className={galleryStatusClassName}
              role="status"
            >
              {galleryStatus}
            </p>
          ) : null
        ) : (
          <>
            {dirty ? <p className="catalog-editor-status is-unsaved">Cambios sin guardar</p> : null}
            {imageSelectionPending ? (
              <p className="catalog-editor-status is-unsaved" role="status">
                Archivo local sin subir: súbelo o descarta explícitamente su vista previa antes de guardar o publicar.
              </p>
            ) : null}
            {hasSavedDraft ? <p className="catalog-editor-status is-saved">Borrador guardado</p> : null}
            {pendingPublication ? (
              <p className="catalog-editor-status is-pending">Cambios pendientes de publicar</p>
            ) : null}
            {busy ? <p className="catalog-editor-status" role="status">{busyMessage}</p> : null}
          </>
        )}
        {actionMessage ? <p className="catalog-editor-result" role="status">{actionMessage}</p> : null}
        {actionError ? <p className="catalog-editor-inline-error" role="alert">{actionError}</p> : null}
      </div>

      <div className="catalog-editor-action-buttons">
        {!readOnly ? (
          <>
            <button
              ref={saveButtonRef}
              className="catalog-admin-control catalog-editor-save"
              type="button"
              disabled={busy || !canSave}
              onClick={onSave}
            >
              {busy ? "Guardando…" : "Guardar borrador"}
            </button>
            <button
              className="catalog-admin-control catalog-editor-publish"
              type="button"
              disabled={busy || !canPublish || creationRecovery !== null}
              onClick={onPublish}
            >
              Publicar
            </button>
            {canDiscard ? (
              <DestructiveTextButton
                className="catalog-editor-discard"
                disabled={busy || dirty}
                onClick={onDiscard}
              >
                Descartar borrador
              </DestructiveTextButton>
            ) : null}
          </>
        ) : null}
        {canRestore ? (
          <button
            className="catalog-admin-control catalog-editor-restore"
            type="button"
            disabled={busy}
            onClick={onRestore}
          >
            Recuperar borrador
          </button>
        ) : null}
      </div>
    </footer>
  );
}
