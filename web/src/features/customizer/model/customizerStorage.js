import {
  STORAGE_KEYS,
  readStorageValue,
  removeStorageValue,
  writeStorageValue,
} from "../../../shared/storage/safeStorage.js";
import { isStableCode } from "../../../shared/api/responseValidation.js";
import { CUSTOMIZER_COMPONENT_CATEGORIES } from "./customizerStages.js";

const CUSTOMIZER_SCHEMA_VERSION = 2;
const MAX_CATEGORY_LENGTH = 50;
const CUSTOMIZER_STORAGE_KEY = STORAGE_KEYS.customizerAnonymous;
const CUSTOMIZER_CATEGORIES = new Set(CUSTOMIZER_COMPONENT_CATEGORIES);

const isRecord = (value) =>
  value !== null && typeof value === "object" && !Array.isArray(value);

const hasOwn = (value, property) =>
  Object.prototype.hasOwnProperty.call(value, property);

const hasExactKeys = (value, expectedKeys) => {
  const actualKeys = Object.keys(value);
  return (
    actualKeys.length === expectedKeys.length &&
    expectedKeys.every((key) => hasOwn(value, key))
  );
};

const isCategory = (value) =>
  typeof value === "string" &&
  value.length > 0 &&
  value.length <= MAX_CATEGORY_LENGTH &&
  value.trim() === value &&
  CUSTOMIZER_CATEGORIES.has(value);

const isSelectionMap = (value) => {
  if (!isRecord(value)) return false;
  const selectedCodes = new Set();
  for (const [category, componentCode] of Object.entries(value)) {
    if (
      !isCategory(category) ||
      !isStableCode(componentCode) ||
      selectedCodes.has(componentCode)
    ) {
      return false;
    }
    selectedCodes.add(componentCode);
  }
  return true;
};

const isLegacyCustomizerConfiguration = (value) =>
  isRecord(value) &&
  hasExactKeys(value, ["baseGuitarCode", "selections"]) &&
  (value.baseGuitarCode === null || isStableCode(value.baseGuitarCode)) &&
  isSelectionMap(value.selections);

export const isCustomizerConfiguration = (value) =>
  isRecord(value) &&
  hasExactKeys(value, ["bodyCode", "schemaVersion", "selections"]) &&
  value.schemaVersion === CUSTOMIZER_SCHEMA_VERSION &&
  (value.bodyCode === null || isStableCode(value.bodyCode)) &&
  isSelectionMap(value.selections);

const freezeConfiguration = (bodyCode, selections) => {
  const safeSelections = Object.freeze({ ...selections });
  return Object.freeze({
    schemaVersion: CUSTOMIZER_SCHEMA_VERSION,
    bodyCode,
    selections: safeSelections,
  });
};

export const toCustomizerConfiguration = (value) => {
  if (!isRecord(value) || !hasExactKeys(value, ["bodyCode", "selections"])) {
    return null;
  }
  if (
    (value.bodyCode !== null && !isStableCode(value.bodyCode)) ||
    !isSelectionMap(value.selections)
  ) {
    return null;
  }

  return freezeConfiguration(value.bodyCode, value.selections);
};

const isStoredCustomizerConfiguration = (value) =>
  isCustomizerConfiguration(value) || isLegacyCustomizerConfiguration(value);

export const readAnonymousCustomizerConfiguration = () => {
  const stored = readStorageValue(
    CUSTOMIZER_STORAGE_KEY,
    null,
    isStoredCustomizerConfiguration,
  );
  if (!stored) return null;
  if (!isLegacyCustomizerConfiguration(stored)) return stored;

  const migrated = freezeConfiguration(stored.baseGuitarCode, stored.selections);
  writeStorageValue(CUSTOMIZER_STORAGE_KEY, migrated);
  return migrated;
};

export const writeAnonymousCustomizerConfiguration = (configuration) => {
  const safeConfiguration = toCustomizerConfiguration(configuration);
  return safeConfiguration
    ? writeStorageValue(CUSTOMIZER_STORAGE_KEY, safeConfiguration)
    : false;
};

export const removeAnonymousCustomizerConfiguration = () =>
  removeStorageValue(CUSTOMIZER_STORAGE_KEY);
