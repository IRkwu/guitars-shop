import { useCallback, useLayoutEffect, useMemo, useRef, useState } from "react";
import { Link, useLocation, useNavigate, useParams } from "react-router-dom";
import { toast } from "react-toastify";
import DestructiveTextButton from "../../../../shared/ui/DestructiveTextButton.jsx";
import Dialog from "../../../../shared/ui/Dialog.jsx";
import InlineAlert from "../../../../shared/ui/InlineAlert.jsx";
import { useAuth } from "../../../auth/hooks/useAuth.js";
import CatalogBasicsStep from "../components/CatalogBasicsStep.jsx";
import CatalogCharacteristicsStep from "../components/CatalogCharacteristicsStep.jsx";
import CatalogConflictDialog from "../components/CatalogConflictDialog.jsx";
import CatalogGalleryStep from "../components/CatalogGalleryStep.jsx";
import CatalogEditorActions from "../components/CatalogEditorActions.jsx";
import CatalogImageStep from "../components/CatalogImageStep.jsx";
import CatalogReviewStep from "../components/CatalogReviewStep.jsx";
import CatalogResourcePicker from "../components/CatalogResourcePicker.jsx";
import CatalogWizard, { CATALOG_EDITOR_STEPS } from "../components/CatalogWizard.jsx";
import { useCatalogNavigationGuard } from "../hooks/useCatalogNavigationGuard.js";
import { useCatalogRevision } from "../hooks/useCatalogRevision.js";
import {
  CATALOG_COMPONENT_TYPES,
  CATALOG_RESOURCE_KINDS,
  validateCatalogInput,
} from "../model/catalogFields.js";
import {
  buildCatalogReturnPath,
  parseCatalogQuery,
} from "../model/catalogQuery.js";
import "../styles/catalogAdmin.css";

const DEFAULT_QUERY = Object.freeze({
  page: 1,
  search: "",
  publication: "all",
  category: null,
  sort: "name",
});

const sectionLabel = (section) =>
  section === "guitars" ? "Guitarras" : "Componentes";

const locationKey = (location) =>
  `${location.pathname}${location.search}${location.hash}`;

const canFinishBasics = (resourceKind, inputs) => {
  try {
    validateCatalogInput(resourceKind, inputs, { mode: "publish" });
    return true;
  } catch {
    return false;
  }
};

function LoadingEditor() {
  return (
    <div className="catalog-editor-state" role="status" aria-live="polite">
      <span className="catalog-editor-spinner" aria-hidden="true" />
      <p>Consultando el borrador de catálogo…</p>
    </div>
  );
}

function EditorLoadError({ message, onRetry, returnPath }) {
  return (
    <div className="catalog-editor-state is-error" role="alert">
      <h3>No se pudo abrir el editor</h3>
      <p>{message || "No se pudo consultar el borrador del catálogo."}</p>
      <div className="catalog-editor-action-buttons">
        <button className="catalog-admin-control" type="button" onClick={onRetry}>
          Reintentar
        </button>
        <Link className="catalog-admin-control" to={returnPath}>
          Volver al inventario
        </Link>
      </div>
    </div>
  );
}

function CatalogEditorForm({
  code,
  initialType,
  mode,
  query,
  resourceKind,
  revisionId,
  recoveryHandoff,
  onPrepareRecoveryHandoff,
  onConsumeRecoveryHandoff,
  section,
  focusInitialHeading = false,
}) {
  const navigate = useNavigate();
  const location = useLocation();
  const navigationAllowanceRef = useRef(null);
  const editorHeadingRef = useRef(null);
  const hasFocusedInitialHeadingRef = useRef(false);
  const armNextNavigation = useCallback(
    (destination) => navigationAllowanceRef.current?.(destination),
    []
  );
  const returnPath = useMemo(
    () => buildCatalogReturnPath(section, query),
    [query, section]
  );
  const saveButtonRef = useRef(null);
  const [confirmation, setConfirmation] = useState(null);
  const revision = useCatalogRevision({
    mode,
    section,
    resourceKind,
    initialType,
    code,
    revisionId,
    query,
    navigate,
    currentLocationKey: locationKey(location),
    allowNextNavigation: armNextNavigation,
    recoveryHandoff,
    onPrepareRecoveryHandoff,
    onConsumeRecoveryHandoff,
  });
  useLayoutEffect(() => {
    if (
      !focusInitialHeading ||
      hasFocusedInitialHeadingRef.current ||
      revision.loadStatus !== "ready"
    ) {
      return;
    }
    const heading = editorHeadingRef.current;
    if (!heading) return;
    heading.focus();
    hasFocusedInitialHeadingRef.current = true;
  }, [focusInitialHeading, revision.loadStatus]);
  const navigation = useCatalogNavigationGuard(
    revision.isDirty ||
      revision.creationRecovery !== null ||
      (recoveryHandoff !== null && revision.loadStatus !== "ready")
  );
  navigationAllowanceRef.current = navigation.allowNextNavigation;
  const navigationDialog = (
    <Dialog
      open={navigation.blocker.state === "blocked"}
      id="catalog-unsaved-navigation-dialog"
      title="Hay cambios sin guardar"
      description={
        revision.creationRecovery
          ? "El primer guardado todavía no se ha reconciliado. Salir puede perder tus entradas locales o dejar una solicitud de creación cuyo resultado aún no conoces."
          : "Si sales ahora, las entradas locales se perderán. Guarda el borrador o confirma que quieres salir."
      }
      onClose={() => navigation.blocker.reset()}
      closeOnBackdrop={false}
      initialFocusSelector="[data-dialog-stay]"
      className="catalog-navigation-dialog"
    >
      <div className="catalog-editor-action-buttons">
        <button
          className="catalog-admin-control"
          type="button"
          data-dialog-stay="true"
          onClick={() => navigation.blocker.reset()}
        >
          Seguir aquí
        </button>
        <button
          className="catalog-admin-control catalog-editor-publish"
          type="button"
          onClick={() => navigation.blocker.proceed()}
        >
          Salir sin guardar
        </button>
      </div>
    </Dialog>
  );
  const state = revision.state;
  const activeMedia = revision.activeMedia ?? revision.image;
  const isGuitar = state?.revision?.resourceKind === "guitar";
  const publishedResult =
    state?.revision.status === "published"
      ? state.revision.publicationResult
      : revision.terminalPublication;
  const publicationDetailsUnavailable =
    publishedResult !== null && state?.revision.status !== "published";
  const readOnly =
    state?.revision.status === "published" ||
    state?.revision.status === "discarded" ||
    publishedResult !== null;

  const handlePublish = () => {
    if (!state) return;
    if (activeMedia.hasLocalFile) {
      revision.setNotice(
        isGuitar
          ? "Las fotos locales no se publicarán. Súbelas o quítalas antes de continuar."
          : "La vista previa local no se publicará. Sube la imagen o descártala explícitamente antes de continuar."
      );
      return;
    }
    if (revision.isDirty || state.revision.version < 1) {
      revision.setNotice("Guarda el borrador antes de publicar.");
      saveButtonRef.current?.focus();
      return;
    }
    const baselineActive = state.revision.baselineData?.isActive;
    const savedActive = state.savedInputs.isActive;
    const requiresConfirmation =
      savedActive === false ||
      (baselineActive !== undefined && baselineActive !== savedActive);
    if (requiresConfirmation) {
      setConfirmation("publish");
      return;
    }
    void revision.publish();
  };

  const executeConfirmation = () => {
    const action = confirmation;
    setConfirmation(null);
    if (action === "publish") void revision.publish();
    if (action === "discard") void revision.discard();
    if (action === "restore") void revision.restore();
  };

  if (!revision.canRead || revision.loadStatus === "idle") {
    return (
      <div className="catalog-editor-state" role="status">
        <p>Verificando permisos de administración…</p>
      </div>
    );
  }
  if (revision.loadStatus === "error") {
    return (
      <>
        <EditorLoadError
          message={revision.loadError}
          onRetry={revision.retryLoad}
          returnPath={returnPath}
        />
        {navigationDialog}
      </>
    );
  }
  if (revision.loadStatus === "loading" || !state) {
    return (
      <>
        <LoadingEditor />
        {navigationDialog}
      </>
    );
  }

  const { revision: revisionData } = state;
  const step = CATALOG_EDITOR_STEPS.some((entry) => entry.id === state.step)
    ? state.step
    : "basics";
  const completedSteps =
    canFinishBasics(revisionData.resourceKind, state.savedInputs) &&
    (!revision.isDirty || canFinishBasics(revisionData.resourceKind, state.inputs))
      ? ["basics"]
      : [];
  const canDiscard = revisionData.version >= 1 && revisionData.status === "open";
  const canRestore = revisionData.status === "discarded";
  const canPublish = revisionData.status === "open";
  const confirmationDescription =
    confirmation === "publish"
      ? state.savedInputs.isActive === false
        ? "El recurso se publicará como inactivo y no estará disponible en el catálogo público."
        : "El recurso volverá a estar activo y disponible en el catálogo público."
      : confirmation === "discard"
        ? "El borrador guardado quedará cerrado, pero podrá recuperarse desde esta ruta si mantiene su identidad."
        : "El borrador descartado volverá a quedar abierto con la versión actual del servidor.";

  return (
    <section
      className="admin-panel catalog-editor-panel"
      aria-labelledby="catalog-editor-title"
      aria-busy={revision.busy ? "true" : undefined}
    >
      <div className="admin-panel__heading catalog-editor-heading">
        <div>
          <p className="admin-panel__eyebrow">Administración del catálogo · {sectionLabel(section)}</p>
          <h2
            id="catalog-editor-title"
            ref={editorHeadingRef}
            tabIndex={focusInitialHeading ? -1 : undefined}
          >
            {publishedResult
                ? "Publicación confirmada"
                : revisionData.status === "published"
                ? "Revisión publicada"
                : revisionData.status === "discarded"
                  ? "Borrador descartado"
                  : mode === "new"
                  ? revisionData.resourceKind === "guitar"
                    ? "Nueva guitarra"
                    : revisionData.resourceKind === "body"
                      ? "Nuevo cuerpo"
                      : "Nuevo componente"
                  : `Editar ${revisionData.data.name ?? revisionData.data.model ?? revisionData.code ?? "recurso"}`}
          </h2>
        </div>
        <Link className="catalog-admin-control catalog-editor-back" to={returnPath}>
          Volver al inventario
        </Link>
      </div>

      {revisionData.status === "published" ? (
        <InlineAlert variant="success">
          {publishedResult
            ? `Publicado el ${publishedResult.publishedAt} · código ${publishedResult.code} · revisión v${publishedResult.revisionVersion}. Esta revisión es de solo lectura.`
            : "Esta revisión está publicada y es de solo lectura."}
        </InlineAlert>
      ) : null}
      {publicationDetailsUnavailable ? (
        <InlineAlert variant="warning">
          {`El servidor confirmó la publicación del código ${publishedResult.code} en la revisión v${publishedResult.revisionVersion} (${publishedResult.publishedAt}). No se pudieron consultar los detalles completos de esa revisión. No se mostrarán como publicados los valores locales que quedaron en este formulario.`}
        </InlineAlert>
      ) : null}
      {revisionData.status === "discarded" ? (
        <InlineAlert variant="warning">
          El borrador está descartado. Puedes recuperarlo para volver a editarlo.
        </InlineAlert>
      ) : null}

      <CatalogWizard
        activeStep={step}
        completedSteps={completedSteps}
        hasCharacteristicsContent={!publicationDetailsUnavailable}
        hasImageContent={!publicationDetailsUnavailable}
        hasReviewContent={!publicationDetailsUnavailable}
        onChangeStep={revision.setStep}
        readOnly={readOnly}
        resourceKind={revisionData.resourceKind}
      />

      {step === "basics" && !publicationDetailsUnavailable ? (
        <CatalogBasicsStep
          busy={revision.busy}
          errors={state.errors}
          focusKey={revision.focusKey}
          inputs={state.inputs}
          onEdit={revision.edit}
          readOnly={readOnly}
          resourceKind={revisionData.resourceKind}
          revision={revisionData}
        />
      ) : null}

      {step === "characteristics" && !publicationDetailsUnavailable ? (
        <CatalogCharacteristicsStep
          busy={revision.busy}
          errors={state.errors}
          inputs={state.inputs}
          onEdit={revision.edit}
          query={query}
          readOnly={readOnly}
          resourceKind={revisionData.resourceKind}
          revision={revisionData}
        />
      ) : null}

      {step === "image" && !publicationDetailsUnavailable ? (
        revisionData.resourceKind === "guitar" ? (
          <CatalogGalleryStep
            busy={revision.busy}
            controller={revision.gallery}
            gallery={state.gallery}
            productName={state.inputs.model ?? state.inputs.name ?? ""}
            readOnly={readOnly}
            revision={revisionData}
            savedGallery={state.savedGallery}
          />
        ) : (
          <CatalogImageStep
            busy={revision.busy}
            canEdit={
              !readOnly &&
              revisionData.status === "open" &&
              revisionData.version >= 1 &&
              revision.creationRecovery === null
            }
            currentAsset={state.primaryAsset}
            image={revision.image}
            imageLink={state.inputs.imageLink}
            onRemoveImage={revision.removeImage}
            productName={state.inputs.model ?? state.inputs.name ?? ""}
            revision={revisionData}
            savedAsset={state.savedPrimaryAsset}
          />
        )
      ) : null}

      {step === "review" && !publicationDetailsUnavailable ? (
        <CatalogReviewStep
          currentAsset={state.primaryAsset}
          gallery={isGuitar ? state.gallery : null}
          galleryController={isGuitar ? revision.gallery : null}
          hasLocalFile={activeMedia.hasLocalFile}
          imageLink={state.inputs.imageLink}
          inputs={state.inputs}
          localPreviewUrl={isGuitar ? null : revision.image.localPreviewUrl}
          onChangeStep={revision.setStep}
          productName={state.inputs.model ?? state.inputs.name ?? ""}
          readOnly={readOnly}
          revision={revisionData}
          savedGallery={isGuitar ? state.savedGallery : null}
          savedAsset={state.savedPrimaryAsset}
        />
      ) : null}

      <CatalogEditorActions
        actionError={revision.actionError || state.errors?.message || ""}
        actionMessage={revision.actionMessage || ""}
        busy={revision.busy}
        busyMessage={activeMedia.uploading ? (isGuitar ? "Subiendo fotos…" : "Subiendo imagen…") : "Guardando cambios…"}
        canDiscard={canDiscard}
        canPublish={canPublish && !activeMedia.hasLocalFile}
        canRestore={canRestore}
        canSave={
          (revision.isDirty || revisionData.version === 0) &&
          revision.creationRecovery === null &&
          !activeMedia.hasLocalFile
        }
        creationRecovery={revision.creationRecovery}
        dirty={revision.isDirty}
        galleryMode={isGuitar && step === "image" && !publicationDetailsUnavailable}
        imageSelectionPending={activeMedia.hasLocalFile}
        onDiscard={() => setConfirmation("discard")}
        onOpenCreationRecovery={revision.openCreationRecovery}
        onPublish={handlePublish}
        onRestore={() => setConfirmation("restore")}
        onSave={() => void revision.save()}
        pendingPublication={revision.pendingPublication}
        readOnly={readOnly}
        revision={revisionData}
        saveButtonRef={saveButtonRef}
      />

      {navigationDialog}

      <CatalogConflictDialog
        conflict={revision.conflict}
        localGallery={state.gallery}
        localGalleryHasLocalFiles={revision.gallery.hasLocalFile}
        localInputs={state.inputs}
        onClose={revision.closeConflict}
        onRebase={revision.rebaseConflict}
        onReload={revision.reloadConflict}
        open={revision.conflict !== null}
        revision={revisionData}
        scopeKey={`${revisionData.id}:${revisionData.version}:${revision.conflict?.latestRevision?.id ?? ""}:${revision.conflict?.latestRevision?.version ?? ""}`}
      />

      {revision.creationRecovery ? (
        <Dialog
          open={!revision.creationRecovery.dialogDismissed}
          id="catalog-creation-recovery-dialog"
          title={
            revision.creationRecovery.phase === "found"
              ? "Revisar el primer guardado"
              : revision.creationRecovery.phase === "missing"
                ? "No se encontró el primer guardado"
                : "Confirmar el primer guardado"
          }
          description="La solicitud inicial puede haberse completado sin que el navegador recibiera la respuesta. Tus entradas locales se mantienen hasta que elijas cómo continuar."
          onClose={() => {
            if (!revision.busy) revision.closeCreationRecovery();
          }}
          closeOnBackdrop={false}
          initialFocusSelector="button"
          className="catalog-creation-recovery-dialog"
        >
          {revision.creationRecovery.phase === "checking" ||
          revision.creationRecovery.phase === "reconciling" ? (
            <p role="status" aria-live="polite">
              {revision.creationRecovery.phase === "checking"
                ? "Consultando la revisión con el mismo UUID…"
                : "Reconciliando la revisión elegida…"}
            </p>
          ) : null}

          {revision.creationRecovery.phase === "needs-read" ? (
            <>
              <p role="alert">
                {revision.creationRecovery.error ||
                  "No se pudo confirmar si el servidor creó el borrador. Antes de reintentar, consulta la revisión."}
              </p>
              <div className="catalog-editor-action-buttons">
                <button
                  className="catalog-admin-control catalog-editor-publish"
                  type="button"
                  disabled={revision.busy}
                  onClick={() => void revision.checkCreationRecovery()}
                >
                  Consultar el primer guardado
                </button>
                <button
                  className="catalog-admin-control"
                  type="button"
                  disabled={revision.busy}
                  onClick={revision.closeCreationRecovery}
                >
                  Volver a mis entradas
                </button>
              </div>
            </>
          ) : null}

          {revision.creationRecovery.phase === "missing" ? (
            <>
              <p role="status">
                La consulta no encontró una revisión para este UUID. Si reintentas, se enviará
                exactamente el contenido del primer guardado; las entradas modificadas desde
                entonces seguirán locales y sin guardar.
              </p>
              <div className="catalog-editor-action-buttons">
                <button
                  className="catalog-admin-control catalog-editor-publish"
                  type="button"
                  disabled={revision.busy}
                  onClick={() => void revision.retryInitialCreation()}
                >
                  Reintentar el contenido original
                </button>
                <button
                  className="catalog-admin-control"
                  type="button"
                  disabled={revision.busy}
                  onClick={revision.closeCreationRecovery}
                >
                  Volver a mis entradas
                </button>
              </div>
            </>
          ) : null}

          {revision.creationRecovery.phase === "found" &&
          revision.creationRecovery.revision ? (
            <>
              <dl className="catalog-creation-recovery-meta">
                <div>
                  <dt>Estado actual</dt>
                  <dd>
                    {revision.creationRecovery.revision.status === "open"
                      ? "Borrador abierto"
                      : revision.creationRecovery.revision.status === "discarded"
                        ? "Borrador descartado"
                        : "Publicado"}
                  </dd>
                </div>
                <div>
                  <dt>Código actual</dt>
                  <dd>{revision.creationRecovery.revision.code ?? "Sin código"}</dd>
                </div>
                <div>
                  <dt>Versión actual</dt>
                  <dd>v{revision.creationRecovery.revision.version}</dd>
                </div>
              </dl>
              {revision.creationRecovery.revision.publicationResult ? (
                <p role="status">
                  {`Publicación autoritativa: código ${revision.creationRecovery.revision.publicationResult.code}, revisión v${revision.creationRecovery.revision.publicationResult.revisionVersion}, ${revision.creationRecovery.revision.publicationResult.publishedAt}.`}
                </p>
              ) : null}
              <p>
                Esta es la revisión vigente, no se asumirá que es un borrador nuevo. Tus
                entradas locales todavía no se han reemplazado.
              </p>
              {revision.creationRecovery.revision.baselineData !== null &&
              state.inputs.code !== revision.creationRecovery.revision.data.code ? (
                <p className="catalog-conflict-warning" role="note">
                  Al conservar las entradas, se adoptará el código actual porque ya es
                  inmutable; los demás valores locales se mantendrán sin guardar.
                </p>
              ) : null}
              <div className="catalog-editor-action-buttons">
                {revision.creationRecovery.revision.status !== "published" ? (
                  <button
                    className="catalog-admin-control catalog-editor-publish"
                    type="button"
                    disabled={revision.busy}
                    onClick={() => void revision.keepLocalWithRecoveredRevision()}
                  >
                    {revision.creationRecovery.revision.status === "discarded"
                      ? "Recuperar y conservar mis entradas"
                      : "Conservar mis entradas en este borrador"}
                  </button>
                ) : (
                  <button
                    className="catalog-admin-control catalog-editor-publish"
                    type="button"
                    disabled={revision.busy}
                    onClick={() => void revision.keepLocalWithRecoveredRevision()}
                  >
                    Abrir para editar y conservar mis entradas
                  </button>
                )}
                <button
                  className="catalog-admin-control"
                  type="button"
                  disabled={revision.busy}
                  onClick={revision.useRecoveredRevision}
                >
                  Reemplazar mis entradas por esta revisión
                </button>
                <button
                  className="catalog-admin-control"
                  type="button"
                  disabled={revision.busy}
                  onClick={revision.closeCreationRecovery}
                >
                  Volver a mis entradas
                </button>
              </div>
            </>
          ) : null}
        </Dialog>
      ) : null}

      <Dialog
        open={confirmation !== null}
        id="catalog-lifecycle-confirmation"
        title={
          confirmation === "publish"
            ? "Confirmar cambio de disponibilidad"
            : confirmation === "discard"
              ? "Descartar borrador guardado"
              : "Recuperar borrador"
        }
        description={confirmationDescription}
        onClose={() => setConfirmation(null)}
        initialFocusSelector="[data-dialog-confirm]"
        className="catalog-lifecycle-dialog"
      >
        <div className="catalog-editor-action-buttons">
          <button
            className="catalog-admin-control"
            type="button"
            onClick={() => setConfirmation(null)}
          >
            Cancelar
          </button>
          {confirmation === "discard" ? (
            <DestructiveTextButton
              className="catalog-editor-discard"
              data-dialog-confirm="true"
              disabled={revision.busy}
              onClick={executeConfirmation}
            >
              Descartar borrador
            </DestructiveTextButton>
          ) : (
            <button
              className="catalog-admin-control catalog-editor-publish"
              type="button"
              data-dialog-confirm="true"
              disabled={revision.busy}
              onClick={executeConfirmation}
            >
              {confirmation === "publish" ? "Confirmar publicación" : "Confirmar recuperación"}
            </button>
          )}
        </div>
      </Dialog>
    </section>
  );
}

export default function AdminCatalogEditorPage({
  mode,
  section,
  resourceKind: fixedResourceKind = null,
}) {
  const location = useLocation();
  const params = useParams();
  const { status: authStatus, user, canManageCatalog } = useAuth();
  const accountScope = `${authStatus}:${user?.id ?? "anonymous"}:${user?.role ?? "none"}`;
  const currentLocationKey = locationKey(location);
  const recoveryHandoffRef = useRef(null);
  const [, setRecoveryHandoffRevision] = useState(0);
  const [selection, setSelection] = useState(null);
  const prepareRecoveryHandoff = useCallback(
    (handoff) => {
      recoveryHandoffRef.current =
        authStatus === "authenticated" &&
        canManageCatalog &&
        user?.id != null &&
        handoff?.accountScope === accountScope &&
        handoff?.section === section
          ? handoff
          : null;
      setRecoveryHandoffRevision((value) => value + 1);
    },
    [accountScope, authStatus, canManageCatalog, section, user?.id]
  );
  const consumeRecoveryHandoff = useCallback((handoff) => {
    if (recoveryHandoffRef.current === handoff) {
      recoveryHandoffRef.current = null;
      setRecoveryHandoffRevision((value) => value + 1);
    }
  }, []);

  useLayoutEffect(() => {
    const handoff = recoveryHandoffRef.current;
    if (!handoff) return;
    const accessChanged =
      handoff.accountScope !== accountScope ||
      authStatus !== "authenticated" ||
      !canManageCatalog ||
      user?.id == null;
    if (accessChanged) {
      recoveryHandoffRef.current = null;
      toast.info(
        "Se descartaron las entradas locales pendientes porque cambió o se perdió el acceso."
      );
      return;
    }
    if (
      handoff.section !== section ||
      (handoff.source !== currentLocationKey &&
        handoff.destination !== currentLocationKey)
    ) {
      recoveryHandoffRef.current = null;
    }
  }, [accountScope, authStatus, canManageCatalog, currentLocationKey, section, user?.id]);

  const pendingHandoff = recoveryHandoffRef.current;
  const recoveryHandoff =
    mode === "draft" &&
    pendingHandoff?.accountScope === accountScope &&
    pendingHandoff?.section === section &&
    pendingHandoff?.revisionId === params.revisionId &&
    pendingHandoff?.destination === currentLocationKey &&
    authStatus === "authenticated" &&
    canManageCatalog &&
    user?.id != null
      ? pendingHandoff
      : null;
  const parsed = useMemo(() => {
    try {
      return { query: parseCatalogQuery(location.search, section), invalid: false };
    } catch {
      return { query: DEFAULT_QUERY, invalid: true };
    }
  }, [location.search, section]);
  const returnPath = useMemo(
    () => buildCatalogReturnPath(section, parsed.query),
    [parsed.query, section]
  );

  let resourceKind = fixedResourceKind;
  if (mode === "edit" && fixedResourceKind === null) {
    resourceKind = params.resourceKind;
    if (!CATALOG_RESOURCE_KINDS.includes(resourceKind) || resourceKind === "guitar") {
      return (
        <section className="admin-panel catalog-editor-panel" role="alert">
          <h2>Tipo de recurso no válido</h2>
          <p>La ruta no identifica un cuerpo o componente permitido.</p>
          <Link className="catalog-admin-control" to={returnPath}>
            Volver al inventario
          </Link>
        </section>
      );
    }
  }

  if (mode === "new" && section === "components" && selection === null) {
    return (
      <section className="admin-panel catalog-editor-panel" aria-labelledby="catalog-editor-title">
        <div className="admin-panel__heading catalog-editor-heading">
          <div>
            <p className="admin-panel__eyebrow">Administración del catálogo · Componentes</p>
            <h2 id="catalog-editor-title">Nuevo componente</h2>
            <p className="catalog-editor-intro">
              Selecciona la categoría de la pieza que quieres agregar al catálogo.
            </p>
          </div>
          <Link className="catalog-admin-control catalog-editor-back" to={returnPath}>
            <span aria-hidden="true">←</span>Volver al inventario
          </Link>
        </div>
        {parsed.invalid ? (
          <p className="catalog-admin-query-notice" role="status">
            Se restablecieron los filtros no válidos. Solo se conservarán filtros permitidos.
          </p>
        ) : null}
        <CatalogResourcePicker onSelect={setSelection} />
      </section>
    );
  }

  const selectedResourceKind = selection?.resourceKind ?? resourceKind;
  const initialType = selection?.initialType ?? null;
  if (selectedResourceKind !== null && !CATALOG_RESOURCE_KINDS.includes(selectedResourceKind)) {
    return (
      <section className="admin-panel catalog-editor-panel" role="alert">
        <h2>Tipo de recurso no válido</h2>
        <Link className="catalog-admin-control" to={returnPath}>
          Volver al inventario
        </Link>
      </section>
    );
  }

  if (mode === "edit" && !params.code) {
    return (
      <section className="admin-panel catalog-editor-panel" role="alert">
        <h2>La ruta de edición no es válida</h2>
        <Link className="catalog-admin-control" to={returnPath}>
          Volver al inventario
        </Link>
      </section>
    );
  }

  return (
    <CatalogEditorForm
      key={`${mode}:${selectedResourceKind ?? "draft"}:${params.code ?? params.revisionId ?? "new"}:${initialType ?? ""}`}
      code={params.code ?? null}
      initialType={initialType}
      mode={mode}
      query={parsed.query}
      resourceKind={selectedResourceKind}
      revisionId={params.revisionId ?? null}
      recoveryHandoff={recoveryHandoff}
      onPrepareRecoveryHandoff={prepareRecoveryHandoff}
      onConsumeRecoveryHandoff={consumeRecoveryHandoff}
      section={section}
      focusInitialHeading={mode === "new" && selection !== null}
    />
  );
}
