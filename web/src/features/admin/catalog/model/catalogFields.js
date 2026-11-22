export const CATALOG_RESOURCE_KINDS = Object.freeze([
  "guitar",
  "body",
  "component",
]);

export const CATALOG_COMPONENT_TYPES = Object.freeze([
  "neck",
  "headstock",
  "frets",
  "pickup",
  "electronics",
  "potentiometer",
  "jack",
  "bridge",
]);

export const CATALOG_COMPONENT_TYPE_LABELS = Object.freeze({
  neck: "Mástil",
  headstock: "Clavijero",
  frets: "Trastes",
  pickup: "Pastilla",
  electronics: "Electrónica",
  potentiometer: "Potenciómetro",
  jack: "Jack",
  bridge: "Puente",
});

export const CATALOG_CATEGORIES = Object.freeze([
  "guitar",
  "body",
  ...CATALOG_COMPONENT_TYPES,
]);

export const CATALOG_PUBLICATION_STATES = Object.freeze([
  "all",
  "draft",
  "published",
  "inactive",
]);

export const CATALOG_SORTS = Object.freeze([
  "name",
  "updated",
  "price_asc",
  "price_desc",
]);

export const CATALOG_CLP_MAX = 999_999_999_999;
export const CATALOG_STOCK_MAX = 2_147_483_647;
export const CATALOG_PAGE_SIZE = 20;
export const CATALOG_IMAGE_MAX_BYTES = 5_242_880;
export const CATALOG_IMAGE_MAX_PIXELS = 16_000_000;
export const CATALOG_IMAGE_MIME_TYPES = Object.freeze([
  "image/jpeg",
  "image/png",
  "image/webp",
]);

const CODE_PATTERN = /^[a-z0-9]+(?:-[a-z0-9]+)*$(?![\s\S])/u;
const UUID_PATTERN = /^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$(?![\s\S])/u;
const ISO_DATE_PATTERN = /^\d{4}-\d{2}-\d{2}$(?![\s\S])/u;

const field = (descriptor) => Object.freeze(descriptor);

const COMMON_FIELDS = [
  field({
    key: "code",
    apiKey: "code",
    label: "Código",
    type: "code",
    normalizeOnEdit: "lowercase",
    requiredAtPublication: true,
    nullable: true,
    minLength: 1,
    maxLength: 100,
    editableAfterPublication: false,
  }),
  field({
    key: "salePrice",
    apiKey: "sale_price",
    label: "Precio de venta",
    type: "clp",
    requiredAtPublication: true,
    nullable: true,
    min: 0,
    max: CATALOG_CLP_MAX,
  }),
  field({
    key: "stock",
    apiKey: "stock",
    label: "Stock",
    type: "stock",
    requiredAtPublication: true,
    nullable: true,
    min: 0,
    max: CATALOG_STOCK_MAX,
  }),
  field({
    key: "isActive",
    apiKey: "is_active",
    label: "Activo",
    type: "boolean",
    nullable: true,
    publishNonNull: true,
    formDefault: true,
  }),
  field({
    key: "imageLink",
    apiKey: "image_link",
    label: "Imagen actual",
    type: "legacy-image",
    nullable: true,
    maxLength: 8192,
  }),
];

const FIELDS_BY_KIND = Object.freeze({
  guitar: Object.freeze([
    ...COMMON_FIELDS,
    field({
      key: "model",
      apiKey: "model",
      label: "Modelo",
      type: "text",
      requiredAtPublication: true,
      nullable: true,
      minLength: 2,
      maxLength: 100,
    }),
    field({
      key: "brand",
      apiKey: "brand",
      label: "Marca",
      type: "text",
      requiredAtPublication: true,
      nullable: true,
      minLength: 2,
      maxLength: 50,
    }),
    field({
      key: "description",
      apiKey: "description",
      label: "Descripción",
      type: "text",
      nullable: true,
      minLength: 10,
      maxLength: 500,
    }),
    field({
      key: "purchasePrice",
      apiKey: "purchase_price",
      label: "Precio de compra",
      type: "clp",
      nullable: true,
      min: 0,
      max: CATALOG_CLP_MAX,
    }),
    field({
      key: "liquidationPrice",
      apiKey: "liquidation_price",
      label: "Precio de liquidación",
      type: "clp",
      nullable: true,
      min: 0,
      max: CATALOG_CLP_MAX,
    }),
    field({
      key: "purchaseDate",
      apiKey: "purchase_date",
      label: "Fecha de ingreso",
      type: "date",
      nullable: true,
    }),
    field({
      key: "woodType",
      apiKey: "wood_type",
      label: "Tipo de madera",
      type: "text",
      nullable: true,
      minLength: 2,
      maxLength: 50,
    }),
    field({
      key: "color",
      apiKey: "color",
      label: "Color",
      type: "text",
      nullable: true,
      minLength: 2,
      maxLength: 30,
    }),
    field({
      key: "fretCount",
      apiKey: "fret_count",
      label: "Cantidad de trastes",
      type: "integer",
      nullable: true,
      min: 21,
      max: 24,
    }),
    field({
      key: "isCustom",
      apiKey: "is_custom",
      label: "Guitarra personalizada",
      type: "fixed-boolean",
      nullable: false,
      fixedValue: false,
      formDefault: false,
    }),
  ]),
  body: Object.freeze([
    ...COMMON_FIELDS,
    field({
      key: "name",
      apiKey: "name",
      label: "Nombre",
      type: "text",
      requiredAtPublication: true,
      nullable: true,
      minLength: 2,
      maxLength: 200,
    }),
    field({
      key: "description",
      apiKey: "description",
      label: "Descripción",
      type: "text",
      nullable: true,
      maxLength: 500,
    }),
    field({
      key: "stageRequirements",
      apiKey: "stage_requirements",
      label: "Requisitos de etapas",
      type: "stage-requirements",
      nullable: true,
      publishNonNull: true,
      formDefault: Object.freeze({}),
    }),
  ]),
  component: Object.freeze([
    ...COMMON_FIELDS,
    field({
      key: "name",
      apiKey: "name",
      label: "Nombre",
      type: "text",
      requiredAtPublication: true,
      nullable: true,
      minLength: 2,
      maxLength: 100,
    }),
    field({
      key: "type",
      apiKey: "type",
      label: "Tipo de componente",
      type: "enum",
      requiredAtPublication: true,
      nullable: true,
      options: CATALOG_COMPONENT_TYPES,
      fixedOnNewRevision: true,
    }),
    field({
      key: "subtype",
      apiKey: "subtype",
      label: "Subtipo",
      type: "text",
      nullable: true,
      maxLength: 50,
    }),
    field({
      key: "purchasePrice",
      apiKey: "purchase_price",
      label: "Precio de compra",
      type: "clp",
      nullable: true,
      min: 0,
      max: CATALOG_CLP_MAX,
    }),
    field({
      key: "description",
      apiKey: "description",
      label: "Descripción",
      type: "text",
      nullable: true,
      maxLength: 500,
    }),
    field({
      key: "purchaseDate",
      apiKey: "purchase_date",
      label: "Fecha de compra",
      type: "date",
      nullable: true,
    }),
    field({
      key: "brand",
      apiKey: "brand",
      label: "Marca",
      type: "text",
      nullable: true,
      minLength: 2,
      maxLength: 50,
    }),
    field({
      key: "material",
      apiKey: "material",
      label: "Material",
      type: "text",
      nullable: true,
      minLength: 2,
      maxLength: 50,
    }),
    field({
      key: "compatibleBodyCodes",
      apiKey: "compatible_body_codes",
      label: "Códigos de cuerpos compatibles",
      type: "code-list",
      nullable: true,
      publishNonNull: true,
      maxItems: 1000,
      formDefault: Object.freeze([]),
    }),
  ]),
});

const FIELDS_BY_API_KEY = Object.freeze(
  Object.fromEntries(
    Object.entries(FIELDS_BY_KIND).map(([kind, descriptors]) => [
      kind,
      Object.freeze(
        Object.fromEntries(descriptors.map((descriptor) => [descriptor.apiKey, descriptor]))
      ),
    ])
  )
);

export class CatalogFieldValidationError extends TypeError {
  constructor(fields) {
    super("Catalog data is invalid.");
    this.name = "CatalogFieldValidationError";
    const distinctFields = new Map();
    for (const { field: fieldName, rule } of fields) {
      if (!distinctFields.has(fieldName)) distinctFields.set(fieldName, rule);
    }
    this.fields = [...distinctFields].map(([fieldName, rule]) => ({
      field: fieldName,
      rule,
    }));
  }
}

const isPlainRecord = (value) =>
  value !== null &&
  typeof value === "object" &&
  !Array.isArray(value) &&
  (Object.getPrototypeOf(value) === Object.prototype ||
    Object.getPrototypeOf(value) === null);

export const isCatalogResourceKind = (value) =>
  typeof value === "string" && CATALOG_RESOURCE_KINDS.includes(value);

export const assertCatalogResourceKind = (value) => {
  if (!isCatalogResourceKind(value)) {
    throw new TypeError("Catalog resource kind is invalid.");
  }
  return value;
};

export const isCatalogCode = (value) =>
  typeof value === "string" && value.length <= 100 && CODE_PATTERN.test(value);

export const assertCatalogCode = (value) => {
  if (!isCatalogCode(value)) {
    throw new TypeError("Catalog code must be lowercase kebab-case.");
  }
  return value;
};

export const isCatalogUuid = (value) =>
  typeof value === "string" && UUID_PATTERN.test(value);

export const assertCatalogUuid = (value) => {
  if (!isCatalogUuid(value)) {
    throw new TypeError("Catalog revision ID must be a UUID.");
  }
  return value;
};

export const isCatalogIsoDate = (value) => {
  if (typeof value !== "string" || !ISO_DATE_PATTERN.test(value)) return false;
  const [year, month, day] = value.split("-").map(Number);
  if (year < 1) return false;
  const parsed = new Date(0);
  parsed.setUTCHours(0, 0, 0, 0);
  parsed.setUTCFullYear(year, month - 1, day);
  return (
    parsed.getUTCFullYear() === year &&
    parsed.getUTCMonth() === month - 1 &&
    parsed.getUTCDate() === day
  );
};

export const getCatalogFieldDescriptors = (resourceKind) =>
  FIELDS_BY_KIND[assertCatalogResourceKind(resourceKind)];

export const getCatalogFieldDescriptor = (resourceKind, fieldName) =>
  getCatalogFieldDescriptors(resourceKind).find(
    (descriptor) => descriptor.key === fieldName
  ) ?? null;

export const getCatalogApiFieldDescriptor = (resourceKind, apiFieldName) =>
  Object.prototype.hasOwnProperty.call(
    FIELDS_BY_API_KEY[assertCatalogResourceKind(resourceKind)],
    apiFieldName
  )
    ? FIELDS_BY_API_KEY[assertCatalogResourceKind(resourceKind)][apiFieldName]
    : null;

export const normalizeCatalogFieldEdit = (resourceKind, fieldName, value) => {
  const descriptor = getCatalogFieldDescriptor(resourceKind, fieldName);
  if (descriptor === null) throw new TypeError("Catalog field is invalid.");

  if (typeof value === "string" && value.trim() === "") return null;
  if (descriptor.normalizeOnEdit === "lowercase" && typeof value === "string") {
    return value.toLowerCase();
  }
  if (
    ["clp", "stock", "integer"].includes(descriptor.type) &&
    typeof value === "string" &&
    /^-?\d+$(?![\s\S])/u.test(value)
  ) {
    const parsed = Number(value);
    return Number.isSafeInteger(parsed) ? parsed : value;
  }
  return cloneDefaultValue(value);
};

export const createEmptyCatalogInput = (resourceKind, initialType = null) => {
  const kind = assertCatalogResourceKind(resourceKind);
  if (
    initialType !== null &&
    (kind !== "component" || !CATALOG_COMPONENT_TYPES.includes(initialType))
  ) {
    throw new TypeError("Initial component type is invalid.");
  }
  const input = {};

  for (const descriptor of getCatalogFieldDescriptors(kind)) {
    if (descriptor.formDefault !== undefined) {
      input[descriptor.key] = cloneDefaultValue(descriptor.formDefault);
    } else if (descriptor.fixedValue !== undefined) {
      input[descriptor.key] = descriptor.fixedValue;
    } else {
      input[descriptor.key] = null;
    }
  }

  if (kind === "component" && initialType !== null) {
    input.type = initialType;
  }

  return input;
};

const cloneDefaultValue = (value) => {
  if (Array.isArray(value)) return value.map(cloneDefaultValue);
  if (isPlainRecord(value)) {
    return Object.fromEntries(
      Object.entries(value).map(([key, entry]) => [key, cloneDefaultValue(entry)])
    );
  }
  return value;
};

const normalizedBlankValue = (descriptor, value) => {
  if (
    typeof value === "string" &&
    ["code", "text", "legacy-image", "date", "clp", "stock", "integer"].includes(
      descriptor.type
    ) &&
    value.trim() === ""
  ) {
    return null;
  }
  return value;
};

const validateStageRequirements = (value, fieldName, issues) => {
  if (!isPlainRecord(value)) {
    issues.push({ field: fieldName, rule: "type_error.dict" });
    return;
  }

  for (const [type, requirement] of Object.entries(value)) {
    if (!CATALOG_COMPONENT_TYPES.includes(type)) {
      issues.push({ field: fieldName, rule: "value_error.enum" });
      continue;
    }
    if (requirement !== "required" && requirement !== "optional") {
      issues.push({ field: fieldName, rule: "value_error.enum" });
    }
  }
};

const validateFieldValue = (descriptor, value, mode, issues) => {
  const fieldName = descriptor.key;
  if (value === null) {
    if (mode === "publish" && descriptor.requiredAtPublication) {
      issues.push({ field: fieldName, rule: "value_error.missing" });
    } else if (mode === "publish" && descriptor.publishNonNull) {
      issues.push({ field: fieldName, rule: "type_error.none.not_allowed" });
    } else if (!descriptor.nullable) {
      issues.push({ field: fieldName, rule: "type_error.none.not_allowed" });
    }
    return;
  }

  if (descriptor.type === "code" || descriptor.type === "text" || descriptor.type === "legacy-image") {
    if (typeof value !== "string") {
      issues.push({ field: fieldName, rule: "type_error.str" });
      return;
    }
    if (descriptor.type === "code") {
      if (!isCatalogCode(value)) {
        issues.push({ field: fieldName, rule: "value_error.catalog_code" });
      }
      return;
    }
    if (descriptor.minLength !== undefined && value.length < descriptor.minLength) {
      issues.push({ field: fieldName, rule: "value_error.any_str.min_length" });
    }
    if (descriptor.maxLength !== undefined && value.length > descriptor.maxLength) {
      issues.push({ field: fieldName, rule: "value_error.any_str.max_length" });
    }
    return;
  }

  if (descriptor.type === "clp" || descriptor.type === "stock" || descriptor.type === "integer") {
    if (typeof value !== "number" || !Number.isSafeInteger(value)) {
      issues.push({ field: fieldName, rule: "type_error.integer" });
      return;
    }
    if (descriptor.min !== undefined && value < descriptor.min) {
      issues.push({ field: fieldName, rule: "value_error.number.not_ge" });
    }
    if (descriptor.max !== undefined && value > descriptor.max) {
      issues.push({ field: fieldName, rule: "value_error.number.not_le" });
    }
    return;
  }

  if (descriptor.type === "boolean" || descriptor.type === "fixed-boolean") {
    if (typeof value !== "boolean") {
      issues.push({ field: fieldName, rule: "type_error.bool" });
    } else if (descriptor.fixedValue !== undefined && value !== descriptor.fixedValue) {
      issues.push({ field: fieldName, rule: "value_error.const" });
    }
    return;
  }

  if (descriptor.type === "enum") {
    if (typeof value !== "string") {
      issues.push({ field: fieldName, rule: "type_error.str" });
    } else if (!descriptor.options.includes(value)) {
      issues.push({ field: fieldName, rule: "value_error.enum" });
    }
    return;
  }

  if (descriptor.type === "date") {
    if (typeof value !== "string") {
      issues.push({ field: fieldName, rule: "type_error.str" });
    } else if (!isCatalogIsoDate(value)) {
      issues.push({ field: fieldName, rule: "value_error.date" });
    }
    return;
  }

  if (descriptor.type === "stage-requirements") {
    validateStageRequirements(value, fieldName, issues);
    return;
  }

  if (descriptor.type === "code-list") {
    if (!Array.isArray(value)) {
      issues.push({ field: fieldName, rule: "type_error.list" });
      return;
    }
    if (value.length > descriptor.maxItems) {
      issues.push({ field: fieldName, rule: "value_error.list.max_items" });
    }
    const seen = new Set();
    for (const code of value) {
      if (!isCatalogCode(code)) {
        issues.push({ field: fieldName, rule: "value_error.catalog_code" });
      } else if (seen.has(code)) {
        issues.push({ field: fieldName, rule: "value_error.list.unique_items" });
      }
      seen.add(code);
    }
  }
};

export const validateCatalogInput = (resourceKind, value, { mode = "draft" } = {}) => {
  const kind = assertCatalogResourceKind(resourceKind);
  if (mode !== "draft" && mode !== "publish") {
    throw new TypeError("Catalog validation mode is invalid.");
  }
  if (!isPlainRecord(value)) {
    throw new CatalogFieldValidationError([
      { field: "data", rule: "type_error.dict" },
    ]);
  }

  const descriptors = getCatalogFieldDescriptors(kind);
  const fieldsByName = new Map(descriptors.map((descriptor) => [descriptor.key, descriptor]));
  const normalized = {};
  const issues = [];

  for (const [fieldName, rawValue] of Object.entries(value)) {
    const descriptor = fieldsByName.get(fieldName);
    if (!descriptor) {
      issues.push({ field: "data", rule: "value_error.extra" });
      continue;
    }
    const fieldValue = normalizedBlankValue(descriptor, rawValue);
    if (fieldValue !== undefined) {
      normalized[fieldName] = cloneDefaultValue(fieldValue);
      validateFieldValue(descriptor, fieldValue, mode, issues);
    }
  }

  if (kind === "guitar" && normalized.isCustom !== undefined && normalized.isCustom !== false) {
    issues.push({ field: "isCustom", rule: "value_error.const" });
  }

  if (mode === "publish") {
    for (const descriptor of descriptors) {
      if (
        descriptor.requiredAtPublication &&
        !Object.prototype.hasOwnProperty.call(normalized, descriptor.key)
      ) {
        issues.push({ field: descriptor.key, rule: "value_error.missing" });
      }
    }
  }

  if (issues.length > 0) {
    throw new CatalogFieldValidationError(issues);
  }
  return normalized;
};

export const assertPreservedCatalogImageLink = (
  resourceKind,
  value,
  baselineData = null
) => {
  const kind = assertCatalogResourceKind(resourceKind);
  const normalized = validateCatalogInput(kind, value);
  if (!Object.prototype.hasOwnProperty.call(normalized, "imageLink")) return true;
  if (normalized.imageLink === null) return true;
  if (!isPlainRecord(baselineData) || baselineData.imageLink !== normalized.imageLink) {
    throw new CatalogFieldValidationError([
      { field: "imageLink", rule: "catalog.image_replacement_requires_asset" },
    ]);
  }
  return true;
};

const assertPublishedFieldsAreImmutable = (resourceKind, value, baselineData) => {
  if (!isPlainRecord(baselineData)) return;

  const issues = [];
  for (const descriptor of getCatalogFieldDescriptors(resourceKind)) {
    if (
      descriptor.editableAfterPublication === false &&
      Object.prototype.hasOwnProperty.call(value, descriptor.key) &&
      value[descriptor.key] !== baselineData[descriptor.key]
    ) {
      issues.push({
        field: descriptor.key,
        rule: "catalog.field_immutable_after_publication",
      });
    }
  }

  if (issues.length > 0) throw new CatalogFieldValidationError(issues);
};

export const serializeCatalogData = (resourceKind, value, options = {}) => {
  const kind = assertCatalogResourceKind(resourceKind);
  const normalized = validateCatalogInput(kind, value, options);
  const serialized = {};
  assertPublishedFieldsAreImmutable(kind, normalized, options.baselineData ?? null);

  if (Object.prototype.hasOwnProperty.call(normalized, "imageLink")) {
    assertPreservedCatalogImageLink(kind, normalized, options.baselineData ?? null);
  }

  for (const descriptor of getCatalogFieldDescriptors(kind)) {
    if (Object.prototype.hasOwnProperty.call(normalized, descriptor.key)) {
      serialized[descriptor.apiKey] = cloneDefaultValue(normalized[descriptor.key]);
    } else if (descriptor.fixedValue !== undefined) {
      serialized[descriptor.apiKey] = descriptor.fixedValue;
    }
  }

  return serialized;
};

export const deserializeCatalogData = (resourceKind, value, options = {}) => {
  const kind = assertCatalogResourceKind(resourceKind);
  if (!isPlainRecord(value)) {
    throw new CatalogFieldValidationError([
      { field: "data", rule: "type_error.dict" },
    ]);
  }

  const descriptors = getCatalogFieldDescriptors(kind);
  const byApiKey = FIELDS_BY_API_KEY[kind];
  const input = {};
  const unknownKeys = Object.keys(value).filter(
    (key) => !Object.prototype.hasOwnProperty.call(byApiKey, key)
  );
  if (unknownKeys.length > 0) {
    throw new CatalogFieldValidationError([
      { field: "data", rule: "value_error.extra" },
    ]);
  }

  for (const descriptor of descriptors) {
    if (Object.prototype.hasOwnProperty.call(value, descriptor.apiKey)) {
      input[descriptor.key] = cloneDefaultValue(value[descriptor.apiKey]);
    } else if (descriptor.formDefault !== undefined) {
      input[descriptor.key] = cloneDefaultValue(descriptor.formDefault);
    } else if (descriptor.fixedValue !== undefined) {
      input[descriptor.key] = descriptor.fixedValue;
    } else {
      input[descriptor.key] = null;
    }
  }

  const normalized = validateCatalogInput(kind, input, options);
  for (const descriptor of descriptors) {
    if (!Object.prototype.hasOwnProperty.call(normalized, descriptor.key)) {
      normalized[descriptor.key] = null;
    }
  }
  return normalized;
};

export const validateComponentCompatibility = (
  value,
  bodyOptions,
  { allowUnlisted = false } = {}
) => {
  const issues = [];
  const componentType = value?.type;
  const compatibleBodyCodes = value?.compatibleBodyCodes;

  if (!CATALOG_COMPONENT_TYPES.includes(componentType)) {
    issues.push({ field: "type", rule: "value_error.enum" });
  }
  if (compatibleBodyCodes == null) {
    return { valid: issues.length === 0, fields: issues };
  }
  if (!Array.isArray(compatibleBodyCodes)) {
    issues.push({ field: "compatibleBodyCodes", rule: "type_error.list" });
    return { valid: false, fields: issues };
  }
  const seenCodes = new Set();
  for (const code of compatibleBodyCodes) {
    if (!isCatalogCode(code)) {
      issues.push({ field: "compatibleBodyCodes", rule: "value_error.catalog_code" });
    } else if (seenCodes.has(code)) {
      issues.push({ field: "compatibleBodyCodes", rule: "value_error.list.unique_items" });
    }
    seenCodes.add(code);
  }
  if (compatibleBodyCodes.length === 0) {
    return { valid: issues.length === 0, fields: issues };
  }
  if (!Array.isArray(bodyOptions)) {
    return {
      valid: false,
      fields: [...issues, { field: "compatibleBodyCodes", rule: "catalog.body_options_required" }],
    };
  }

  const optionsByCode = new Map(bodyOptions.map((option) => [option?.code, option]));
  for (const code of compatibleBodyCodes) {
    if (!isCatalogCode(code)) continue;
    const option = optionsByCode.get(code);
    if (!option) {
      if (!allowUnlisted) {
        issues.push({ field: "compatibleBodyCodes", rule: "catalog.body_option_unavailable" });
      }
    } else if (option.isActive !== true) {
      issues.push({ field: "compatibleBodyCodes", rule: "catalog.body_inactive" });
    } else if (
      !isPlainRecord(option.stageRequirements) ||
      !Object.prototype.hasOwnProperty.call(option.stageRequirements, componentType)
    ) {
      issues.push({ field: "compatibleBodyCodes", rule: "catalog.body_stage_incompatible" });
    }
  }

  return { valid: issues.length === 0, fields: issues };
};
