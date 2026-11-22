import { MAX_QUANTITY } from "../../../shared/api/responseValidation.js";

export { MAX_QUANTITY };

const CONFIGURATION_KEYS = new Set([
  "baseCode",
  "bodyCode",
  "buildId",
  "color",
  "componentCodes",
  "customColor",
  "customFret",
  "draftId",
  "fretCount",
  "lineId",
  "notes",
  "selectedCodes",
  "selections",
]);

const isRecord = (value) =>
  value !== null && typeof value === "object" && !Array.isArray(value);

const normalizeString = (value) =>
  typeof value === "string" && value.trim() !== "" ? value.trim() : null;

const normalizeQuantity = (value) =>
  Number.isSafeInteger(value) && value >= 1 && value <= MAX_QUANTITY ? value : null;

const cloneSafeValue = (value, key = "") => {
  if (key && !CONFIGURATION_KEYS.has(key)) return undefined;

  if (value === null || typeof value === "string" || typeof value === "boolean") {
    return value;
  }

  if (typeof value === "number") {
    return Number.isFinite(value) ? value : undefined;
  }

  if (Array.isArray(value)) {
    return value
      .map((entry) => cloneSafeValue(entry))
      .filter((entry) => entry !== undefined);
  }

  if (!isRecord(value)) return undefined;

  const copy = {};
  for (const [entryKey, entryValue] of Object.entries(value)) {
    const safeValue = cloneSafeValue(entryValue, entryKey);
    if (safeValue !== undefined) copy[entryKey] = safeValue;
  }
  return copy;
};

export const sanitizeConfiguration = (configuration) => {
  if (!isRecord(configuration)) return undefined;
  const safeConfiguration = cloneSafeValue(configuration);
  if (!isRecord(safeConfiguration) || Object.keys(safeConfiguration).length === 0) {
    return undefined;
  }
  return safeConfiguration;
};

export const sanitizeDisplaySnapshot = (display) => {
  if (!isRecord(display)) return undefined;

  const safeDisplay = {};
  for (const key of ["brand", "description", "imageUrl", "model", "name"]) {
    const value = normalizeString(display[key]);
    if (value) safeDisplay[key] = value;
  }

  return Object.keys(safeDisplay).length > 0 ? safeDisplay : undefined;
};

const normalizeItemType = (value) => normalizeString(value)?.toLowerCase() ?? null;

const normalizeItemCode = (value, itemType) => {
  if (typeof value !== "string") return null;
  const code = value.trim();
  if (!code) return null;

  if (itemType !== "custom-build" && !/^[a-z0-9]+(?:-[a-z0-9]+)*$/u.test(code)) {
    return null;
  }
  return code;
};

const normalizeLine = (line) => {
  if (!isRecord(line)) return null;

  const itemType = normalizeItemType(line.itemType);
  const itemCode = normalizeItemCode(line.itemCode, itemType);
  const quantity = normalizeQuantity(line.quantity);
  if (!itemType || !itemCode || quantity === null) return null;
  if (itemType === "custom-build" && quantity !== 1) return null;

  const configuration = sanitizeConfiguration(line.configuration);
  if (itemType === "custom-build") {
    const configuredBuildId = normalizeString(configuration?.buildId);
    if (configuredBuildId && configuredBuildId !== itemCode) return null;
  }

  const normalizedLine = {
    itemType,
    itemCode,
    quantity,
  };
  if (configuration) normalizedLine.configuration = configuration;

  const display = sanitizeDisplaySnapshot(line.display);
  if (display) normalizedLine.display = display;

  return normalizedLine;
};

export const normalizeStoredItems = (items) => {
  if (!Array.isArray(items)) return [];
  return items.map(normalizeLine).filter(Boolean);
};

export const toPersistedLine = (line) => normalizeLine(line);

export const toPersistedItems = (items) =>
  Array.isArray(items) ? items.map(toPersistedLine).filter(Boolean) : [];

export const getLineKey = (line) => {
  if (!line || typeof line.itemType !== "string" || typeof line.itemCode !== "string") {
    return null;
  }
  return line.itemType + ":" + line.itemCode;
};

const linesMatch = (left, right) => {
  if (!left || !right || left.itemType !== right.itemType || left.itemCode !== right.itemCode) {
    return false;
  }

  const leftHasConfiguration = isRecord(left.configuration);
  const rightHasConfiguration = isRecord(right.configuration);
  if (!leftHasConfiguration && !rightHasConfiguration) return true;

  if (left.itemType === "custom-build") return true;

  const leftLineId = normalizeString(left.configuration?.lineId);
  const rightLineId = normalizeString(right.configuration?.lineId);
  return Boolean(leftLineId && rightLineId && leftLineId === rightLineId);
};

const findLineIndex = (items, target, targetKey) =>
  items.findIndex((item) => {
    if (targetKey && getLineKey(item) === targetKey) return true;
    if (typeof target === "string" && getLineKey(item) === target) return true;
    return isRecord(target) && linesMatch(item, target);
  });

const withAvailability = (line, availability) => ({
  ...line,
  availability,
});

const pendingAvailability = Object.freeze({
  status: "pending",
  reason: "not_reconciled",
});

const unavailableAvailability = (reason) => ({
  status: "unavailable",
  reason,
});

const withPendingReconciliation = (state, items) => ({
  ...state,
  items,
  reconcileStatus: items.length > 0 ? "pending" : "success",
  reconcileError: null,
});

export const reconcileCartItems = (items, catalogItems, error = null) => {
  const catalogByCode = new Map(
    (Array.isArray(catalogItems) ? catalogItems : [])
      .filter((item) => item && typeof item.code === "string")
      .map((item) => [item.code, item])
  );

  return (Array.isArray(items) ? items : []).map((line) => {
    if (error) {
      return withAvailability(line, unavailableAvailability("catalog_unavailable"));
    }

    if (line.itemType === "custom-build") {
      const buildId = Number(line.configuration?.buildId ?? line.itemCode);
      if (!Number.isSafeInteger(buildId) || buildId <= 0 || line.quantity !== 1) {
        return withAvailability(
          line,
          unavailableAvailability("custom_build_requires_server_revalidation")
        );
      }
      return withAvailability(line, {
        status: "available",
        reason: "custom_build_server_revalidation",
      });
    }

    const catalogItem = catalogByCode.get(line.itemCode);
    if (!catalogItem) {
      return withAvailability(line, unavailableAvailability("missing"));
    }
    if (catalogItem.isActive === false) {
      return withAvailability(line, unavailableAvailability("inactive"));
    }
    if (!Number.isSafeInteger(catalogItem.priceClp) || catalogItem.priceClp < 0) {
      return withAvailability(line, unavailableAvailability("price_unavailable"));
    }
    if (!Number.isSafeInteger(catalogItem.stockAvailable) || catalogItem.stockAvailable <= 0) {
      return withAvailability(line, unavailableAvailability("out_of_stock"));
    }
    if (line.quantity > catalogItem.stockAvailable) {
      return withAvailability(line, unavailableAvailability("insufficient"));
    }

    return withAvailability(line, { status: "available" });
  });
};

const createEvent = (state, kind, message, reason = null) => ({
  ...state,
  eventSequence: state.eventSequence + 1,
  lastEvent: {
    id: state.eventSequence + 1,
    kind,
    message,
    reason,
  },
});

const getActionLine = (action) => action.line ?? action.item ?? action.value;

export const initialCartState = Object.freeze({
  phase: "blocked",
  blockedReason: "checking",
  activeCartKey: null,
  activeOwnerId: null,
  items: [],
  catalogSnapshot: [],
  reconcileStatus: "idle",
  reconcileError: null,
  eventSequence: 0,
  lastEvent: null,
});

export const cartReducer = (state, action) => {
  const actionType = typeof action?.type === "string" ? action.type.toLowerCase() : "";

  switch (actionType) {
    case "block":
      return {
        ...state,
        phase: "blocked",
        blockedReason: action.reason ?? "unavailable",
        activeCartKey: null,
        activeOwnerId: null,
        items: [],
        catalogSnapshot: [],
        reconcileStatus: "idle",
        reconcileError: null,
        lastEvent: null,
      };

    case "hydrate": {
      const items = normalizeStoredItems(action.items);
      return {
        ...state,
        phase: "ready",
        blockedReason: null,
        activeCartKey: action.cartKey ?? null,
        activeOwnerId: action.ownerId ?? null,
        items: items.map((line) => withAvailability(line, pendingAvailability)),
        catalogSnapshot: [],
        reconcileStatus: items.length > 0 ? "pending" : "success",
        reconcileError: null,
        lastEvent: null,
      };
    }

    case "add": {
      if (state.phase !== "ready") {
        return createEvent(
          state,
          "error",
          "El carrito no está disponible para esta sesión.",
          "blocked"
        );
      }

      const line = normalizeLine({ ...getActionLine(action), quantity: 1 });
      if (!line) {
        return createEvent(state, "error", "Esta línea del carrito no es válida.", "invalid_line");
      }

      const requestedQuantity =
        line.itemType === "custom-build"
          ? 1
          : action.quantity === undefined
            ? 1
            : normalizeQuantity(action.quantity);
      if (requestedQuantity === null) {
        return createEvent(
          state,
          "error",
          `La cantidad debe ser un número entero entre 1 y ${MAX_QUANTITY}.`,
          "invalid_quantity"
        );
      }

      const index = findLineIndex(state.items, line);
      if (index < 0) {
        return createEvent(
          withPendingReconciliation(state, [
            ...state.items,
            withAvailability({ ...line, quantity: requestedQuantity }, pendingAvailability),
          ]),
          "success",
          "Producto añadido al carrito.",
          "added"
        );
      }

      const currentLine = state.items[index];
      const nextQuantity =
        line.itemType === "custom-build"
          ? 1
          : Math.min(MAX_QUANTITY, currentLine.quantity + requestedQuantity);
      const nextItems = state.items.map((item, itemIndex) =>
        itemIndex === index
          ? withAvailability({ ...item, ...line, quantity: nextQuantity }, pendingAvailability)
          : item
      );
      return createEvent(
        withPendingReconciliation(state, nextItems),
        "success",
        "Cantidad del carrito actualizada.",
        "added"
      );
    }

    case "upsert": {
      if (state.phase !== "ready") {
        return createEvent(
          state,
          "error",
          "El carrito no está disponible para esta sesión.",
          "blocked"
        );
      }

      const line = normalizeLine({ ...getActionLine(action), quantity: 1 });
      if (!line || line.itemType !== "custom-build") {
        return createEvent(
          state,
          "error",
          "Esta línea de configuración personalizada no es válida.",
          "invalid_line"
        );
      }

      const index = findLineIndex(state.items, line);
      const nextItems =
        index < 0
          ? [...state.items, withAvailability({ ...line, quantity: 1 }, pendingAvailability)]
          : state.items.map((item, itemIndex) =>
              itemIndex === index
                ? withAvailability({ ...line, quantity: 1 }, pendingAvailability)
                : item
            );
      return createEvent(
        withPendingReconciliation(state, nextItems),
        "success",
        "Configuración personalizada añadida al carrito.",
        "custom_build_upserted"
      );
    }

    case "setquantity": {
      if (state.phase !== "ready") {
        return createEvent(
          state,
          "error",
          "El carrito no está disponible para esta sesión.",
          "blocked"
        );
      }

      const quantity = normalizeQuantity(action.quantity);
      const index = findLineIndex(state.items, action.line ?? action.item, action.lineKey ?? action.id);
      const currentLine = index >= 0 ? state.items[index] : null;
      if (
        index < 0 ||
        quantity === null ||
        (currentLine?.itemType === "custom-build" && quantity !== 1)
      ) {
        return createEvent(
          state,
          "error",
          `La cantidad debe ser un número entero entre 1 y ${MAX_QUANTITY}.`,
          "invalid_quantity"
        );
      }

      const nextItems = state.items.map((item, itemIndex) =>
        itemIndex === index
          ? withAvailability({ ...item, quantity }, pendingAvailability)
          : item
      );
      return createEvent(
        withPendingReconciliation(state, nextItems),
        "success",
        "Cantidad del carrito actualizada.",
        "quantity_updated"
      );
    }

    case "remove": {
      if (state.phase !== "ready") {
        return createEvent(
          state,
          "error",
          "El carrito no está disponible para esta sesión.",
          "blocked"
        );
      }

      const index = findLineIndex(state.items, action.line ?? action.item, action.lineKey ?? action.id);
      if (index < 0) return state;

      return createEvent(
        withPendingReconciliation(state, state.items.filter((_, itemIndex) => itemIndex !== index)),
        "success",
        "Producto eliminado del carrito.",
        "removed"
      );
    }

    case "remove-purchased": {
      if (state.phase !== "ready" || !Array.isArray(action.lines)) return state;

      const nextItems = state.items.reduce((items, item) => {
        const purchasedLine = action.lines.find((line) => linesMatch(item, line));
        if (!purchasedLine) {
          items.push(item);
          return items;
        }

        const purchasedQuantity = normalizeQuantity(purchasedLine.quantity) ?? 1;
        if (item.quantity > purchasedQuantity) {
          items.push(
            withAvailability(
              { ...item, quantity: item.quantity - purchasedQuantity },
              pendingAvailability
            )
          );
        }
        return items;
      }, []);

      return createEvent(
        withPendingReconciliation(state, nextItems),
        "success",
        "Líneas compradas eliminadas del carrito.",
        "purchased_lines_removed"
      );
    }

    case "clear":
      if (state.phase !== "ready") return state;
      return createEvent(
        { ...state, items: [], reconcileStatus: "success", reconcileError: null },
        "success",
        "Carrito vaciado.",
        "cleared"
      );

    case "reconcile": {
      if (state.phase !== "ready") return state;

      if (action.status === "loading") {
        return {
          ...state,
          reconcileStatus: "loading",
          reconcileError: null,
          items: state.items.map((line) => withAvailability(line, pendingAvailability)),
          lastEvent: null,
        };
      }

      const error = action.error ?? null;
      const catalogSnapshot = error
        ? state.catalogSnapshot
        : Array.isArray(action.catalogItems)
          ? action.catalogItems
          : [];
      const nextItems = reconcileCartItems(state.items, catalogSnapshot, error);
      return {
        ...state,
        items: nextItems,
        catalogSnapshot,
        reconcileStatus: error ? "error" : "success",
        reconcileError: error,
        lastEvent: {
          id: state.eventSequence + 1,
          kind: error ? "error" : "success",
          message: error
            ? "No se pudo actualizar la disponibilidad del catálogo."
            : "Disponibilidad del carrito actualizada.",
          reason: error ? "catalog_unavailable" : "reconciled",
        },
        eventSequence: state.eventSequence + 1,
      };
    }

    default:
      return state;
  }
};

export const hasUnavailableItems = (items) =>
  Array.isArray(items) && items.some((line) => line?.availability?.status !== "available");

export const hasExplicitlyUnavailableItems = (items) =>
  Array.isArray(items) && items.some((line) => line?.availability?.status === "unavailable");
