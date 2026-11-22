import {
  assertRecord,
  invalidResponse,
  mapPageMetadata,
  optionalString,
  optionalDateTime,
  positiveInteger,
  requiredBoolean,
  requiredString,
  validatePageItems,
} from "../../../shared/api/responseValidation.js";

export const mapAddress = (payload) => {
  const response = assertRecord(payload, "Address");
  return Object.freeze({
    addressId: positiveInteger(response.address_id, "address_id"),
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
    isDefault: requiredBoolean(response.is_default, "is_default"),
    createdAt: optionalDateTime(response.created_at, "created_at"),
    updatedAt: optionalDateTime(response.updated_at, "updated_at"),
  });
};

export const mapAddressPage = (payload, expectedPage = null) => {
  const response = assertRecord(payload, "Address page");
  const items = validatePageItems(response, "Address");
  const metadata = mapPageMetadata(response, { expectedPage });
  if (items.length > metadata.pageSize || items.length > metadata.total) {
    throw invalidResponse("Address page metadata is inconsistent with its items.");
  }
  return Object.freeze({
    ...metadata,
    items: Object.freeze(items.map(mapAddress)),
  });
};

const mapAddressPayload = (address, { includeDefault }) => {
  const source = assertRecord(address, "Address payload");
  const fieldMap = {
    streetName: "street_name",
    region: "region",
    commune: "commune",
    directions: "directions",
    addressType: "address_type",
    isDefault: "is_default",
  };
  const transport = {};
  for (const [field, value] of Object.entries(source)) {
    const transportField = fieldMap[field];
    if (field === "isDefault" && !includeDefault) continue;
    if (!transportField || value === undefined) continue;
    transport[transportField] = value;
  }
  return transport;
};

export const toAddressCreatePayload = (address) =>
  mapAddressPayload(address, { includeDefault: true });

export const toAddressPatchPayload = (address) =>
  mapAddressPayload(address, { includeDefault: false });

export const toAddressPayload = toAddressCreatePayload;
