export const STORAGE_SCHEMA_VERSION = 1;
export const STORAGE_PREFIX = `guitar-shop:v${STORAGE_SCHEMA_VERSION}:`;

const CART_USER_KEY_PREFIX = `${STORAGE_PREFIX}cart:user:`;

export const STORAGE_KEYS = Object.freeze({
  cartGuest: `${STORAGE_PREFIX}cart:guest`,
  cartUser: (ownerId) => `${CART_USER_KEY_PREFIX}${String(ownerId)}`,
  customizerAnonymous: `${STORAGE_PREFIX}customizer:anonymous`,
});

const STATIC_STORAGE_KEYS = new Set([
  STORAGE_KEYS.cartGuest,
  STORAGE_KEYS.customizerAnonymous,
]);

const hasOwn = (value, property) =>
  Object.prototype.hasOwnProperty.call(value, property);

const isRecord = (value) =>
  value !== null && typeof value === "object" && !Array.isArray(value);

const getSessionStorage = () => {
  if (typeof window === "undefined") return null;

  try {
    return window.sessionStorage;
  } catch {
    return null;
  }
};

const parseEnvelope = (serializedValue) => {
  if (typeof serializedValue !== "string") {
    return { valid: false, data: undefined };
  }

  try {
    const envelope = JSON.parse(serializedValue);
    const valid =
      isRecord(envelope) &&
      envelope.version === STORAGE_SCHEMA_VERSION &&
      hasOwn(envelope, "data");

    return {
      valid,
      data: valid ? envelope.data : undefined,
    };
  } catch {
    return { valid: false, data: undefined };
  }
};

const isValidData = (data, validate) => {
  if (typeof validate !== "function") return true;

  try {
    return Boolean(validate(data));
  } catch {
    return false;
  }
};

const isOwnedStorageKey = (key) =>
  typeof key === "string" &&
  (STATIC_STORAGE_KEYS.has(key) ||
    (key.startsWith(CART_USER_KEY_PREFIX) &&
      key.length > CART_USER_KEY_PREFIX.length));

const removeOwnedValue = (storage, key) => {
  if (!storage || !isOwnedStorageKey(key)) return false;

  try {
    storage.removeItem(key);
    return true;
  } catch {
    return false;
  }
};

export const getCartStorageKey = (ownerId) =>
  ownerId == null ? STORAGE_KEYS.cartGuest : STORAGE_KEYS.cartUser(ownerId);

export const removeStorageValue = (key) => {
  if (!isOwnedStorageKey(key)) return false;

  const storage = getSessionStorage();
  return removeOwnedValue(storage, key);
};

export const readStorageValue = (key, fallback, validate) => {
  if (!isOwnedStorageKey(key)) return fallback;

  const storage = getSessionStorage();
  if (!storage) return fallback;

  let serializedValue;
  try {
    serializedValue = storage.getItem(key);
  } catch {
    return fallback;
  }

  if (serializedValue === null) return fallback;

  const parsed = parseEnvelope(serializedValue);
  if (!parsed.valid || !isValidData(parsed.data, validate)) {
    removeOwnedValue(storage, key);
    return fallback;
  }

  return parsed.data;
};

export const writeStorageValue = (key, data) => {
  if (!isOwnedStorageKey(key) || data === undefined) return false;

  const storage = getSessionStorage();
  if (!storage) return false;

  try {
    const serializedValue = JSON.stringify({
      version: STORAGE_SCHEMA_VERSION,
      data,
    });
    storage.setItem(key, serializedValue);
    return true;
  } catch {
    return false;
  }
};

const isRelevantStorageEvent = (event, key) => {
  if (!event || !isOwnedStorageKey(key) || event.key !== key) return false;

  const storage = getSessionStorage();
  return Boolean(storage && event.storageArea === storage);
};

export const readStorageEventValue = (event, key, fallback, validate) => {
  if (!isRelevantStorageEvent(event, key)) {
    return { handled: false, value: fallback };
  }

  if (event.newValue === null) {
    return { handled: true, value: fallback };
  }

  const parsed = parseEnvelope(event.newValue);
  if (!parsed.valid || !isValidData(parsed.data, validate)) {
    removeStorageValue(key);
    return { handled: false, value: fallback };
  }

  return { handled: true, value: parsed.data };
};
