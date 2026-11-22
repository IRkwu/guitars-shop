import { useId, useMemo, useRef, useState } from "react";
import CatalogProductPreview from "./CatalogProductPreview.jsx";
import CatalogGallerySummary from "./CatalogGallerySummary.jsx";
import InlineAlert from "../../../../shared/ui/InlineAlert.jsx";
import { galleryEqual } from "../../../../shared/model/guitarGallery.js";
import { resolveCustomizerAsset } from "../../../customizer/assets/customizerAssetManifest.js";
import styles from "./CatalogReviewStep.module.css";
import {
  CATALOG_COMPONENT_TYPE_LABELS,
  getCatalogFieldDescriptors,
  validateCatalogInput,
} from "../model/catalogFields.js";
import {
  getCatalogFieldRuleMessage,
  mapCatalogError,
} from "../model/catalogMessages.js";

const CURRENCY_FORMAT = new Intl.NumberFormat("es-CL", {
  style: "currency",
  currency: "CLP",
  maximumFractionDigits: 0,
});

const CHARACTERISTIC_FIELDS = new Set([
  "subtype",
  "material",
  "compatibleBodyCodes",
  "stageRequirements",
  "woodType",
  "color",
  "fretCount",
]);
const IMAGE_RULES = new Set([
  "catalog.image_replacement_requires_asset",
  "catalog.asset_revision_mismatch",
]);

const isRecord = (value) =>
  value !== null && typeof value === "object" && !Array.isArray(value);

const semanticValue = (value) => {
  if (Array.isArray(value)) return value.map(semanticValue);
  if (isRecord(value)) {
    return Object.fromEntries(
      Object.keys(value)
        .sort()
        .map((key) => [key, semanticValue(value[key])])
    );
  }
  return typeof value === "string" && value.trim() === "" ? null : value;
};

const sameValue = (left, right) =>
  JSON.stringify(semanticValue(left)) === JSON.stringify(semanticValue(right));

const formatStageRequirements = (requirements) => {
  if (!isRecord(requirements)) return "Por completar";
  const entries = Object.entries(CATALOG_COMPONENT_TYPE_LABELS).flatMap(
    ([type, label]) => {
      const requirement = requirements[type];
      if (requirement === "required") return [`${label}: requerido`];
      if (requirement === "optional") return [`${label}: opcional`];
      return [];
    }
  );
  return entries.length ? entries.join(" · ") : "Sin etapas aplicables";
};

const formatValue = (descriptor, value) => {
  if (value === null || value === undefined || value === "") return "Por completar";
  if (descriptor.key === "type") {
    return CATALOG_COMPONENT_TYPE_LABELS[value] ?? String(value);
  }
  if (descriptor.key === "stageRequirements") return formatStageRequirements(value);
  if (descriptor.key === "compatibleBodyCodes") {
    if (!Array.isArray(value) || value.length === 0) return "Ninguno seleccionado";
    return (
      <ul className={styles.codes}>
        {value.map((code) => <li key={code}>{code}</li>)}
      </ul>
    );
  }
  if (descriptor.key === "isCustom") return value ? "Personalizada" : "Guitarra lista para venta";
  if (descriptor.type === "clp" && Number.isSafeInteger(value)) {
    return CURRENCY_FORMAT.format(value);
  }
  if (descriptor.type === "boolean") return value ? "Sí" : "No";
  if (Array.isArray(value)) return value.length ? value.join(", ") : "Ninguno seleccionado";
  if (typeof value === "object") return "Configuración definida";
  return String(value);
};

const getImageStatus = ({ currentAsset, imageLink, hasLocalFile, revision, savedAsset }) => {
  if (hasLocalFile) {
    return "Vista previa local, sin subir; este archivo no forma parte de la propuesta hasta que se suba.";
  }
  if (currentAsset?.id !== savedAsset?.id) {
    return currentAsset
      ? "Imagen subida; guarda el borrador antes de publicar."
      : "La eliminación de imagen aún no está guardada en el borrador.";
  }
  if (revision?.primaryAsset) {
    return "Imagen guardada en el borrador; pendiente de publicar.";
  }
  if (!sameValue(imageLink ?? null, revision?.baselineData?.imageLink ?? null)) {
    return imageLink
      ? "Imagen pública actualizada en el borrador; se reflejará al publicar."
      : "La imagen pública se quitará al publicar.";
  }
  if (imageLink) return "Imagen pública actual; no se modifica con este borrador.";
  return "Sin imagen propuesta; el recurso puede publicarse sin una imagen.";
};

const getProposedImageValue = ({ currentAsset, savedAsset, imageLink, revision }) => {
  if (currentAsset && currentAsset.id !== savedAsset?.id) {
    return "Imagen subida; todavía no está guardada en el borrador.";
  }
  if (!currentAsset && (savedAsset || revision?.primaryAsset)) {
    if (imageLink) return "Imagen de borrador retirada; la foto pública se conserva.";
    if (revision?.baselineData?.imageLink) {
      return "Imagen de borrador retirada; la foto pública se quitará al publicar.";
    }
    return "Imagen de borrador retirada; no queda una foto propuesta.";
  }
  if (currentAsset) return "Imagen guardada en el borrador; pendiente de publicar.";
  const baselineImage = revision?.baselineData?.imageLink ?? null;
  if (imageLink && !sameValue(imageLink, baselineImage)) {
    return "Imagen pública actualizada en el borrador.";
  }
  if (imageLink) return "Imagen pública actual; se conserva.";
  if (baselineImage) return "Sin imagen propuesta; la imagen pública se quitará al publicar.";
  return "Sin imagen propuesta.";
};

const getAvailabilityImpact = (inputs, baselineData) => {
  if (inputs?.isActive === null || inputs?.isActive === undefined) {
    return "Completa la disponibilidad para saber si el recurso quedará activo al publicar.";
  }
  if (inputs?.isActive === false) {
    if (!baselineData) return "El recurso nuevo se creará inactivo y no estará disponible en la venta pública.";
    return baselineData.isActive === false
      ? "El recurso seguirá inactivo y fuera de la venta pública."
      : "Al publicar, el recurso quedará inactivo y dejará de estar disponible en el catálogo público.";
  }
  if (baselineData?.isActive === false) {
    return "Al publicar, el recurso volverá a estar activo y disponible en el catálogo público.";
  }
  return baselineData
    ? "El recurso se mantendrá activo en el catálogo público."
    : "El recurso se creará activo y aparecerá en el catálogo público al publicarse.";
};

const descriptorsForReview = (resourceKind) =>
  getCatalogFieldDescriptors(resourceKind).filter(
    (descriptor) =>
      descriptor.key !== "imageLink" &&
      !["netPrice", "iva", "tax", "taxAmount"].includes(descriptor.key)
  );

const formatGallery = (gallery) => {
  const photos = Array.isArray(gallery?.photos) ? gallery.photos : [];
  if (photos.length === 0) return "Sin fotos";
  const coverIndex = photos.findIndex((photo) => photo.id === gallery.coverId);
  const cover = coverIndex >= 0 ? ` · portada: foto ${coverIndex + 1}` : "";
  return `${photos.length} ${photos.length === 1 ? "foto" : "fotos"}${cover}`;
};

const isLocalGalleryPhoto = (photo) =>
  typeof photo?.id === "string" && photo.id.startsWith("local:");

const comparableGallery = (gallery, ...fallbacks) => {
  const photos = Array.isArray(gallery?.photos)
    ? gallery.photos.filter((photo) => !isLocalGalleryPhoto(photo))
    : [];
  const photoIds = new Set(photos.map((photo) => photo.id));
  const fallbackCover = fallbacks
    .map((candidate) => candidate?.coverId)
    .find((coverId) => photoIds.has(coverId));
  const coverId = photoIds.has(gallery?.coverId)
    ? gallery.coverId
    : fallbackCover ?? photos[0]?.id ?? null;
  return { photos, coverId };
};

const safePhotoLabel = (photo, index) => {
  const source = typeof photo?.altText === "string"
    ? photo.altText.replace(/\s+/gu, " ").trim()
    : "";
  const label = Array.from(source);
  if (label.length === 0) return `Foto ${index + 1}`;
  return label.length > 56 ? `${label.slice(0, 55).join("").trimEnd()}…` : source;
};

const quoteLabel = (value) => `“${value}”`;

const galleryDifferences = (published, proposed) => {
  const beforePhotos = published?.photos ?? [];
  const afterPhotos = proposed?.photos ?? [];
  const beforeIndexes = new Map(beforePhotos.map((photo, index) => [photo.id, index]));
  const afterIndexes = new Map(afterPhotos.map((photo, index) => [photo.id, index]));
  const differences = [];
  const pairedBeforeIds = new Set();

  afterPhotos.forEach((photo, index) => {
    const beforeIndex = beforeIndexes.get(photo.id);
    if (beforeIndex !== undefined) {
      const beforePhoto = beforePhotos[beforeIndex];
      if (beforePhoto.assetId !== photo.assetId) {
        differences.push(
          `Foto ${index + 1}: imagen reemplazada por ${quoteLabel(safePhotoLabel(photo, index))}`
        );
      }
      if (beforePhoto.altText !== photo.altText) {
        differences.push(
          `Texto alternativo de foto ${beforeIndex + 1}: ${quoteLabel(safePhotoLabel(beforePhoto, beforeIndex))} → ${quoteLabel(safePhotoLabel(photo, index))}`
        );
      }
      if (beforeIndex !== index) {
        differences.push(
          `Orden: ${quoteLabel(safePhotoLabel(photo, index))} pasa de foto ${beforeIndex + 1} a ${index + 1}`
        );
      }
      return;
    }

    const replaced = beforePhotos[index] && !afterIndexes.has(beforePhotos[index].id)
      ? beforePhotos[index]
      : null;
    if (replaced) {
      pairedBeforeIds.add(replaced.id);
      differences.push(
        `Foto ${index + 1}: ${quoteLabel(safePhotoLabel(replaced, index))} → ${quoteLabel(safePhotoLabel(photo, index))} (imagen reemplazada)`
      );
    } else {
      differences.push(`Foto ${index + 1} añadida: ${quoteLabel(safePhotoLabel(photo, index))}`);
    }
  });

  beforePhotos.forEach((photo, index) => {
    if (!afterIndexes.has(photo.id) && !pairedBeforeIds.has(photo.id)) {
      differences.push(`Foto ${index + 1} retirada: ${quoteLabel(safePhotoLabel(photo, index))}`);
    }
  });

  if (published?.coverId !== proposed?.coverId) {
    const beforeIndex = beforePhotos.findIndex((photo) => photo.id === published?.coverId);
    const afterIndex = afterPhotos.findIndex((photo) => photo.id === proposed?.coverId);
    const beforeLabel = beforeIndex < 0 ? "Sin portada" : safePhotoLabel(beforePhotos[beforeIndex], beforeIndex);
    const afterLabel = afterIndex < 0 ? "Sin portada" : safePhotoLabel(afterPhotos[afterIndex], afterIndex);
    differences.push(`Portada: ${quoteLabel(beforeLabel)} → ${quoteLabel(afterLabel)}`);
  }

  const detailLimit = 4;
  return differences.length > detailLimit
    ? [...differences.slice(0, detailLimit), `y ${differences.length - detailLimit} cambios más`]
    : differences;
};

const getCorrectionStep = (field, rule) => {
  if (field === "imageLink" || IMAGE_RULES.has(rule)) return "image";
  if (CHARACTERISTIC_FIELDS.has(field)) return "characteristics";
  return "basics";
};

const STEP_LABELS = Object.freeze({
  basics: "Datos básicos",
  characteristics: "Características",
  image: "Imagen o galería",
});

function ValuesList({ descriptors, inputs, imageStatus, isGuitar, gallery, galleryController }) {
  return (
    <dl className={styles.valuesList}>
      {descriptors.map((descriptor) => (
        <div className={styles.valueRow} key={descriptor.key}>
          <dt>{descriptor.label}</dt>
          <dd>{formatValue(descriptor, inputs?.[descriptor.key])}</dd>
        </div>
      ))}
      <div className={styles.valueRow}>
        <dt>{isGuitar ? "Galería" : "Imagen"}</dt>
        <dd>
          {isGuitar
            ? `${formatGallery(gallery)}${galleryController?.hasLocalFile ? " · archivo local pendiente de subir" : ""}`
            : imageStatus}
        </dd>
      </div>
    </dl>
  );
}

function ComparisonTable({ changes, revision, inputs, mediaChange }) {
  const rows = changes.map((descriptor) => ({
    key: descriptor.key,
    label: descriptor.label,
    published: formatValue(descriptor, revision.baselineData?.[descriptor.key]),
    proposed: formatValue(descriptor, inputs?.[descriptor.key]),
  }));
  if (mediaChange) rows.push(mediaChange);

  if (rows.length === 0) {
    return <p className={styles.noChanges}>Sin cambios publicados en los valores actuales del borrador.</p>;
  }

  return (
    <div className={styles.comparisonFrame}>
      <table className={styles.comparisonTable}>
        <thead>
          <tr><th scope="col">Campo</th><th scope="col">Publicado</th><th scope="col">Propuesto</th></tr>
        </thead>
        <tbody>
          {rows.map((row) => (
            <tr key={row.key}>
              <th scope="row">{row.label}</th>
              <td data-label="Publicado">{row.published}</td>
              <td data-label="Propuesto">
                <span className={styles.arrow} aria-hidden="true">→</span>{row.proposed}
                {row.details?.length ? (
                  <ul className={styles.galleryDifferences}>
                    {row.details.map((detail, index) => <li key={`${index}-${detail}`}>{detail}</li>)}
                  </ul>
                ) : null}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

export default function CatalogReviewStep({
  currentAsset = null,
  hasLocalFile = false,
  imageLink = null,
  localPreviewUrl = null,
  gallery = null,
  savedGallery = null,
  galleryController = null,
  onChangeStep,
  productName,
  readOnly = false,
  revision,
  savedAsset = null,
  inputs,
}) {
  const descriptors = useMemo(
    () => descriptorsForReview(revision.resourceKind),
    [revision.resourceKind]
  );
  const validation = useMemo(() => {
    try {
      validateCatalogInput(revision.resourceKind, inputs, { mode: "publish" });
      return { fields: [], message: "" };
    } catch (error) {
      const mapped = mapCatalogError(error, revision.resourceKind);
      return { fields: mapped.fields, message: mapped.message };
    }
  }, [inputs, revision.resourceKind]);

  const hasBaseline = isRecord(revision.baselineData);
  const isGuitar = revision.resourceKind === "guitar";
  const [activeTab, setActiveTab] = useState(hasBaseline ? "changes" : "values");
  const tabRefs = useRef({});
  const tabId = useId();
  const valuesTabId = `${tabId}-values-tab`;
  const changesTabId = `${tabId}-changes-tab`;
  const valuesPanelId = `${tabId}-values-panel`;
  const changesPanelId = `${tabId}-changes-panel`;
  const changes = hasBaseline
    ? descriptors.filter(
        (descriptor) =>
          !sameValue(revision.baselineData?.[descriptor.key] ?? null, inputs?.[descriptor.key] ?? null)
      )
    : [];
  const imageStatus = getImageStatus({
    currentAsset,
    imageLink,
    hasLocalFile,
    revision,
    savedAsset,
  });
  const imageChange =
    !isGuitar &&
    hasBaseline &&
    (currentAsset?.id !== savedAsset?.id ||
      revision.primaryAsset != null ||
      !sameValue(revision.baselineData?.imageLink ?? null, imageLink ?? null));
  const hasGalleryBaseline =
    isGuitar && hasBaseline && revision.baselineGallery !== null && revision.baselineGallery !== undefined;
  const publishedGallery = hasGalleryBaseline
    ? comparableGallery(revision.baselineGallery)
    : null;
  const proposedGallery = isGuitar
    ? comparableGallery(gallery, savedGallery, revision.baselineGallery)
    : null;
  const galleryChange =
    hasGalleryBaseline && !galleryEqual(proposedGallery, publishedGallery);
  const mediaChange = imageChange
    ? {
        key: "image",
        label: "Imagen",
        published: revision.baselineData?.imageLink ? "Imagen pública actual" : "Sin imagen pública",
        proposed: getProposedImageValue({ currentAsset, savedAsset, imageLink, revision }),
      }
    : galleryChange
      ? {
          key: "gallery",
          label: "Galería",
          published: formatGallery(publishedGallery),
          proposed: `${formatGallery(proposedGallery)}${galleryController?.hasLocalFile ? " · foto local pendiente de subir; fuera de esta propuesta" : ""}`,
          details: galleryDifferences(publishedGallery, proposedGallery),
        }
      : null;
  const changeCount = changes.length + Number(Boolean(imageChange || galleryChange));
  const availabilityImpact = getAvailabilityImpact(inputs, hasBaseline ? revision.baselineData : null);
  const inactiveWarning = inputs?.isActive === false;
  const productTitle = productName || inputs?.model || inputs?.name || revision.code || "Producto de catálogo";
  const proposedPhotoExists = Boolean(
    (typeof localPreviewUrl === "string" && localPreviewUrl.startsWith("blob:")) ||
    currentAsset ||
    (typeof imageLink === "string" && imageLink.trim())
  );
  const referenceAsset = !isGuitar && !proposedPhotoExists
    ? resolveCustomizerAsset(revision.resourceKind === "component" ? inputs?.type : revision.resourceKind, revision.code ?? inputs?.code)
    : null;
  const publicationMessage = hasLocalFile
    ? "Sube o descarta el archivo local antes de guardar o publicar."
    : validation.fields.some((entry) => entry.field === "stock")
      ? "Completa el stock para publicar."
      : validation.fields.length > 0
        ? "Corrige los campos señalados para publicar."
        : readOnly
          ? "Esta revisión es de solo lectura."
          : "La publicación volverá a validar los datos en el servidor.";

  const handleTabKeyDown = (event) => {
    const keys = ["changes", "values"];
    const currentIndex = keys.indexOf(activeTab);
    let nextIndex = null;
    if (event.key === "ArrowRight") nextIndex = (currentIndex + 1) % keys.length;
    if (event.key === "ArrowLeft") nextIndex = (currentIndex - 1 + keys.length) % keys.length;
    if (event.key === "Home") nextIndex = 0;
    if (event.key === "End") nextIndex = keys.length - 1;
    if (nextIndex === null) return;
    event.preventDefault();
    const nextTab = keys[nextIndex];
    setActiveTab(nextTab);
    tabRefs.current[nextTab]?.focus();
  };

  return (
    <section className={styles.step} aria-labelledby={`${tabId}-title`}>
      <header className={styles.heading}>
        <h3 id={`${tabId}-title`}>Revisión antes de publicar</h3>
      </header>

      <div className={styles.layout}>
        <div className={styles.details}>
          <section className={styles.reviewCard} aria-label="Revisión del catálogo">
            {hasBaseline ? (
              <div className={styles.tabList} role="tablist" aria-label="Vista de revisión">
                <button
                  aria-controls={changesPanelId}
                  aria-selected={activeTab === "changes"}
                  className={styles.tab}
                  id={changesTabId}
                  onClick={() => setActiveTab("changes")}
                  onKeyDown={handleTabKeyDown}
                  ref={(element) => { tabRefs.current.changes = element; }}
                  role="tab"
                  tabIndex={activeTab === "changes" ? 0 : -1}
                  type="button"
                >
                  Cambios ({changeCount})
                </button>
                <button
                  aria-controls={valuesPanelId}
                  aria-selected={activeTab === "values"}
                  className={styles.tab}
                  id={valuesTabId}
                  onClick={() => setActiveTab("values")}
                  onKeyDown={handleTabKeyDown}
                  ref={(element) => { tabRefs.current.values = element; }}
                  role="tab"
                  tabIndex={activeTab === "values" ? 0 : -1}
                  type="button"
                >
                  Valores propuestos
                </button>
              </div>
            ) : (
              <div className={styles.firstPublication}>
                <h4>Valores propuestos</h4>
                <p>Primera publicación: este borrador todavía no tiene valores públicos para comparar.</p>
              </div>
            )}

            {hasBaseline ? (
              <>
                <section
                  aria-labelledby={changesTabId}
                  className={styles.tabPanel}
                  hidden={activeTab !== "changes"}
                  id={changesPanelId}
                  role="tabpanel"
                  tabIndex={0}
                >
                  <div className={styles.panelIntro}>
                    <h4>Cambios frente al catálogo</h4>
                    <p>Compara los valores publicados con la propuesta.</p>
                  </div>
                  <ComparisonTable
                    changes={changes}
                    inputs={inputs}
                    mediaChange={mediaChange}
                    revision={revision}
                  />
                </section>
                <section
                  aria-labelledby={valuesTabId}
                  className={styles.tabPanel}
                  hidden={activeTab !== "values"}
                  id={valuesPanelId}
                  role="tabpanel"
                  tabIndex={0}
                >
                  <div className={styles.panelIntro}>
                    <h4>Valores propuestos</h4>
                    <p>Ficha completa que se validará antes de publicar.</p>
                  </div>
                  <ValuesList
                    descriptors={descriptors}
                    gallery={proposedGallery}
                    galleryController={galleryController}
                    imageStatus={imageStatus}
                    inputs={inputs}
                    isGuitar={isGuitar}
                  />
                </section>
              </>
            ) : (
              <section aria-label="Valores propuestos" className={styles.tabPanel}>
                <ValuesList
                  descriptors={descriptors}
                  gallery={proposedGallery}
                  galleryController={galleryController}
                  imageStatus={imageStatus}
                  inputs={inputs}
                  isGuitar={isGuitar}
                />
              </section>
            )}

            <nav className={styles.editActions} aria-label="Accesos de edición del catálogo">
              <button className="catalog-admin-control" onClick={() => onChangeStep("basics")} type="button">
                {readOnly ? "Ver datos básicos" : "Editar datos básicos"}
              </button>
              <button className="catalog-admin-control" onClick={() => onChangeStep("characteristics")} type="button">
                {readOnly ? "Ver características" : "Editar características"}
              </button>
            </nav>
            <p className={styles.resourceCode}>
              <span>Código</span>
              <code>{revision.code ?? inputs?.code ?? "Por completar"}</code>
            </p>
          </section>

          {validation.fields.length > 0 ? (
            <InlineAlert variant="warning" className={styles.validationAlert}>
              <strong>Campos por completar o corregir</strong>
              <p>{validation.message || "Completa los campos requeridos antes de publicar."}</p>
              <ul>
                {validation.fields.map((entry, index) => {
                  const descriptor = descriptors.find(
                    (candidate) => candidate.key === entry.field || candidate.apiKey === entry.field
                  );
                  const fieldName = descriptor?.label ?? entry.field;
                  const correctionStep = getCorrectionStep(descriptor?.key ?? entry.field, entry.rule);
                  return (
                    <li key={`${entry.field}-${index}`}>
                      <span>{fieldName}: {getCatalogFieldRuleMessage(entry.rule)}</span>
                      {correctionStep ? (
                        <button
                          className={styles.correctionLink}
                          onClick={() => onChangeStep(correctionStep)}
                          type="button"
                        >
                          {readOnly ? "Ver en" : "Corregir en"} {STEP_LABELS[correctionStep]}
                        </button>
                      ) : null}
                    </li>
                  );
                })}
              </ul>
            </InlineAlert>
          ) : (
            <p className={styles.validationPassed} role="status">
              <span aria-hidden="true">✓</span>
              {readOnly ? "La revisión pasa la validación local." : "La validación local está satisfecha; el servidor validará al publicar."}
            </p>
          )}

          {revision.resourceKind === "body" ? (
            <InlineAlert variant="warning" className={styles.bodyAlert}>
              Los requisitos de etapas pueden bloquear la publicación si dejan componentes activos incompatibles; el servidor volverá a comprobarlos.
            </InlineAlert>
          ) : null}
        </div>

        <aside className={styles.aside} aria-label="Publicación y vista previa">
          <section className={styles.publicationCard} aria-labelledby={`${tabId}-publication-title`}>
            <h4 id={`${tabId}-publication-title`}>Publicación</h4>
            <dl className={styles.publicationInfo}>
              <div>
                <dt>Disponibilidad propuesta</dt>
                <dd className={inputs?.isActive === true ? styles.active : inputs?.isActive === false ? styles.inactive : styles.pending}>
                  {inputs?.isActive === true ? "Activo" : inputs?.isActive === false ? "Inactivo" : "Por completar"}
                </dd>
              </div>
            </dl>
            <p className={styles.publicationMessage}>{publicationMessage}</p>
            {inactiveWarning ? (
              <InlineAlert variant="warning" className={styles.availabilityAlert}>
                {availabilityImpact}
              </InlineAlert>
            ) : null}
          </section>

          {isGuitar ? (
            <div className={styles.galleryPreview}>
              <CatalogGallerySummary
                controller={galleryController}
                gallery={gallery}
                onEdit={() => onChangeStep("image")}
                productName={productTitle}
                readOnly={readOnly}
                revision={revision}
                savedGallery={savedGallery}
              />
            </div>
          ) : (
            <section className={styles.previewCard} aria-labelledby={`${tabId}-preview-title`}>
              <div className={styles.previewHeading}>
                <h4 id={`${tabId}-preview-title`}>Vista previa</h4>
                <button className="catalog-admin-control" onClick={() => onChangeStep("image")} type="button">
                  {readOnly ? "Ver imagen" : "Editar imagen"}
                </button>
              </div>
              {referenceAsset?.status !== "missing" && (referenceAsset?.thumbnailUrl ?? referenceAsset?.url) ? (
                <figure className={styles.referenceFigure}>
                  <img
                    alt={`Ilustración SVG de referencia para ${productTitle}`}
                    className={styles.referenceImage}
                    loading="lazy"
                    src={referenceAsset.thumbnailUrl ?? referenceAsset.url}
                  />
                  <figcaption>
                    <span>SVG de referencia · sin foto propuesta</span>
                    {hasLocalFile ? <span>La foto local está pendiente de subir.</span> : null}
                  </figcaption>
                </figure>
              ) : (
                <div className={styles.previewMedia}>
                  <CatalogProductPreview
                    asset={currentAsset}
                    imageLink={imageLink}
                    localPreviewUrl={localPreviewUrl}
                    status={imageStatus}
                    title={productTitle}
                  />
                </div>
              )}
            </section>
          )}
        </aside>
      </div>
    </section>
  );
}
