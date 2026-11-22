import {
  isStableCode,
  invalidResponse,
  MAX_CLP,
  MAX_PAGE_SIZE,
  optionalDate,
  requiredBoolean,
} from "../../../shared/api/responseValidation.js";
import {
  createLegacyPublicGallery,
  mapPublicGalleryRead,
  safeImageUrl,
} from "../../admin/catalog/model/catalogGalleryMappers.js";

const isRecord = (value) =>
  value !== null && typeof value === "object" && !Array.isArray(value);

const optionalCatalogString = (value, field = "optional string") => {
  if (value === null || value === undefined) return null;
  if (typeof value !== "string") {
    throw invalidResponse("The " + field + " response field was invalid.");
  }
  return value;
};

const nonNegativeInteger = (value, field, maximum = Number.MAX_SAFE_INTEGER) => {
  if (!Number.isSafeInteger(value) || value < 0 || value > maximum) {
    throw invalidResponse("The " + field + " response field was invalid.");
  }
  return value;
};

const optionalCatalogInteger = (value, field, { minimum = Number.MIN_SAFE_INTEGER, maximum = Number.MAX_SAFE_INTEGER } = {}) => {
  if (value === null || value === undefined) return null;
  if (!Number.isSafeInteger(value) || value < minimum || value > maximum) {
    throw invalidResponse("The " + field + " response field was invalid.");
  }
  return value;
};

const requiredCatalogCode = (value, field = "code") => {
  if (!isStableCode(value)) {
    throw invalidResponse("The " + field + " response field was invalid.");
  }
  return value;
};

const requiredNonBlankString = (value, field, { minLength = 1, maxLength = Number.MAX_SAFE_INTEGER } = {}) => {
  if (
    typeof value !== "string" ||
    !value.trim() ||
    value.length < minLength ||
    value.length > maxLength
  ) {
    throw invalidResponse("The " + field + " response field was invalid.");
  }
  return value;
};

const assertRecord = (value, name) => {
  if (!isRecord(value)) throw invalidResponse("The " + name + " response was invalid.");
  return value;
};

export function mapCatalogItem(dto) {
  const source = assertRecord(dto, "Guitar");
  const code = requiredCatalogCode(source.code);
  const liquidationPriceClp = optionalCatalogInteger(
    source.liquidation_price,
    "liquidation_price",
    { minimum: 0, maximum: MAX_CLP }
  );
  const model = requiredNonBlankString(source.model, "model", { minLength: 2, maxLength: 100 });
  const brand = requiredNonBlankString(source.brand, "brand", { minLength: 2, maxLength: 50 });

  return Object.freeze({
    code,
    name: model,
    model,
    brand,
    description: optionalCatalogString(source.description),
    priceClp: nonNegativeInteger(source.sale_price, "sale_price", MAX_CLP),
    liquidationPriceClp,
    stockAvailable: nonNegativeInteger(source.stock, "stock"),
    imageUrl: optionalCatalogString(source.image_link),
    woodType: optionalCatalogString(source.wood_type),
    color: optionalCatalogString(source.color),
    fretCount: optionalCatalogInteger(source.fret_count, "fret_count"),
  });
}

export function mapCatalogDetail(dto) {
  const source = assertRecord(dto, "Guitar detail");
  const item = mapCatalogItem(source);
  if (item.imageUrl !== null) safeImageUrl(item.imageUrl);
  const hasGallery = Object.prototype.hasOwnProperty.call(source, "gallery");
  const gallery = hasGallery
    ? mapPublicGalleryRead(source.gallery, { code: item.code })
    : createLegacyPublicGallery(item.code, item.imageUrl);
  return Object.freeze({
    ...item,
    gallery: Object.freeze({
      photos: Object.freeze(gallery.photos.map((photo) => Object.freeze(photo))),
      coverId: gallery.coverId,
    }),
  });
}

export function mapComponentItem(dto) {
  const source = assertRecord(dto, "Component");
  const code = requiredCatalogCode(source.code);
  const name = requiredNonBlankString(source.name, "name", { minLength: 2, maxLength: 100 });
  const type = requiredNonBlankString(source.type, "type", { minLength: 2, maxLength: 50 });
  if (!Array.isArray(source.compatible_body_codes)) {
    throw invalidResponse("The compatible_body_codes response field was invalid.");
  }
  const compatibleBodyCodes = source.compatible_body_codes.map((bodyCode) =>
    requiredCatalogCode(bodyCode, "compatible_body_codes")
  );
  if (new Set(compatibleBodyCodes).size !== compatibleBodyCodes.length) {
    throw invalidResponse("The compatible_body_codes response field was invalid.");
  }
  if (typeof source.is_active !== "boolean") {
    throw invalidResponse("The is_active response field was invalid.");
  }

  return Object.freeze({
    code,
    name,
    type,
    subtype: optionalCatalogString(source.subtype),
    description: optionalCatalogString(source.description),
    priceClp: nonNegativeInteger(source.sale_price, "sale_price", MAX_CLP),
    stockAvailable: nonNegativeInteger(source.stock, "stock"),
    imageUrl: optionalCatalogString(source.image_link),
    isActive: source.is_active,
    brand: optionalCatalogString(source.brand),
    material: optionalCatalogString(source.material),
    compatibleBodyCodes: Object.freeze(compatibleBodyCodes),
  });
}

const requiredPageInteger = (value, name, minimum = 0) => {
  if (!Number.isSafeInteger(value) || value < minimum) {
    throw invalidResponse("Catalog page metadata has an invalid " + name + ".");
  }
  return value;
};

const mapPage = (dto, mapItem) => {
  const source = assertRecord(dto, "Catalog page");
  if (!Array.isArray(source.items)) {
    throw invalidResponse("Catalog page metadata is missing an items array.");
  }

  const page = requiredPageInteger(source.page, "page", 1);
  const pageSize = requiredPageInteger(source.page_size, "page_size", 1);
  const total = requiredPageInteger(source.total, "total");
  if (pageSize > MAX_PAGE_SIZE || source.items.length > pageSize || source.items.length > total) {
    throw invalidResponse("Catalog page metadata is inconsistent with its items.");
  }

  const items = source.items.map(mapItem);

  return Object.freeze({
    items: Object.freeze(items),
    page,
    pageSize,
    total,
  });
};

export const mapGuitarPage = (dto) => mapPage(dto, mapCatalogItem);

export const mapComponentPage = (dto) => mapPage(dto, mapComponentItem);

export const mapAdminGuitar = (dto) => {
  const source = assertRecord(dto, "Admin guitar");
  const publicGuitar = mapCatalogItem(source);
  return Object.freeze({
    ...publicGuitar,
    purchasePriceClp: optionalCatalogInteger(source.purchase_price, "purchase_price", {
      minimum: 0,
      maximum: MAX_CLP,
    }),
    netPriceClp: optionalCatalogInteger(source.net_price, "net_price", {
      minimum: 0,
      maximum: MAX_CLP,
    }),
    ivaClp: optionalCatalogInteger(source.iva, "iva", {
      minimum: 0,
      maximum: MAX_CLP,
    }),
    purchaseDate: optionalDate(source.purchase_date, "purchase_date"),
    isCustom: requiredBoolean(source.is_custom, "is_custom"),
    isActive: requiredBoolean(source.is_active, "is_active"),
  });
};

export const mapAdminComponent = (dto) => {
  const source = assertRecord(dto, "Admin component");
  const publicComponent = mapComponentItem(source);
  return Object.freeze({
    ...publicComponent,
    purchasePriceClp: optionalCatalogInteger(source.purchase_price, "purchase_price", {
      minimum: 0,
      maximum: MAX_CLP,
    }),
    netPriceClp: optionalCatalogInteger(source.net_price, "net_price", {
      minimum: 0,
      maximum: MAX_CLP,
    }),
    purchaseDate: optionalDate(source.purchase_date, "purchase_date"),
  });
};
