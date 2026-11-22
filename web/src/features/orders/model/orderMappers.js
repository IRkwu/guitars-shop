import {
  assertRecord,
  CURRENCY_CODE,
  isStableCode,
  MAX_CLP,
  MAX_QUANTITY,
  invalidResponse,
  mapPageMetadata,
  nonNegativeInteger,
  optionalDate,
  optionalDateTime,
  optionalString,
  positiveInteger,
  requiredString,
  validatePageItems,
} from "../../../shared/api/responseValidation.js";

const ORDER_STATUSES = new Set([
  "pending_payment",
  "paid",
  "processing",
  "shipped",
  "delivered",
  "cancelled",
]);

const SHIPMENT_STATUSES = new Set([
  "pending",
  "preparing",
  "shipped",
  "delivered",
  "cancelled",
]);

const MAX_CUSTOM_FRET = 2_147_483_647;

const hasOwn = (value, property) =>
  Object.prototype.hasOwnProperty.call(value, property);

const assertConfigurationKeys = (value) => {
  const requiredKeys = ["body_code", "body_name", "body_quantity", "components"];
  const allowedKeys = [...requiredKeys, "legacy_attributes"];
  const keys = Object.keys(value);
  if (
    requiredKeys.some((key) => !hasOwn(value, key)) ||
    keys.some((key) => !allowedKeys.includes(key))
  ) {
    throw invalidResponse("Order configuration snapshot fields were invalid.");
  }
  return value;
};

const stableCode = (value, field) => {
  const code = requiredString(value, field);
  if (!isStableCode(code)) {
    throw invalidResponse(`The ${field} response field was invalid.`);
  }
  return code;
};

const mapCustomFret = (value) => {
  if (value === null || value === undefined) return null;
  const customFret = nonNegativeInteger(value, "custom_fret");
  if (customFret > MAX_CUSTOM_FRET) {
    throw invalidResponse("The custom_fret response field was invalid.");
  }
  return customFret;
};

const mapCustomColor = (value) => {
  const color = optionalString(value, "custom_color", { maxLength: 7 });
  if (color !== null && !/^#[0-9A-Fa-f]{6}$/u.test(color)) {
    throw invalidResponse("The custom_color response field was invalid.");
  }
  return color;
};

const mapLegacyAttributes = (value) => {
  if (value === null || value === undefined) {
    return {
      customColor: null,
      customFret: null,
      jackPosition: null,
    };
  }
  const response = assertRecord(value, "Order legacy attributes");
  const allowedKeys = ["custom_color", "custom_fret", "jack_position"];
  if (Object.keys(response).some((key) => !allowedKeys.includes(key))) {
    throw invalidResponse("Order legacy attributes fields were invalid.");
  }
  return {
    customColor: mapCustomColor(response.custom_color),
    customFret: mapCustomFret(response.custom_fret),
    jackPosition: optionalString(response.jack_position, "jack_position", {
      maxLength: 200,
    }),
  };
};

const mapCurrency = (value) => {
  if (value !== CURRENCY_CODE) {
    throw invalidResponse("The currency response field was invalid.");
  }
  return value;
};
const mapAddressSnapshot = (payload) => {
  const response = assertRecord(payload, "Order address snapshot");
  return Object.freeze({
    streetName: requiredString(response.street_name, "street_name", {
      minLength: 2,
      maxLength: 100,
    }),
    region: requiredString(response.region, "region", {
      minLength: 2,
      maxLength: 50,
    }),
    commune: requiredString(response.commune, "commune", {
      minLength: 2,
      maxLength: 50,
    }),
    directions: optionalString(response.directions, "directions", {
      maxLength: 200,
    }),
    addressType: requiredString(response.address_type, "address_type", {
      minLength: 2,
      maxLength: 50,
    }),
  });
};

const mapConfigurationSnapshot = (payload) => {
  if (payload === null || payload === undefined) return null;
  const response = assertConfigurationKeys(
    assertRecord(payload, "Order configuration snapshot"),
  );
  const components = response.components;
  if (!Array.isArray(components)) {
    throw invalidResponse("Order configuration components response was invalid.");
  }
  const legacyAttributes = mapLegacyAttributes(response.legacy_attributes);
  return Object.freeze({
    bodyCode: stableCode(response.body_code, "body_code"),
    bodyName: requiredString(response.body_name, "body_name", {
      minLength: 1,
      maxLength: 200,
    }),
    bodyQuantity: positiveInteger(
      response.body_quantity,
      "body_quantity",
      MAX_QUANTITY
    ),
    components: Object.freeze(components.map((component) => {
      const item = assertRecord(component, "Order configuration component");
      return Object.freeze({
        code: stableCode(item.code, "code"),
        name: requiredString(item.name, "name", { minLength: 1, maxLength: 200 }),
        type: requiredString(item.type, "type", { minLength: 1, maxLength: 100 }),
        quantity: positiveInteger(item.quantity, "quantity", MAX_QUANTITY),
        unitPrice: nonNegativeInteger(item.unit_price, "unit_price", MAX_CLP),
      });
    })),
    ...legacyAttributes,
  });
};

const mapOrderItem = (payload) => {
  const response = assertRecord(payload, "Order item");
  const itemType = requiredString(response.item_type, "item_type");
  if (itemType !== "guitar" && itemType !== "custom_build") {
    throw invalidResponse("Order item type response was invalid.");
  }
  return Object.freeze({
    itemType,
    itemCode: requiredString(response.item_code, "item_code", {
      minLength: 1,
      maxLength: 100,
    }),
    itemName: requiredString(response.item_name, "item_name", {
      minLength: 1,
      maxLength: 200,
    }),
    unitPrice: nonNegativeInteger(response.unit_price, "unit_price", MAX_CLP),
    quantity: positiveInteger(response.quantity, "quantity", MAX_QUANTITY),
    lineTotal: nonNegativeInteger(response.line_total, "line_total", MAX_CLP),
    configurationSnapshot: mapConfigurationSnapshot(response.configuration_snapshot),
  });
};

export const mapOrder = (payload) => {
  const response = assertRecord(payload, "Order");
  const status = requiredString(response.status, "status");
  if (!ORDER_STATUSES.has(status)) throw invalidResponse("Order status response was invalid.");
  if (!Array.isArray(response.items) || response.items.length === 0) {
    throw invalidResponse("Order items response was invalid.");
  }
  return Object.freeze({
    orderId: positiveInteger(response.order_id, "order_id"),
    status,
    currency: mapCurrency(response.currency),
    subtotal: nonNegativeInteger(response.subtotal, "subtotal", MAX_CLP),
    discount: nonNegativeInteger(response.discount, "discount", MAX_CLP),
    shipping: nonNegativeInteger(response.shipping, "shipping", MAX_CLP),
    tax: nonNegativeInteger(response.tax, "tax", MAX_CLP),
    total: nonNegativeInteger(response.total, "total", MAX_CLP),
    addressSnapshot: mapAddressSnapshot(response.address_snapshot),
    items: Object.freeze(response.items.map(mapOrderItem)),
    createdAt: optionalDateTime(response.created_at, "created_at"),
  });
};

export const mapOrderPage = (payload, expectedPage = null) => {
  const response = assertRecord(payload, "Order page");
  const items = validatePageItems(response, "Order");
  const metadata = mapPageMetadata(response, { expectedPage });
  if (items.length > metadata.pageSize || items.length > metadata.total) {
    throw invalidResponse("Order page metadata is inconsistent with its items.");
  }
  return Object.freeze({
    ...metadata,
    items: Object.freeze(items.map(mapOrder)),
  });
};

export const mapShipment = (payload) => {
  const response = assertRecord(payload, "Shipment");
  const status = requiredString(response.status, "status");
  if (!SHIPMENT_STATUSES.has(status)) throw invalidResponse("Shipment status response was invalid.");
  return Object.freeze({
    shipmentId: positiveInteger(response.shipment_id, "shipment_id"),
    orderId: positiveInteger(response.order_id, "order_id"),
    status,
    shipmentDate: optionalDate(response.shipment_date, "shipment_date"),
    deliveryDate: optionalDate(response.delivery_date, "delivery_date"),
    createdAt: optionalDateTime(response.created_at, "created_at"),
    updatedAt: optionalDateTime(response.updated_at, "updated_at"),
    price: response.price === null || response.price === undefined
      ? null
      : nonNegativeInteger(response.price, "price", MAX_CLP),
  });
};
