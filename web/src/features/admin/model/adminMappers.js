import {
  assertRecord,
  invalidResponse,
  mapPageMetadata,
  positiveInteger,
  requiredDate,
  requiredBoolean,
  requiredString,
  validatePageItems,
} from "../../../shared/api/responseValidation.js";
import {
  mapAdminComponent,
  mapAdminGuitar,
} from "../../catalog/model/catalogMappers.js";
import { mapOrder, mapShipment } from "../../orders/model/orderMappers.js";
import { isKnownUserRole } from "../../auth/model/roles.js";

const mapTransportFields = (value, label, fields) => {
  if (value === null || typeof value !== "object" || Array.isArray(value)) {
    throw new TypeError(`${label} payload must be an object.`);
  }

  const transport = {};
  for (const [domainField, transportField] of Object.entries(fields)) {
    if (!transportField) continue;
    if (Object.prototype.hasOwnProperty.call(value, domainField)) {
      if (value[domainField] !== undefined) transport[transportField] = value[domainField];
      continue;
    }
    if (Object.prototype.hasOwnProperty.call(value, transportField)) {
      if (value[transportField] !== undefined) transport[transportField] = value[transportField];
    }
  }
  return transport;
};

const mapPatchFields = (value, label, fields) => {
  const transport = mapTransportFields(value, label, fields);
  if (Object.keys(transport).length === 0) {
    throw new TypeError(`${label} patch must contain at least one field.`);
  }
  return transport;
};

const USER_FIELDS = Object.freeze({
  firstName: "first_name",
  lastName: "last_name",
  email: "email",
  phone: "phone",
  birthDate: "birth_date",
  rut: "rut",
  password: "password",
  role: "role",
  isAdmin: "is_admin",
  isActive: "is_active",
});

const USER_CREATE_FIELDS = Object.freeze({
  firstName: "first_name",
  lastName: "last_name",
  email: "email",
  phone: "phone",
  birthDate: "birth_date",
  rut: "rut",
  password: "password",
  isAdmin: "is_admin",
});

const GUITAR_FIELDS = Object.freeze({
  code: "code",
  model: "model",
  brand: "brand",
  description: "description",
  purchasePrice: "purchase_price",
  salePrice: "sale_price",
  liquidationPrice: "liquidation_price",
  purchaseDate: "purchase_date",
  woodType: "wood_type",
  imageLink: "image_link",
  color: "color",
  stock: "stock",
  isCustom: "is_custom",
  isActive: "is_active",
  fretCount: "fret_count",
});

const COMPONENT_FIELDS = Object.freeze({
  code: "code",
  name: "name",
  type: "type",
  subtype: "subtype",
  purchasePrice: "purchase_price",
  salePrice: "sale_price",
  stock: "stock",
  description: "description",
  purchaseDate: "purchase_date",
  brand: "brand",
  material: "material",
  imageLink: "image_link",
  isActive: "is_active",
  compatibleBodyCodes: "compatible_body_codes",
});

export const mapAdminUser = (payload) => {
  const response = assertRecord(payload, "Admin user");
  const role = requiredString(response.role, "role");
  const isAdmin = requiredBoolean(response.is_admin, "is_admin");

  if (!isKnownUserRole(role) || (role === "admin") !== isAdmin) {
    throw invalidResponse("Admin user role fields were inconsistent.");
  }

  return Object.freeze({
    id: positiveInteger(response.id, "id"),
    firstName: requiredString(response.first_name, "first_name"),
    lastName: requiredString(response.last_name, "last_name"),
    email: requiredString(response.email, "email"),
    phone: requiredString(response.phone, "phone", { allowEmpty: true }),
    birthDate: requiredDate(response.birth_date, "birth_date"),
    rut: requiredString(response.rut, "rut", { allowEmpty: true }),
    role,
    isAdmin,
    isActive: requiredBoolean(response.is_active, "is_active"),
  });
};

export const mapAdminUserPage = (payload, expectedPage = null) => {
  const response = assertRecord(payload, "Admin user page");
  const items = validatePageItems(response, "Admin user");
  const metadata = mapPageMetadata(response, {
    sizeField: "limit",
    expectedPage,
  });
  if (items.length > metadata.pageSize || items.length > metadata.total) {
    throw invalidResponse("Admin user page metadata is inconsistent with its items.");
  }
  return Object.freeze({
    ...metadata,
    items: Object.freeze(items.map(mapAdminUser)),
  });
};

export const mapAdminOrder = (payload) => mapOrder(payload);

export const mapAdminOrderPage = (payload, expectedPage = null) => {
  const response = assertRecord(payload, "Admin order page");
  const items = validatePageItems(response, "Admin order");
  const metadata = mapPageMetadata(response, { expectedPage });
  if (items.length > metadata.pageSize || items.length > metadata.total) {
    throw invalidResponse("Admin order page metadata is inconsistent with its items.");
  }
  return Object.freeze({
    ...metadata,
    items: Object.freeze(items.map(mapAdminOrder)),
  });
};

export const mapAdminShipment = (payload) => mapShipment(payload);

export const toAdminUserCreatePayload = (user) =>
  mapTransportFields(user, "Admin user", USER_CREATE_FIELDS);

export const toAdminUserPatchPayload = (patch) =>
  mapPatchFields(patch, "Admin user", USER_FIELDS);

export const toAdminGuitarCreatePayload = (guitar) =>
  mapTransportFields(guitar, "Admin guitar", GUITAR_FIELDS);

export const toAdminGuitarPatchPayload = (patch) =>
  mapPatchFields(patch, "Admin guitar", {
    ...GUITAR_FIELDS,
    code: undefined,
  });

export const toAdminComponentCreatePayload = (component) =>
  mapTransportFields(component, "Admin component", COMPONENT_FIELDS);

export const toAdminComponentPatchPayload = (patch) =>
  mapPatchFields(patch, "Admin component", {
    ...COMPONENT_FIELDS,
    code: undefined,
  });

export { mapAdminComponent, mapAdminGuitar };
