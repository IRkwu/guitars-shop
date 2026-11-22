import {
  getCartStorageKey,
  readStorageEventValue,
  readStorageValue,
  writeStorageValue,
} from "../../../shared/storage/safeStorage.js";
import {
  normalizeStoredItems,
  toPersistedItems,
} from "./cartReducer.js";

export const isCartStorageData = (value) =>
  Array.isArray(value) &&
  value.every((line) => {
    const normalized = normalizeStoredItems([line]);
    return normalized.length === 1;
  });

export const getCartKey = (ownerId) => getCartStorageKey(ownerId);

export const readCart = (ownerId) => {
  const key = getCartKey(ownerId);
  const storedItems = readStorageValue(key, [], isCartStorageData);
  return {
    key,
    items: normalizeStoredItems(storedItems),
  };
};

export const writeCart = (key, items) =>
  writeStorageValue(key, toPersistedItems(items));

export const readCartStorageEvent = (event, key) => {
  const result = readStorageEventValue(event, key, [], isCartStorageData);
  if (!result.handled) {
    return {
      handled: false,
      items: [],
    };
  }

  return {
    handled: true,
    items: normalizeStoredItems(result.value),
  };
};

export const cartStorageSignature = (items) =>
  JSON.stringify(toPersistedItems(items));
