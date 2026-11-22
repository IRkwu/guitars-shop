import assert from "node:assert/strict";
import test from "node:test";
import {
  createCatalogFormReducer,
  createCatalogFormState,
  isCatalogFormDirty,
  validateCatalogDraftSave,
} from "../src/features/admin/catalog/model/catalogFormState.js";
import { CatalogFieldValidationError } from "../src/features/admin/catalog/model/catalogFields.js";
import { mapCatalogError } from "../src/features/admin/catalog/model/catalogMessages.js";
import {
  moveGalleryPhoto,
  selectGalleryCover,
} from "../src/shared/model/guitarGallery.js";

const assetId = (number) =>
  `00000000-0000-4000-8000-${String(number).padStart(12, "0")}`;

const galleryFixture = () => ({
  photos: [1, 2].map((number) => ({
    id: `asset:${assetId(number)}`,
    assetId: assetId(number),
    asset: {
      id: assetId(number),
      revisionId: assetId(90),
      mimeType: "image/webp",
      byteSize: 100,
      width: 100,
      height: 100,
      previewPath: `/api/v1/admin/catalog/media/${assetId(number)}`,
    },
    imageLink: null,
    altText: "",
  })),
  coverId: `asset:${assetId(1)}`,
});

const guitarRevisionFixture = (overrides = {}) => ({
  id: assetId(90),
  resourceKind: "guitar",
  code: "gallery-aurora",
  status: "open",
  version: 3,
  data: {
    code: "gallery-aurora",
    model: "Gallery Aurora",
    brand: "Workshop",
    description: null,
    purchasePrice: null,
    salePrice: 399990,
    liquidationPrice: null,
    purchaseDate: null,
    woodType: null,
    imageLink: null,
    color: null,
    stock: 2,
    isCustom: false,
    isActive: true,
    fretCount: 22,
  },
  baselineData: null,
  baselineStock: null,
  primaryAsset: null,
  galleryAvailable: true,
  gallery: galleryFixture(),
  baselineGallery: null,
  createdAt: "2026-10-10T00:00:00Z",
  updatedAt: "2026-10-10T00:00:00Z",
  publicationResult: null,
  ...overrides,
});

test("gallery draft ordering stays dirty until SAVE_OK adopts the returned gallery", () => {
  const reducer = createCatalogFormReducer("guitar");
  const state = createCatalogFormState("guitar", { revision: guitarRevisionFixture() });
  const gallery = moveGalleryPhoto(state.gallery, state.gallery.photos[1].id, -1);
  const edited = reducer(state, { type: "SET_GALLERY", gallery });

  assert.equal(isCatalogFormDirty("guitar", edited), true);
  assert.equal(edited.gallery.coverId, state.gallery.coverId);
  assert.deepEqual(edited.savedGallery, state.savedGallery);

  const savedRevision = guitarRevisionFixture({ version: 4, gallery });
  const saved = reducer(edited, {
    type: "SAVE_OK",
    revision: savedRevision,
    inputs: savedRevision.data,
  });
  assert.deepEqual(saved.gallery, gallery);
  assert.deepEqual(saved.savedGallery, gallery);
  assert.equal(isCatalogFormDirty("guitar", saved), false);
});

test("RECONCILE preserves an explicit local gallery proposal without marking it saved", () => {
  const reducer = createCatalogFormReducer("guitar");
  const state = createCatalogFormState("guitar", { revision: guitarRevisionFixture() });
  const proposal = moveGalleryPhoto(state.gallery, state.gallery.photos[1].id, -1);
  const reconciledRevision = guitarRevisionFixture({
    version: 4,
    gallery: galleryFixture(),
  });
  const reconciled = reducer(state, {
    type: "RECONCILE",
    revision: reconciledRevision,
    inputs: state.inputs,
    gallery: proposal,
  });

  assert.deepEqual(reconciled.gallery, proposal);
  assert.deepEqual(reconciled.savedGallery, reconciledRevision.gallery);
  assert.equal(isCatalogFormDirty("guitar", reconciled), true);
});

test("body and component form state does not require or accept gallery edits", () => {
  for (const resourceKind of ["body", "component"]) {
    const state = createCatalogFormState(resourceKind);
    const reducer = createCatalogFormReducer(resourceKind);
    const next = reducer(state, {
      type: "SET_GALLERY",
      gallery: { photos: [], coverId: null },
    });

    assert.equal(state.gallery, null);
    assert.equal(state.savedGallery, null);
    assert.equal(next, state);
    assert.equal(isCatalogFormDirty(resourceKind, state), false);
  }
});

test("a saved managed cover can be saved again with new gallery and form changes", () => {
  const reducer = createCatalogFormReducer("guitar");
  const baselineData = { ...guitarRevisionFixture().data };
  delete baselineData.imageLink;
  const initial = createCatalogFormState("guitar", {
    revision: guitarRevisionFixture({ version: 1, baselineData }),
  });
  const savedGallery = galleryFixture();
  const savedCover = savedGallery.photos[0];
  const imageLink = `http://localhost:8000/api/v1/catalog/media/${savedCover.assetId}`;
  const savedRevision = guitarRevisionFixture({
    version: 2,
    data: { ...guitarRevisionFixture().data, imageLink },
    baselineData,
    primaryAsset: savedCover.asset,
    gallery: savedGallery,
  });
  const saved = reducer(initial, {
    type: "SAVE_OK",
    revision: savedRevision,
  });
  assert.equal(saved.revision.version, 2);
  assert.equal(saved.revision.status, "open");
  assert.equal(Object.hasOwn(saved.revision.baselineData, "imageLink"), false);
  assert.equal(saved.savedPrimaryAsset.id, savedCover.assetId);
  assert.equal(saved.savedInputs.imageLink, imageLink);
  const proposedGallery = selectGalleryCover(
    saved.gallery,
    saved.gallery.photos[1].id
  );
  const withGalleryChange = reducer(saved, {
    type: "SET_GALLERY",
    gallery: proposedGallery,
  });
  const proposal = reducer(withGalleryChange, {
    type: "EDIT",
    field: "salePrice",
    value: 429990,
  });

  const normalized = validateCatalogDraftSave(proposal);
  assert.deepEqual(normalized, proposal.inputs);
  assert.equal(normalized.salePrice, 429990);
  assert.equal(normalized.imageLink, imageLink);
  assert.equal(proposal.savedGallery.coverId, savedCover.id);
  assert.equal(proposal.gallery.coverId, savedGallery.photos[1].id);
  assert.equal(isCatalogFormDirty("guitar", proposal), true);

  assert.throws(
    () =>
      validateCatalogDraftSave({
        ...proposal,
        inputs: {
          ...proposal.inputs,
          imageLink: "https://example.test/manual-cover.webp",
        },
      }),
    (error) =>
      error.name === "CatalogFieldValidationError" &&
      error.fields.some(
        ({ field, rule }) =>
          field === "imageLink" &&
          rule === "catalog.image_replacement_requires_asset"
      )
  );

  const legacyImageLink = "https://example.test/legacy-cover.webp";
  const legacyState = createCatalogFormState("guitar", {
    revision: guitarRevisionFixture({
      version: 2,
      data: { ...guitarRevisionFixture().data, imageLink: legacyImageLink },
      baselineData: { imageLink: legacyImageLink },
      primaryAsset: null,
      gallery: null,
      galleryAvailable: false,
    }),
  });
  assert.equal(
    validateCatalogDraftSave(legacyState).imageLink,
    legacyImageLink
  );
});

test("catalog field errors include field labels and rule messages", () => {
  const localError = mapCatalogError(
    new CatalogFieldValidationError([
      { field: "brand", rule: "value_error.any_str.min_length" },
      { field: "fretCount", rule: "value_error.number.not_ge" },
    ]),
    "guitar"
  );

  assert.equal(
    localError.message,
    "Marca. El texto es más corto que el mínimo permitido. Cantidad de trastes. El valor es menor que el mínimo permitido."
  );
  assert.deepEqual(localError.fields, [
    { field: "brand", rule: "value_error.any_str.min_length" },
    { field: "fret_count", rule: "value_error.number.not_ge" },
  ]);

  const payloadError = mapCatalogError(
    {
      code: "catalog_payload_invalid",
      status: 422,
      details: {
        reason: "invalid_payload",
        fields: [
          { field: "brand", rule: "value_error.any_str.min_length" },
          { field: "fret_count", rule: "value_error.number.not_ge" },
        ],
      },
    },
    "guitar"
  );
  assert.equal(payloadError.message, localError.message);
  assert.deepEqual(payloadError.fields, localError.fields);

  assert.equal(
    mapCatalogError(new CatalogFieldValidationError([]), "guitar").message,
    "No se pudieron validar los datos del catálogo"
  );
  assert.equal(
    mapCatalogError(
      {
        code: "catalog_payload_invalid",
        status: 422,
        details: { reason: "invalid_payload", fields: [] },
      },
      "guitar"
    ).message,
    "Los datos del catálogo están incompletos o no son válidos."
  );
});
