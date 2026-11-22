import {
  CATALOG_COMPONENT_TYPES,
  assertCatalogResourceKind,
  assertCatalogUuid,
  assertPreservedCatalogImageLink,
  createEmptyCatalogInput,
  getCatalogFieldDescriptor,
  getCatalogFieldDescriptors,
  normalizeCatalogFieldEdit,
  validateComponentCompatibility,
  validateCatalogInput,
} from "./catalogFields.js";
import { mapCatalogError } from "./catalogMessages.js";
import { galleryEqual, validateGallery } from "../../../../shared/model/guitarGallery.js";

const isRecord = (value) =>
  value !== null &&
  typeof value === "object" &&
  !Array.isArray(value) &&
  (Object.getPrototypeOf(value) === Object.prototype ||
    Object.getPrototypeOf(value) === null);

const cloneValue = (value) => {
  if (Array.isArray(value)) return value.map(cloneValue);
  if (isRecord(value)) {
    return Object.fromEntries(
      Object.entries(value).map(([key, entry]) => [key, cloneValue(entry)])
    );
  }
  return value;
};

const createLocalRevision = (resourceKind) => {
  const uuid = globalThis.crypto?.randomUUID;
  if (typeof uuid !== "function") {
    throw new TypeError("Secure UUID generation is unavailable.");
  }
  return {
    id: assertCatalogUuid(uuid.call(globalThis.crypto)),
    resourceKind,
    status: "open",
    version: 0,
    isLocal: true,
  };
};

const assertRevisionForKind = (revision, resourceKind) => {
  if (!isRecord(revision)) throw new TypeError("Catalog revision is invalid.");
  assertCatalogUuid(revision.id);
  if (revision.resourceKind !== resourceKind) {
    throw new TypeError("Catalog revision kind does not match the form.");
  }
  if (!Number.isSafeInteger(revision.version) || revision.version < 1) {
    throw new TypeError("Catalog revision version is invalid.");
  }
  return revision;
};

const getRevisionAsset = (revision) =>
  revision?.primaryAsset == null ? null : cloneValue(revision.primaryAsset);

const emptyGallery = () => ({ photos: [], coverId: null });
const getRevisionGallery = (revision, kind) =>
  kind !== "guitar"
    ? null
    : revision?.gallery == null
      ? emptyGallery()
      : cloneValue(validateGallery(revision.gallery));

export const createCatalogFormState = (
  resourceKind,
  { revision = null, initialType = null, step = "details" } = {}
) => {
  const kind = assertCatalogResourceKind(resourceKind);
  if (typeof step !== "string" || step.length === 0) {
    throw new TypeError("Catalog form step is invalid.");
  }

  let currentRevision;
  let inputs;
  if (revision === null) {
    currentRevision = createLocalRevision(kind);
    inputs = createEmptyCatalogInput(kind, initialType);
  } else {
    currentRevision = cloneValue(assertRevisionForKind(revision, kind));
    if (!isRecord(currentRevision.data)) {
      throw new TypeError("Catalog revision data is invalid.");
    }
    inputs = cloneValue(currentRevision.data);
  }

  const primaryAsset = getRevisionAsset(currentRevision);
  const gallery = getRevisionGallery(currentRevision, kind);
  return {
    revision: currentRevision,
    inputs,
    savedInputs: cloneValue(inputs),
    primaryAsset,
    savedPrimaryAsset: cloneValue(primaryAsset),
    gallery,
    savedGallery: cloneValue(gallery),
    step,
    busy: false,
    errors: {},
    result: currentRevision.publicationResult ?? null,
    conflict: null,
  };
};

export const validateCatalogDraftSave = (state) => {
  const { resourceKind, galleryAvailable, baselineData } = state.revision;
  const normalized = validateCatalogInput(resourceKind, state.inputs, { mode: "draft" });
  const savedGallery = state.savedGallery;
  const savedCover = savedGallery?.photos.find(
    (photo) => photo.id === savedGallery.coverId
  );
  const hasSavedGalleryLink =
    resourceKind === "guitar" &&
    galleryAvailable === true &&
    Boolean(savedCover?.assetId) &&
    savedCover.assetId === state.savedPrimaryAsset?.id &&
    normalized.imageLink === state.savedInputs.imageLink;
  if (!hasSavedGalleryLink) {
    assertPreservedCatalogImageLink(resourceKind, normalized, baselineData);
  }
  return normalized;
};

const setFieldError = (errors, field, rule) => ({
  ...errors,
  [field]: [{ field, rule }],
});

const clearFieldError = (errors, field) => {
  const nextErrors = { ...errors };
  delete nextErrors[field];
  return nextErrors;
};

const validateEditedValue = (state, field, value, bodyOptions) => {
  const descriptor = getCatalogFieldDescriptor(state.revision.resourceKind, field);
  if (descriptor === null) return { valid: false, value, rule: "value_error.extra" };

  if (descriptor.fixedValue !== undefined && value !== descriptor.fixedValue) {
    return { valid: false, value: descriptor.fixedValue, rule: "value_error.const" };
  }
  const hasPublishedBaseline =
    state.revision.status === "published" || isRecord(state.revision.baselineData);
  const publishedValue =
    state.revision.status === "published"
      ? state.revision.data?.[field]
      : state.revision.baselineData?.[field];
  if (
    descriptor.editableAfterPublication === false &&
    hasPublishedBaseline &&
    value !== publishedValue
  ) {
    return {
      valid: false,
      value: state.inputs[field],
      rule: "catalog.field_immutable_after_publication",
    };
  }
  if (
    field === "type" &&
    value !== null &&
    !CATALOG_COMPONENT_TYPES.includes(value)
  ) {
    return { valid: false, value: state.inputs.type, rule: "value_error.enum" };
  }
  if (
    field === "type" &&
    descriptor.fixedOnNewRevision === true &&
    (state.revision.baselineData === null ||
      state.revision.baselineData === undefined) &&
    state.inputs.type !== null &&
    value !== state.inputs.type
  ) {
    return {
      valid: false,
      value: state.inputs.type,
      rule: "catalog.component_type_fixed_for_new_revision",
    };
  }
  if (
    field === "imageLink" &&
    value !== null &&
    value !== state.revision.baselineData?.imageLink
  ) {
    return {
      valid: false,
      value: state.inputs.imageLink,
      rule: "catalog.image_replacement_requires_asset",
    };
  }

  const nextInputs = { ...state.inputs, [field]: cloneValue(value) };
  const errors = clearFieldError(state.errors, field);
  if (
    state.revision.resourceKind === "component" &&
    (field === "type" || field === "compatibleBodyCodes")
  ) {
    const compatibility = validateComponentCompatibility(nextInputs, bodyOptions, {
      allowUnlisted: true,
    });
    if (!compatibility.valid) {
      return {
        valid: true,
        value,
        nextInputs,
        errors: setFieldError(
          errors,
          "compatibleBodyCodes",
          compatibility.fields[0]?.rule ?? "catalog.body_stage_incompatible"
        ),
      };
    }
    return { valid: true, value, nextInputs, errors: clearFieldError(errors, "compatibleBodyCodes") };
  }
  return { valid: true, value, nextInputs, errors };
};

const isValidAssetForRevision = (asset, revision) => {
  if (!isRecord(asset) || !isRecord(revision)) return false;
  try {
    return (
      assertCatalogUuid(asset.id) === asset.id &&
      assertCatalogUuid(asset.revisionId) === asset.revisionId &&
      asset.revisionId === revision.id
    );
  } catch {
    return false;
  }
};

export const createCatalogFormReducer = (resourceKind, options = {}) => {
  const kind = assertCatalogResourceKind(resourceKind);
  const initialType = options.initialType ?? null;

  return (state, action = {}) => {
    if (!isRecord(action) || typeof action.type !== "string") return state;

    switch (action.type) {
      case "LOAD": {
        if (action.revision === null || action.revision === undefined) {
          return createCatalogFormState(kind, {
            initialType: action.initialType ?? initialType,
            step: action.step ?? state?.step ?? "details",
          });
        }
        const nextState = createCatalogFormState(kind, {
          revision: action.revision,
          step: action.step ?? state?.step ?? "details",
        });
        if (action.inputs !== undefined) {
          nextState.inputs = cloneValue(action.inputs);
          nextState.savedInputs = cloneValue(action.inputs);
        }
        if (kind === "guitar" && action.gallery !== undefined) {
          try {
            nextState.gallery = cloneValue(validateGallery(action.gallery));
            nextState.savedGallery = cloneValue(nextState.gallery);
          } catch {
            return state;
          }
        }
        return nextState;
      }
      case "RECONCILE": {
        if (!isRecord(state?.inputs) || !isRecord(action.revision)) return state;
        let revision;
        try {
          revision = cloneValue(assertRevisionForKind(action.revision, kind));
        } catch {
          return { ...state, busy: false, errors: mapCatalogError(new TypeError(), kind) };
        }
        if (!isRecord(revision.data)) {
          return { ...state, busy: false, errors: mapCatalogError(new TypeError(), kind) };
        }
        const nextState = createCatalogFormState(kind, {
          revision,
          step: action.step ?? state.step ?? "basics",
        });
        const inputs = isRecord(action.inputs) ? action.inputs : state.inputs;
        nextState.inputs = cloneValue(inputs);
        nextState.savedInputs = cloneValue(revision.data);
        if (kind === "guitar") {
          const savedGallery = revision.gallery ?? nextState.gallery;
          const hasExplicitGallery = Object.prototype.hasOwnProperty.call(action, "gallery");
          const proposedGallery = hasExplicitGallery
            ? action.gallery ?? nextState.gallery
            : revision.gallery ?? state.gallery;
          try {
            nextState.gallery = cloneValue(validateGallery(proposedGallery));
            nextState.savedGallery = cloneValue(validateGallery(savedGallery));
          } catch {
            return state;
          }
        }
        return nextState;
      }
      case "EDIT": {
        if (!isRecord(state?.inputs) || !isRecord(state.revision)) return state;
        if (typeof action.field !== "string") return state;
        let value;
        try {
          value = normalizeCatalogFieldEdit(kind, action.field, action.value);
        } catch {
          return state;
        }
        const validation = validateEditedValue(
          state,
          action.field,
          value,
          action.bodyOptions
        );
        if (!validation.valid) {
          return {
            ...state,
            errors: setFieldError(state.errors, action.field, validation.rule),
          };
        }
        return {
          ...state,
          inputs: validation.nextInputs,
          errors: validation.errors,
          result: null,
          conflict: null,
        };
      }
      case "SET_STEP":
        return typeof action.step === "string" && action.step.length > 0
          ? { ...state, step: action.step }
          : state;
      case "SET_ASSET": {
        if (!isRecord(state?.revision)) return state;
        const asset = action.asset === undefined ? null : action.asset;
        if (asset !== null && !isValidAssetForRevision(asset, state.revision)) {
          return {
            ...state,
            errors: setFieldError(
              state.errors,
              "primary_asset_id",
              "catalog.asset_revision_mismatch"
            ),
          };
        }
        return {
          ...state,
          primaryAsset: cloneValue(asset),
          errors: clearFieldError(state.errors, "primary_asset_id"),
          result: null,
          conflict: null,
        };
      }
      case "SET_GALLERY": {
        if (
          kind !== "guitar" ||
          !isRecord(state?.revision) ||
          state.gallery === null ||
          (state.revision.galleryAvailable !== true && state.revision.isLocal !== true)
        ) {
          return state;
        }
        try {
          return {
            ...state,
            gallery: cloneValue(validateGallery(action.gallery)),
            result: null,
            conflict: null,
          };
        } catch {
          return state;
        }
      }
      case "SUBMIT_START":
        return { ...state, busy: true, errors: {}, result: null, conflict: null };
      case "SUBMIT_END":
        return state?.busy ? { ...state, busy: false } : state;
      case "SAVE_OK": {
        const revision = action.revision ?? state?.revision ?? null;
        if (
          revision !== null &&
          (!isRecord(state?.revision) ||
            revision.id !== state.revision.id ||
            revision.resourceKind !== kind)
        ) {
          return { ...state, busy: false, errors: mapCatalogError(new TypeError(), kind) };
        }
        const inputs = action.inputs ?? revision?.data ?? state?.inputs ?? {};
        const primaryAsset =
          action.primaryAsset !== undefined
            ? action.primaryAsset
            : revision?.primaryAsset ?? state?.primaryAsset ?? null;
        let gallery = state?.gallery ?? null;
        if (kind === "guitar") {
          const candidate = action.gallery ?? revision?.gallery;
          if (candidate !== null && candidate !== undefined) {
            try {
              gallery = cloneValue(validateGallery(candidate));
            } catch {
              return { ...state, busy: false, errors: mapCatalogError(new TypeError(), kind) };
            }
          }
        }
        return {
          ...state,
          revision: revision === null ? state.revision : cloneValue(revision),
          inputs: cloneValue(inputs),
          savedInputs: cloneValue(inputs),
          primaryAsset: cloneValue(primaryAsset),
          savedPrimaryAsset: cloneValue(primaryAsset),
          gallery,
          savedGallery: cloneValue(gallery),
          busy: false,
          errors: {},
          result: action.result ?? null,
          conflict: null,
        };
      }
      case "FAIL":
        return {
          ...state,
          busy: false,
          errors:
            action.errors ??
            (action.error ? mapCatalogError(action.error, kind) : {}),
          result: null,
        };
      case "CONFLICT":
        return {
          ...state,
          busy: false,
          errors:
            action.errors ??
            (action.error ? mapCatalogError(action.error, kind) : state.errors),
          result: null,
          conflict: action.conflict ?? action.error ?? null,
        };
      case "RESET_SCOPE":
        return createCatalogFormState(kind, {
          initialType: action.initialType ?? initialType,
          step: action.step ?? "details",
        });
      default:
        return state;
    }
  };
};

const semanticValue = (value) => {
  if (Array.isArray(value)) return value.map(semanticValue);
  if (isRecord(value)) {
    return Object.fromEntries(
      Object.keys(value)
        .sort()
        .map((key) => [key, semanticValue(value[key])])
    );
  }
  if (typeof value === "string" && value.trim() === "") return null;
  return value;
};

const semanticInputs = (resourceKind, inputs) => {
  const normalized = {};
  for (const descriptor of getCatalogFieldDescriptors(resourceKind)) {
    if (descriptor.fixedValue !== undefined) {
      normalized[descriptor.key] = descriptor.fixedValue;
    } else if (Object.prototype.hasOwnProperty.call(inputs, descriptor.key)) {
      const value = inputs[descriptor.key];
      normalized[descriptor.key] =
        descriptor.type === "code-list" && Array.isArray(value)
          ? [...value].sort()
          : value;
    } else if (descriptor.formDefault !== undefined) {
      normalized[descriptor.key] = descriptor.formDefault;
    } else {
      normalized[descriptor.key] = null;
    }
  }
  return semanticValue(normalized);
};

export const isCatalogFormDirty = (resourceKind, state) => {
  const kind = assertCatalogResourceKind(resourceKind);
  if (!isRecord(state) || !isRecord(state.inputs) || !isRecord(state.savedInputs)) {
    return false;
  }
  const inputsChanged =
    JSON.stringify(semanticInputs(kind, state.inputs)) !==
    JSON.stringify(semanticInputs(kind, state.savedInputs));
  const currentAssetId = state.primaryAsset?.id ?? null;
  const savedAssetId = state.savedPrimaryAsset?.id ?? null;
  const galleryChanged =
    kind === "guitar" && state.gallery !== null && state.savedGallery !== null
      ? !galleryEqual(state.gallery, state.savedGallery)
      : kind === "guitar" && state.gallery !== state.savedGallery;
  return inputsChanged || currentAssetId !== savedAssetId || galleryChanged;
};
