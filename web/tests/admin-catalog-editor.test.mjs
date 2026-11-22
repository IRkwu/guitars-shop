import test, { after, before } from "node:test";
import assert from "node:assert/strict";
import React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { createSsrLoader } from "./helpers/ssr.mjs";

let loader;
let Wizard;
let FormField;
let ResourcePicker;
let ReviewStep;
let GalleryStep;

before(async () => {
  const previousApiBaseUrl = process.env.VITE_API_BASE_URL;
  process.env.VITE_API_BASE_URL = "http://api.test";
  try {
    loader = await createSsrLoader();
    Wizard = (await loader.load("/src/features/admin/catalog/components/CatalogWizard.jsx")).default;
    FormField = (await loader.load("/src/shared/ui/forms/FormField.jsx")).default;
    ResourcePicker = (await loader.load(
      "/src/features/admin/catalog/components/CatalogResourcePicker.jsx"
    )).default;
    ReviewStep = (await loader.load(
      "/src/features/admin/catalog/components/CatalogReviewStep.jsx"
    )).default;
    GalleryStep = (await loader.load(
      "/src/features/admin/catalog/components/CatalogGalleryStep.jsx"
    )).default;
  } finally {
    if (previousApiBaseUrl === undefined) delete process.env.VITE_API_BASE_URL;
    else process.env.VITE_API_BASE_URL = previousApiBaseUrl;
  }
});

after(async () => {
  await loader?.close();
});

const galleryController = (overrides = {}) => ({
  capabilities: { available: true },
  capabilitiesError: "",
  capabilitiesStatus: "ready",
  canSelect: true,
  canUpload: false,
  hasLocalFile: false,
  pendingFiles: [],
  selectionError: "",
  uploading: false,
  validating: false,
  onFileChange() {},
  upload() {},
  remove() { return true; },
  setCover() { return true; },
  move() { return true; },
  editAlt() {},
  clearLocals() { return true; },
  retryCapabilities() {},
  ...overrides,
});

const galleryPhotos = (count) => Array.from({ length: count }, (_, index) => ({
  id: `legacy:${String(index + 1).repeat(64)}`,
  assetId: null,
  asset: null,
  imageLink: `https://example.test/guitar-${index + 1}.jpg`,
  altText: `Vista ${index + 1}`,
}));

const renderGallery = (props = {}) => renderToStaticMarkup(React.createElement(GalleryStep, {
  controller: galleryController(),
  gallery: { photos: [], coverId: null },
  savedGallery: null,
  revision: { galleryAvailable: true, id: "revision-1", status: "open", version: 1 },
  productName: "Fender Stratocaster",
  ...props,
}));

test("bloquea solo el selector al llegar a ocho y conserva subida y retiro local", () => {
  const photos = galleryPhotos(7);
  const localId = "local:00000000-0000-4000-8000-000000000001";
  photos.push({ id: localId, assetId: null, asset: null, imageLink: null, altText: "Puente" });
  const html = renderGallery({
    gallery: { photos, coverId: localId },
    controller: galleryController({
      canUpload: true,
      hasLocalFile: true,
      pendingFiles: [{ id: localId, name: "puente.png", previewUrl: "blob:puente", status: "local" }],
    }),
  });
  const picker = html.match(/<input\b[^>]*type="file"[^>]*>/)?.[0];
  const removePhoto = html.match(/<button\b[^>]*aria-label="Quitar local: foto 8"[^>]*>[\s\S]*?<\/button>/)?.[0];

  assert.ok(picker);
  assert.match(picker, /disabled=""/);
  assert.match(html, /Llegaste al máximo de 8 fotos/);
  assert.match(html, /Subir foto/);
  assert.match(html, /Quitar local/);
  assert.ok(removePhoto);
  assert.match(removePhoto, />Quitar local<\/span>/);
  assert.doesNotMatch(removePhoto, /disabled=""/);
  assert.doesNotMatch(html, /aria-label="Usar portada/);
});

test("muestra la descripción y nombra las acciones con su texto visible y la foto seleccionada", () => {
  const photos = galleryPhotos(2);
  const html = renderGallery({ gallery: { photos, coverId: null } });

  assert.match(html, /aria-pressed="true"/);
  assert.match(html, /alt="Vista 1"/);
  assert.match(html, /Texto alternativo/);
  assert.match(html, /aria-label="Usar portada: foto 1"[^>]*>[\s\S]*?>Usar portada<\/span>/);
  assert.match(html, /aria-label="Mover antes: foto 1"[^>]*>[\s\S]*?>Mover antes<\/span>/);
  assert.match(html, /aria-label="Mover después: foto 1"[^>]*>[\s\S]*?>Mover después<\/span>/);
  assert.match(html, /aria-label="Quitar foto 1"[^>]*>[\s\S]*?>Quitar foto<\/span>/);
});

test("muestra el selector deshabilitado al priorizar guardar el borrador nuevo", () => {
  const html = renderGallery({
    controller: galleryController({
      canSelect: true,
      capabilitiesError: "Respuesta técnica de la API",
      capabilitiesStatus: "error",
    }),
    revision: { galleryAvailable: false, id: "revision-1", status: "open", version: 0 },
  });
  const picker = html.match(/<input\b[^>]*type="file"[^>]*>/)?.[0];

  assert.ok(picker);
  assert.match(picker, /disabled=""/);
  assert.match(html, /Guarda el borrador para añadir fotos/);
  assert.match(html, /Guardar borrador/);
  assert.doesNotMatch(html, /Respuesta técnica de la API/);
  assert.doesNotMatch(html, /La galería no está disponible con esta versión del servidor/);

  const readOnlyHtml = renderGallery({
    revision: { galleryAvailable: true, id: "revision-1", status: "closed", version: 1 },
  });
  assert.doesNotMatch(readOnlyHtml, /type="file"/);
});

test("muestra error de subida recuperable con acciones para reintentar o retirar locales", () => {
  const localId = "local:00000000-0000-4000-8000-000000000002";
  const html = renderGallery({
    gallery: {
      photos: [{ id: localId, assetId: null, asset: null, imageLink: null, altText: "Vista lateral" }],
      coverId: localId,
    },
    controller: galleryController({
      canUpload: true,
      hasLocalFile: true,
      pendingFiles: [{
        id: localId,
        name: "lateral.png",
        previewUrl: "blob:lateral",
        status: "local",
        error: "No se pudo cargar el archivo.",
      }],
    }),
  });

  assert.match(html, /foto pendiente de subir/);
  assert.match(html, /No se pudo cargar el archivo/);
  assert.match(html, /Reintentar subida/);
  assert.match(html, /Quitar local/);
  assert.match(html, /Vista lateral/);
});

test("conserva cuatro pasos sin encabezado visual repetido", () => {
  const html = renderToStaticMarkup(React.createElement(Wizard, {
    activeStep: "characteristics",
    hasCharacteristicsContent: true,
    onChangeStep() {},
  }));

  assert.equal((html.match(/catalog-editor-wizard__step"/g) ?? []).length, 4);
  assert.match(html, /aria-current="step"/);
  assert.doesNotMatch(html, /Paso 2 de 4/);
  assert.doesNotMatch(html, /catalog-editor-wizard__panel/);
});

test("presenta nueve radios etiquetados y bloquea Continuar sin selección", async () => {
  const { CATALOG_COMPONENT_TYPES, CATALOG_COMPONENT_TYPE_LABELS } = await loader.load(
    "/src/features/admin/catalog/model/catalogFields.js"
  );
  const html = renderToStaticMarkup(React.createElement(ResourcePicker, {
    onSelect() {},
  }));
  const radioInputs = html.match(/<input\b[^>]*type="radio"[^>]*>/g) ?? [];
  const radioLabels = html.match(/<label\b[^>]*>[\s\S]*?<\/label>/g) ?? [];
  const expectedTypes = ["body", ...CATALOG_COMPONENT_TYPES];

  assert.equal(radioInputs.length, 9);
  assert.ok(radioInputs.every((input) => input.includes('name="catalog-resource-type"')));
  assert.equal(radioLabels.length, 9);
  for (const type of expectedTypes) {
    const option = radioLabels.find((label) => label.includes(`value="${type}"`));
    const label = type === "body" ? "Cuerpo" : CATALOG_COMPONENT_TYPE_LABELS[type];
    assert.ok(option, `radio ${type} debe estar dentro de su etiqueta`);
    assert.ok(option.includes(label), `radio ${type} debe mostrar la etiqueta ${label}`);
  }

  assert.doesNotMatch(html, /checked=""/);
  const continueButton = html.match(/<button\b[^>]*>[\s\S]*?<\/button>/g)
    ?.find((button) => button.includes("Continuar"));
  assert.ok(continueButton);
  assert.match(continueButton, /disabled=""/);
  assert.match(html, /Elige una categoría para habilitar Continuar y abrir Datos básicos\./);
});

test("conserva el aviso cuando el paso todavía no tiene contenido", () => {
  const html = renderToStaticMarkup(React.createElement(Wizard, {
    activeStep: "characteristics",
    onChangeStep() {},
  }));

  assert.match(html, /Este paso conservará tus cambios/);
});

test("solo cambia la etiqueta de fecha en guitarras", async () => {
  const { getCatalogFieldDescriptor } = await loader.load(
    "/src/features/admin/catalog/model/catalogFields.js"
  );

  assert.equal(getCatalogFieldDescriptor("guitar", "purchaseDate").label, "Fecha de ingreso");
  assert.equal(getCatalogFieldDescriptor("guitar", "purchaseDate").apiKey, "purchase_date");
  assert.equal(getCatalogFieldDescriptor("component", "purchaseDate").label, "Fecha de compra");
});

test("permite ubicar la ayuda después del control sin alterar el orden por defecto", () => {
  const renderField = (helpPosition) => renderToStaticMarkup(React.createElement(
    FormField,
    {
      helpPosition,
      helpText: "La categoría define las opciones disponibles.",
      id: "component-category",
      label: "Categoría",
    },
    React.createElement("select", { id: "component-category" },
      React.createElement("option", { value: "pickup" }, "Pastilla")
    )
  ));
  const helpId = 'id="component-category-help"';

  const afterHtml = renderField("after");
  assert.ok(afterHtml.indexOf("<label") < afterHtml.indexOf("<select"));
  assert.ok(afterHtml.indexOf("<select") < afterHtml.indexOf(helpId));
  assert.match(afterHtml, /aria-describedby="component-category-help"/);

  const defaultHtml = renderField(undefined);
  assert.ok(defaultHtml.indexOf("<label") < defaultHtml.indexOf(helpId));
  assert.ok(defaultHtml.indexOf(helpId) < defaultHtml.indexOf("<select"));
  assert.match(defaultHtml, /aria-describedby="component-category-help"/);
});

const componentInputs = (overrides = {}) => ({
  code: "crl-blade-3-way",
  salePrice: 42500,
  stock: 4,
  isActive: true,
  imageLink: null,
  name: "CRL cuchilla de 3 posiciones",
  type: "electronics",
  subtype: null,
  purchasePrice: null,
  description: "Selector de tres posiciones para guitarra eléctrica.",
  purchaseDate: null,
  brand: "CRL",
  material: null,
  compatibleBodyCodes: [],
  ...overrides,
});

const renderReview = (props) => renderToStaticMarkup(React.createElement(ReviewStep, {
  currentAsset: null,
  hasLocalFile: false,
  imageLink: null,
  localPreviewUrl: null,
  gallery: null,
  savedGallery: null,
  galleryController: null,
  onChangeStep() {},
  productName: "CRL cuchilla de 3 posiciones",
  readOnly: false,
  revision: {
    baselineData: null,
    baselineGallery: null,
    code: "crl-blade-3-way",
    primaryAsset: null,
    resourceKind: "component",
    status: "open",
    version: 1,
  },
  savedAsset: null,
  inputs: componentInputs(),
  ...props,
}));

test("abre Cambios con base pública y prepara la ficha en un panel asociado", () => {
  const inputs = componentInputs();
  const html = renderReview({
    inputs,
    revision: {
      baselineData: { ...inputs, salePrice: 38750 },
      baselineGallery: null,
      code: inputs.code,
      primaryAsset: null,
      resourceKind: "component",
      status: "open",
      version: 1,
    },
  });
  const changesTab = html.match(/<button\b[^>]*role="tab"[^>]*>Cambios \(1\)<\/button>/);
  const valuesTab = html.match(/<button\b[^>]*role="tab"[^>]*>Valores propuestos<\/button>/);

  assert.ok(changesTab);
  assert.match(changesTab[0], /aria-selected="true"/);
  assert.ok(valuesTab);
  assert.match(valuesTab[0], /aria-selected="false"/);
  const valuesPanelId = valuesTab[0].match(/aria-controls="([^"]+)"/)?.[1];
  assert.ok(valuesPanelId);
  const valuesPanel = html.match(new RegExp(`<section\\b[^>]*id="${valuesPanelId}"[^>]*>`))?.[0];
  assert.ok(valuesPanel);
  assert.match(valuesPanel, /hidden=""/);
  assert.match(html, /<th scope="col">Publicado<\/th>/);
  assert.match(html, /<th scope="col">Propuesto<\/th>/);
  assert.match(html, /SVG de referencia · sin foto propuesta/);
  assert.match(html, /#thumbnail/);
});

test("presenta la ficha de primera publicación y alertas compartidas ante stock inválido", () => {
  const html = renderReview({
    inputs: componentInputs({ stock: null }),
    revision: {
      baselineData: null,
      baselineGallery: null,
      code: null,
      primaryAsset: null,
      resourceKind: "component",
      status: "open",
      version: 0,
    },
  });

  assert.match(html, /Primera publicación/);
  assert.doesNotMatch(html, /role="tablist"/);
  assert.match(html, /Valores propuestos/);
  assert.match(html, /role="status"[^>]*aria-live="polite"/);
  assert.match(html, /Stock: Este campo es obligatorio para publicar\./);
  assert.match(html, /Corregir en Datos básicos/);
  assert.match(html, /Completa el stock para publicar\./);
});

test("muestra galería de guitarra con portada y cuenta su diferencia pública", () => {
  const photoId = `legacy:${"a".repeat(64)}`;
  const gallery = {
    photos: [{
      id: photoId,
      assetId: null,
      asset: null,
      imageLink: "https://example.test/stratocaster.jpg",
      altText: "Fender Stratocaster color vino",
    }],
    coverId: photoId,
  };
  const inputs = {
    code: "dev-aurora-s",
    salePrice: 419990,
    stock: 3,
    isActive: true,
    imageLink: null,
    model: "Fender Stratocaster",
    brand: "Fender",
    description: "Guitarra eléctrica en excelente estado y lista para tocar.",
    purchasePrice: 350000,
    liquidationPrice: null,
    purchaseDate: "2026-11-01",
    woodType: "Aliso",
    color: "Rojo vino",
    fretCount: 22,
    isCustom: false,
  };
  const html = renderReview({
    productName: inputs.model,
    inputs,
    gallery,
    savedGallery: gallery,
    galleryController: { hasLocalFile: false, pendingFiles: [] },
    revision: {
      baselineData: { ...inputs },
      baselineGallery: { photos: [], coverId: null },
      code: inputs.code,
      primaryAsset: null,
      resourceKind: "guitar",
      status: "open",
      version: 1,
    },
    readOnly: true,
  });

  assert.match(html, /Cambios \(1\)/);
  assert.match(html, /<th scope="row">Galería<\/th>/);
  assert.match(html, /src="https:\/\/example\.test\/stratocaster\.jpg"/);
  assert.match(html, /alt="Fender Stratocaster color vino"/);
  assert.match(html, /Portada/);
  assert.match(html, /Ver galería/);
  assert.match(html, /Ver datos básicos/);
});

test("distingue la retirada de foto pública de la foto guardada solo en el borrador", () => {
  const publicImageLink = "https://example.test/public-guitar.jpg";
  const draftAsset = { id: "draft-image-1" };
  const publicRemoval = renderReview({
    inputs: componentInputs(),
    revision: {
      baselineData: { ...componentInputs(), imageLink: publicImageLink },
      baselineGallery: null,
      code: "crl-blade-3-way",
      primaryAsset: null,
      resourceKind: "component",
      status: "open",
      version: 1,
    },
  });
  const draftImageRemoval = renderReview({
    inputs: componentInputs({ imageLink: publicImageLink }),
    imageLink: publicImageLink,
    savedAsset: draftAsset,
    revision: {
      baselineData: { ...componentInputs(), imageLink: publicImageLink },
      baselineGallery: null,
      code: "crl-blade-3-way",
      primaryAsset: draftAsset,
      resourceKind: "component",
      status: "open",
      version: 1,
    },
  });

  assert.match(publicRemoval, /Sin imagen propuesta; la imagen pública se quitará al publicar\./);
  assert.match(draftImageRemoval, /Imagen de borrador retirada; la foto pública se conserva\./);
  assert.doesNotMatch(draftImageRemoval, /Imagen del borrador; pendiente de publicar\./);
});

test("detalla cambios de texto y orden sin contar una foto local como propuesta", () => {
  const photoId = `legacy:${"c".repeat(64)}`;
  const localId = "local:00000000-0000-4000-8000-000000000000";
  const inputs = {
    code: "dev-aurora-s",
    salePrice: 419990,
    stock: 3,
    isActive: true,
    imageLink: null,
    model: "Fender Stratocaster",
    brand: "Fender",
    description: "Guitarra eléctrica en excelente estado y lista para tocar.",
    purchasePrice: 350000,
    liquidationPrice: null,
    purchaseDate: "2026-11-01",
    woodType: "Aliso",
    color: "Rojo vino",
    fretCount: 22,
    isCustom: false,
  };
  const beforePhoto = {
    id: photoId,
    assetId: null,
    asset: null,
    imageLink: "https://example.test/front.jpg",
    altText: "Guitarra frente",
  };
  const changedPhoto = { ...beforePhoto, altText: "Fender vista frontal" };
  const localPhoto = {
    id: localId,
    assetId: null,
    asset: null,
    imageLink: null,
    altText: "Foto local nueva",
  };
  const baselineGallery = { photos: [beforePhoto], coverId: photoId };
  const currentGallery = { photos: [changedPhoto, localPhoto], coverId: photoId };
  const html = renderReview({
    productName: inputs.model,
    inputs,
    gallery: currentGallery,
    savedGallery: baselineGallery,
    galleryController: {
      hasLocalFile: true,
      pendingFiles: [{ id: localId, previewUrl: "blob:pending-photo" }],
    },
    revision: {
      baselineData: { ...inputs },
      baselineGallery,
      code: inputs.code,
      primaryAsset: null,
      resourceKind: "guitar",
      status: "open",
      version: 1,
    },
  });

  assert.match(html, /Cambios \(1\)/);
  assert.match(html, /Texto alternativo de foto 1: “Guitarra frente” → “Fender vista frontal”/);
  assert.match(html, /foto local pendiente de subir/);
  const galleryRow = html.match(/<tr><th scope="row">Galería<\/th>[\s\S]*?<\/tr>/)?.[0];
  assert.ok(galleryRow);
  assert.doesNotMatch(galleryRow, /Foto local nueva/);
  const valuesTab = html.match(/<button\b[^>]*role="tab"[^>]*>Valores propuestos<\/button>/)?.[0];
  const valuesPanelId = valuesTab?.match(/aria-controls="([^"]+)"/)?.[1];
  const valuesPanel = valuesPanelId
    ? html.match(new RegExp(`<section\\b[^>]*id="${valuesPanelId}"[^>]*>[\\s\\S]*?<\\/section>`))?.[0]
    : null;
  assert.ok(valuesPanel);
  assert.match(valuesPanel, /1 foto · portada: foto 1 · archivo local pendiente de subir/);
  assert.doesNotMatch(valuesPanel, /2 fotos/);
});

test("compara el orden y el reemplazo de fotos en la misma posición", () => {
  const firstId = `legacy:${"d".repeat(64)}`;
  const secondId = `legacy:${"e".repeat(64)}`;
  const replacementId = `legacy:${"f".repeat(64)}`;
  const firstPhoto = {
    id: firstId,
    assetId: null,
    asset: null,
    imageLink: "https://example.test/front.jpg",
    altText: "Frente",
  };
  const secondPhoto = {
    id: secondId,
    assetId: null,
    asset: null,
    imageLink: "https://example.test/back.jpg",
    altText: "Parte trasera",
  };
  const replacementPhoto = {
    id: replacementId,
    assetId: null,
    asset: null,
    imageLink: "https://example.test/side.jpg",
    altText: "Vista lateral",
  };
  const inputs = {
    code: "dev-aurora-s",
    salePrice: 419990,
    stock: 3,
    isActive: true,
    imageLink: null,
    model: "Fender Stratocaster",
    brand: "Fender",
    description: "Guitarra eléctrica en excelente estado y lista para tocar.",
    purchasePrice: 350000,
    liquidationPrice: null,
    purchaseDate: "2026-11-01",
    woodType: "Aliso",
    color: "Rojo vino",
    fretCount: 22,
    isCustom: false,
  };
  const makeHtml = (baselineGallery, gallery) => renderReview({
    productName: inputs.model,
    inputs,
    gallery,
    savedGallery: gallery,
    galleryController: { hasLocalFile: false, pendingFiles: [] },
    revision: {
      baselineData: { ...inputs },
      baselineGallery,
      code: inputs.code,
      primaryAsset: null,
      resourceKind: "guitar",
      status: "open",
      version: 1,
    },
  });
  const orderHtml = makeHtml(
    { photos: [firstPhoto, secondPhoto], coverId: firstId },
    { photos: [secondPhoto, firstPhoto], coverId: firstId }
  );
  const replacementHtml = makeHtml(
    { photos: [firstPhoto], coverId: firstId },
    { photos: [replacementPhoto], coverId: replacementId }
  );

  assert.match(orderHtml, /Orden: “Parte trasera” pasa de foto 2 a 1/);
  assert.match(replacementHtml, /Foto 1: “Frente” → “Vista lateral” \(imagen reemplazada\)/);
});
