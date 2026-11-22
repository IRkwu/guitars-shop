import { useEffect, useMemo, useState } from "react";
import Dialog from "../../../../shared/ui/Dialog.jsx";
import { getCatalogFieldDescriptors } from "../model/catalogFields.js";
import CatalogGalleryConflict from "./CatalogGalleryConflict.jsx";
import { galleryEqual } from "../../../../shared/model/guitarGallery.js";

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

const describeValue = (value) => {
  if (value === null || value === undefined || value === "") return "Sin valor";
  if (typeof value === "boolean") return value ? "Sí" : "No";
  if (Array.isArray(value)) return value.length > 0 ? value.join(", ") : "Sin elementos";
  if (typeof value === "object") {
    return Object.entries(value)
      .map(([key, entry]) => `${key}: ${entry}`)
      .join(" · ") || "Sin valor";
  }
  return String(value);
};

export default function CatalogConflictDialog({
  conflict,
  localGallery,
  localGalleryHasLocalFiles = false,
  localInputs,
  onClose,
  onRebase,
  onReload,
  open = false,
  revision,
  scopeKey = "",
}) {
  const [reviewStarted, setReviewStarted] = useState(false);
  const [choices, setChoices] = useState({});
  const [galleryChoice, setGalleryChoice] = useState(null);
  const [confirmReload, setConfirmReload] = useState(false);
  const latestRevision = conflict?.latestRevision ?? null;
  const detail = conflict?.detail ?? null;
  const kind = latestRevision?.resourceKind ?? revision?.resourceKind;
  const isGuitar = kind === "guitar";
  const hasLocalGalleryFiles = Boolean(
    localGalleryHasLocalFiles || localGallery?.photos?.some((photo) => photo.id.startsWith("local:"))
  );
  const exactOpenRevision = Boolean(
    latestRevision?.status === "open" &&
      detail?.openRevision?.status === "open" &&
      detail.openRevision.id === latestRevision.id &&
      detail.openRevision.version === latestRevision.version &&
      detail.openRevision.resourceKind === latestRevision.resourceKind &&
      detail.openRevision.code === latestRevision.code
  );

  useEffect(() => {
    setReviewStarted(false);
    setChoices({});
    setGalleryChoice(null);
    setConfirmReload(false);
  }, [conflict, open, latestRevision?.id, latestRevision?.version, scopeKey]);

  const comparisons = useMemo(() => {
    if (!kind || !latestRevision) return [];
    const descriptors = getCatalogFieldDescriptors(kind);
    const currentData = detail?.liveData ?? latestRevision.data;
    const latestDraftData = latestRevision.data;
    const baselineData = revision?.baselineData ?? {};
    return descriptors
      .map((descriptor) => {
        const baseline = baselineData[descriptor.key] ?? null;
        const current = currentData?.[descriptor.key] ?? null;
        const latestDraft = latestDraftData?.[descriptor.key] ?? null;
        const proposed = localInputs?.[descriptor.key] ?? null;
        const differs =
          !equalValue(current, latestDraft) ||
          !equalValue(current, proposed) ||
          !equalValue(latestDraft, proposed);
        return { descriptor, baseline, current, latestDraft, proposed, differs };
      })
      .filter((entry) => entry.differs);
  }, [detail, kind, latestRevision, localInputs, revision]);

  const needsChoice = detail !== null && comparisons.length > 0;
  const allChoicesSelected = comparisons.every((entry) => choices[entry.descriptor.key]);
  const gallerySourcesAvailable = Boolean(
    isGuitar &&
      detail?.galleryAvailable === true &&
      latestRevision?.galleryAvailable === true &&
      detail.liveGallery &&
      latestRevision.gallery
  );
  const galleryNeedsChoice = Boolean(
    gallerySourcesAvailable &&
      localGallery &&
      (!galleryEqual(detail.liveGallery, latestRevision.gallery) ||
        !galleryEqual(detail.liveGallery, localGallery) ||
        !galleryEqual(latestRevision.gallery, localGallery))
  );
  const galleryUnavailableWithChanges = Boolean(
    isGuitar &&
      latestRevision?.galleryAvailable === true &&
      !gallerySourcesAvailable &&
      localGallery &&
      (!galleryEqual(localGallery, latestRevision.gallery) ||
        (revision?.baselineGallery && !galleryEqual(revision.baselineGallery, localGallery)))
  );
  const galleryBlockedMessage = hasLocalGalleryFiles
    ? "Sube o retira las fotos locales antes de rebasar; no se enviarán archivos locales al servidor."
    : galleryUnavailableWithChanges
      ? "No se pudo consultar la galería publicada actual. Recarga la revisión o vuelve a intentarlo antes de resolver cambios de galería."
      : "";
  const canRebase =
    reviewStarted &&
    detail?.currentLiveToken &&
    exactOpenRevision &&
    (!needsChoice || allChoicesSelected) &&
    (!galleryNeedsChoice || galleryChoice !== null) &&
    !hasLocalGalleryFiles &&
    !galleryUnavailableWithChanges;

  const choose = (field, value) => {
    setChoices((current) => ({ ...current, [field]: value }));
  };

  const rebase = () => {
    if (!canRebase) return;
    const resolvedData = { ...latestRevision.data };
    for (const comparison of comparisons) {
      const source = choices[comparison.descriptor.key];
      if (source === "current") {
        resolvedData[comparison.descriptor.key] = comparison.current;
      } else if (source === "proposed") {
        resolvedData[comparison.descriptor.key] = comparison.proposed;
      }
    }
    const resolvedGallery =
      !isGuitar || !latestRevision.galleryAvailable
        ? undefined
        : galleryNeedsChoice
          ? galleryChoice === "current"
            ? detail.liveGallery
            : galleryChoice === "draft"
              ? latestRevision.gallery
              : localGallery
          : latestRevision.gallery;
    onRebase(resolvedData, resolvedGallery === undefined ? {} : { gallery: resolvedGallery });
  };

  return (
    <>
      <Dialog
        open={open}
        id="catalog-conflict-dialog"
        title="Revisar conflicto del borrador"
        description="El servidor cambió desde que se abrió este formulario. Tus entradas locales se conservan hasta que elijas cómo continuar."
        onClose={onClose}
        closeOnBackdrop={false}
        initialFocusSelector="button"
        className="catalog-conflict-dialog"
      >
        <div className="catalog-conflict-body">
          <p className="catalog-editor-inline-error" role="status">
            {conflict?.message ?? "Revisa las versiones antes de continuar."}
          </p>

          {latestRevision ? (
            <dl className="catalog-conflict-meta">
              <div>
                <dt>Versión local abierta</dt>
                <dd>{revision?.version ?? "—"}</dd>
              </div>
              <div>
                <dt>Último borrador guardado</dt>
                <dd>v{latestRevision.version}</dd>
              </div>
              {detail ? (
                <div>
                  <dt>Revisión del catálogo actual</dt>
                  <dd>Consultada ahora</dd>
                </div>
              ) : null}
            </dl>
          ) : (
            <p role="status">
              No se pudo consultar una versión más reciente. No se intentará sobrescribirla.
            </p>
          )}

          {conflict?.fetchError ? (
            <p className="catalog-editor-inline-error" role="alert">
              {`No se pudo cargar la versión actual: ${conflict.fetchError}`}
            </p>
          ) : null}

          {detail && latestRevision?.status === "open" && !exactOpenRevision ? (
            <p className="catalog-conflict-warning" role="alert">
              La revisión abierta consultada no coincide con el UUID y la versión más recientes.
              El rebase queda bloqueado hasta confirmar una coincidencia exacta.
            </p>
          ) : null}

          {latestRevision && comparisons.length > 0 ? (
            <div className="catalog-conflict-comparison">
              <h3>Diferencias detectadas</h3>
              <p>
                Revisa los valores base, el borrador más reciente y tus entradas antes de
                resolver cada campo.
              </p>
              <div className="catalog-conflict-table-wrap">
                <table className="catalog-conflict-table">
                  <thead>
                    <tr>
                      <th scope="col">Campo</th>
                      <th scope="col">Base</th>
                      <th scope="col">
                        {detail ? "Actual publicado" : "Datos actuales de la revisión"}
                      </th>
                      <th scope="col">Último borrador</th>
                      <th scope="col">Tu propuesta</th>
                    </tr>
                  </thead>
                  <tbody>
                    {comparisons.map(({ descriptor, baseline, current, latestDraft, proposed }) => (
                      <tr key={descriptor.key}>
                        <th scope="row">{descriptor.label}</th>
                        <td>{describeValue(baseline)}</td>
                        <td>{describeValue(current)}</td>
                        <td>{describeValue(latestDraft)}</td>
                        <td>{describeValue(proposed)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>

              {reviewStarted ? (
                <div className="catalog-conflict-choices">
                  <h3>Elige el valor para cada diferencia</h3>
                  {comparisons.map(({ descriptor, current, latestDraft, proposed }) => (
                    <fieldset className="catalog-conflict-choice" key={descriptor.key}>
                      <legend>{descriptor.label}</legend>
                      <label>
                        <input
                          type="radio"
                          name={`catalog-conflict-${descriptor.key}`}
                          value="current"
                          checked={choices[descriptor.key] === "current"}
                          onChange={() => choose(descriptor.key, "current")}
                        />
                        <span>Actual publicado: {describeValue(current)}</span>
                      </label>
                      <label>
                        <input
                          type="radio"
                          name={`catalog-conflict-${descriptor.key}`}
                          value="draft"
                          checked={choices[descriptor.key] === "draft"}
                          onChange={() => choose(descriptor.key, "draft")}
                        />
                        <span>Último borrador: {describeValue(latestDraft)}</span>
                      </label>
                      <label>
                        <input
                          type="radio"
                          name={`catalog-conflict-${descriptor.key}`}
                          value="proposed"
                          checked={choices[descriptor.key] === "proposed"}
                          onChange={() => choose(descriptor.key, "proposed")}
                        />
                        <span>Mi propuesta: {describeValue(proposed)}</span>
                      </label>
                    </fieldset>
                  ))}
                </div>
              ) : null}
            </div>
          ) : latestRevision ? (
            <p role="status">
              No hay diferencias de campo en los datos comparados. Aun así, vuelve a revisar
              la versión y el estado antes de rebasar.
            </p>
          ) : null}

          {isGuitar && latestRevision ? (
            <CatalogGalleryConflict
              baseline={revision?.baselineGallery ?? null}
              blockedMessage={galleryBlockedMessage}
              choice={galleryChoice}
              disabled={hasLocalGalleryFiles || Boolean(galleryBlockedMessage)}
              draft={latestRevision.gallery ?? null}
              live={detail?.liveGallery ?? null}
              needsChoice={galleryNeedsChoice}
              onChoice={setGalleryChoice}
              proposed={localGallery ?? null}
            />
          ) : null}

          {!detail ? (
            <p className="catalog-conflict-warning" role="note">
              El rebase requiere una lectura actual del recurso y su token exacto. Puedes
              recargar el borrador más reciente cuando confirmes que quieres descartar tus
              entradas locales.
            </p>
          ) : null}

          <div className="catalog-editor-action-buttons">
            {latestRevision ? (
              <button
                className="catalog-admin-control"
                type="button"
                onClick={() => setConfirmReload(true)}
              >
                Recargar borrador…
              </button>
            ) : null}
            {detail && latestRevision?.status === "open" && !reviewStarted ? (
              <button
                className="catalog-admin-control"
                type="button"
                onClick={() => setReviewStarted(true)}
              >
                Revisar conflicto
              </button>
            ) : null}
            {detail && latestRevision?.status === "open" && reviewStarted ? (
              <button
                className="catalog-admin-control catalog-editor-publish"
                type="button"
                disabled={!canRebase}
                onClick={rebase}
              >
                Rebasar valores y galería revisados
              </button>
            ) : null}
            <button className="catalog-admin-control" type="button" onClick={onClose}>
              Volver al formulario
            </button>
          </div>
        </div>
      </Dialog>

      <Dialog
        open={confirmReload}
        id="catalog-conflict-reload-confirm"
        title="Recargar el último borrador"
        description="Esta acción reemplazará los valores locales sin guardar por la revisión cargada ahora."
        onClose={() => setConfirmReload(false)}
        initialFocusSelector="[data-dialog-confirm]"
        className="catalog-conflict-confirm"
      >
        <div className="catalog-editor-action-buttons">
          <button
            className="catalog-admin-control"
            type="button"
            onClick={() => setConfirmReload(false)}
          >
            Cancelar
          </button>
          <button
            className="catalog-admin-control catalog-editor-publish"
            type="button"
            data-dialog-confirm="true"
            disabled={!latestRevision}
            onClick={() => {
              setConfirmReload(false);
              onReload();
            }}
          >
            Confirmar y recargar
          </button>
        </div>
      </Dialog>
    </>
  );
}
