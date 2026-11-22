import {
  isStableCode,
  MAX_QUANTITY,
} from "../../../shared/api/responseValidation.js";
const POSITIVE_INTEGER_PATTERN = /^\d+$/u;

const normalizeText = (value) =>
  typeof value === "string" ? value.trim().replace(/\s+/gu, " ") : "";

const parsePositiveInteger = (value) => {
  const text = String(value ?? "").trim();
  if (!POSITIVE_INTEGER_PATTERN.test(text)) return null;
  const parsed = Number(text);
  return Number.isSafeInteger(parsed) && parsed > 0 ? parsed : null;
};

const createPayloadError = (message, fieldErrors = {}) => {
  const error = new Error(message);
  error.name = "CheckoutPayloadError";
  error.code = "checkout_validation_error";
  error.fieldErrors = fieldErrors;
  return error;
};

const normalizeInlineAddress = (address) => {
  if (!address || typeof address !== "object" || Array.isArray(address)) {
    throw createPayloadError("Completa una dirección de envío.", {
      shippingAddress: "Completa una dirección de envío.",
    });
  }

  const fieldErrors = {};
  const normalized = {};
  for (const field of ["street_name", "region", "commune", "address_type"]) {
    const value = normalizeText(address[field]);
    if (value.length < 2) {
      fieldErrors[field] = "Este campo es obligatorio.";
    } else {
      normalized[field] = value;
    }
  }

  const directions = normalizeText(address.directions);
  if (directions) normalized.directions = directions;

  if (Object.keys(fieldErrors).length > 0) {
    throw createPayloadError("Revisa los campos de la dirección.", fieldErrors);
  }

  return normalized;
};

const readCustomBuildId = (line) => {
  const configuredId = line?.configuration?.buildId;
  const itemCode = line?.itemCode;
  const configured = configuredId === undefined ? null : parsePositiveInteger(configuredId);
  const item = parsePositiveInteger(itemCode);

  if (configured !== null && item !== null && configured !== item) return null;
  return configured ?? item;
};

export const checkoutPayloadFingerprint = (payload) =>
  JSON.stringify(payload);

export const buildCheckoutPayload = ({
  items,
  addressId = null,
  shippingAddress = null,
}) => {
  if (!Array.isArray(items) || items.length === 0) {
    throw createPayloadError("El carrito está vacío.", { items: "Agrega productos antes de continuar." });
  }

  const guitarItems = [];
  let customBuildId = null;
  let customBuildCount = 0;

  for (const line of items) {
    const itemType = normalizeText(line?.itemType).toLowerCase();
    const itemCode = normalizeText(line?.itemCode);
    const quantity = line?.quantity;

    if (itemType === "custom-build") {
      customBuildCount += 1;
      if (customBuildCount > 1) {
        throw createPayloadError(
          "El servidor permite comprar una sola configuración personalizada por pedido.",
          { items: "Deja una sola configuración personalizada en el carrito." }
        );
      }
      if (quantity !== 1) {
        throw createPayloadError(
          "Una configuración personalizada solo puede comprarse una vez por pedido.",
          { items: "Ajusta la cantidad de la configuración personalizada a 1." }
        );
      }
      customBuildId = readCustomBuildId(line);
      if (!customBuildId) {
        throw createPayloadError(
          "La configuración personalizada necesita un identificador de servidor válido.",
          { items: "Guarda nuevamente la configuración personalizada antes de comprar." }
        );
      }
      continue;
    }

    if (itemType !== "guitar" || !isStableCode(itemCode)) {
      throw createPayloadError("El carrito contiene un producto no válido.", {
        items: "Actualiza el carrito antes de continuar.",
      });
    }
    if (!Number.isSafeInteger(quantity) || quantity < 1 || quantity > MAX_QUANTITY) {
      throw createPayloadError("La cantidad de un producto no es válida.", {
        items: `Usa cantidades entre 1 y ${MAX_QUANTITY}.`,
      });
    }
    guitarItems.push({ guitar_code: itemCode, quantity });
  }

  if (guitarItems.length === 0 && customBuildId === null) {
    throw createPayloadError("El carrito no contiene artículos comprables.", {
      items: "Actualiza el carrito antes de continuar.",
    });
  }

  const normalizedAddressId = parsePositiveInteger(addressId);
  const hasAddressId = normalizedAddressId !== null;
  const hasInlineAddress = shippingAddress !== null && shippingAddress !== undefined;
  if (hasAddressId === hasInlineAddress) {
    throw createPayloadError("Selecciona una dirección guardada o completa una dirección nueva.", {
      shippingAddress: "Selecciona una única dirección de envío.",
    });
  }

  const payload = { items: guitarItems };
  if (customBuildId !== null) payload.custom_build_id = customBuildId;
  if (hasAddressId) {
    payload.address_id = normalizedAddressId;
  } else {
    payload.shipping_address = normalizeInlineAddress(shippingAddress);
  }

  return Object.freeze(payload);
};
