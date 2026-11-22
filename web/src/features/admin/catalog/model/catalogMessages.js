import {
  CATALOG_COMPONENT_TYPES,
  CATALOG_RESOURCE_KINDS,
  assertCatalogCode,
  assertCatalogResourceKind,
  getCatalogApiFieldDescriptor,
  getCatalogFieldDescriptor,
} from "./catalogFields.js";

const CATALOG_ERROR_MESSAGES = Object.freeze({
  catalog_revision_stale:
    "El borrador cambió en otra sesión. Recárgalo antes de guardar.",
  catalog_live_conflict:
    "El producto publicado cambió. Revisa los datos actuales antes de continuar.",
  catalog_stock_conflict:
    "El stock cambió desde que abriste el borrador. Revisa el inventario.",
  catalog_identity_conflict:
    "El código entra en conflicto con otro producto o borrador.",
  catalog_revision_closed:
    "Este borrador ya está cerrado y no puede modificarse.",
  catalog_pending_revision:
    "Este producto tiene cambios pendientes. Publícalos o descártalos antes de cambiar su disponibilidad.",
  catalog_compatibility_invalid:
    "La compatibilidad seleccionada ya no es válida para este componente.",
  catalog_payload_invalid:
    "Los datos del catálogo están incompletos o no son válidos.",
  catalog_request_too_large: "La solicitud supera el tamaño permitido.",
  catalog_body_stage_in_use:
    "No se puede quitar esta etapa: la usan componentes compatibles activos.",
  catalog_media_unavailable: "La carga de imágenes no está disponible.",
  catalog_image_invalid: "La imagen no es válida o su formato no está admitido.",
  catalog_image_too_large: "La imagen supera el tamaño permitido.",
  catalog_upload_failed: "No se pudo completar la carga de la imagen.",
  catalog_gallery_unavailable: "La galería de fotos no está disponible para este borrador.",
  catalog_gallery_limit: "La galería admite hasta 8 fotos.",
  catalog_gallery_upload_failed:
    "No se pudo cargar esta foto. Las fotos ya cargadas se conservaron y puedes reintentar las pendientes.",
  catalog_gallery_pending:
    "Sube o descarta las fotos locales antes de guardar o publicar.",
  abort_error: "La solicitud fue cancelada.",
  network_error: "No se pudo conectar con el servidor.",
  invalid_response: "El servidor devolvió una respuesta no válida.",
});

const SPECIAL_FIELD_NAMES = new Set([
  "asset_id",
  "category",
  "content_type",
  "data",
  "expected_version",
  "page",
  "page_size",
  "primary_asset_id",
  "gallery",
  "publication",
  "resource_kind",
  "revision_id",
  "reviewed_live_token",
  "section",
  "search",
  "sort",
]);

const SAFE_RULE_PATTERN = /^[a-z0-9_.-]{1,80}$(?![\s\S])/u;
const BODY_STAGE_COMPONENT_LIMIT = 5;

const isRecord = (value) =>
  value !== null &&
  typeof value === "object" &&
  !Array.isArray(value) &&
  (Object.getPrototypeOf(value) === Object.prototype ||
    Object.getPrototypeOf(value) === null);

const canonicalFieldName = (resourceKind, fieldName) => {
  if (typeof fieldName !== "string") return null;
  if (SPECIAL_FIELD_NAMES.has(fieldName)) return fieldName;

  const kinds = resourceKind
    ? [assertCatalogResourceKind(resourceKind)]
    : CATALOG_RESOURCE_KINDS;
  for (const kind of kinds) {
    const descriptor =
      getCatalogFieldDescriptor(kind, fieldName) ??
      getCatalogApiFieldDescriptor(kind, fieldName);
    if (descriptor !== null) return descriptor.apiKey;
  }
  return null;
};

const mapSafeFieldEntries = (entries, resourceKind) => {
  if (!Array.isArray(entries)) return [];
  const fields = new Map();

  for (const entry of entries) {
    if (!isRecord(entry)) continue;
    const field = canonicalFieldName(resourceKind, entry.field);
    if (field === null || fields.has(field)) continue;
    const rule =
      typeof entry.rule === "string" && SAFE_RULE_PATTERN.test(entry.rule)
        ? entry.rule
        : "invalid";
    fields.set(field, rule);
  }

  return [...fields].map(([field, rule]) => Object.freeze({ field, rule }));
};

const mapBodyStageInUse = (error) => {
  if (
    error?.code !== "catalog_body_stage_in_use" ||
    error.status !== 409 ||
    !isRecord(error.details) ||
    !Array.isArray(error.details.components)
  ) {
    return null;
  }

  let bodyCode;
  try {
    bodyCode = assertCatalogCode(error.details.body_code);
  } catch {
    return null;
  }

  const seenCodes = new Set();
  const components = [];
  for (const entry of error.details.components.slice(0, 50)) {
    if (!isRecord(entry) || !CATALOG_COMPONENT_TYPES.includes(entry.type)) continue;
    if (
      typeof entry.name !== "string" ||
      entry.name.length < 2 ||
      entry.name.length > 100
    ) {
      continue;
    }

    let code;
    try {
      code = assertCatalogCode(entry.code);
    } catch {
      continue;
    }
    if (seenCodes.has(code)) continue;
    seenCodes.add(code);
    components.push(Object.freeze({ code, name: entry.name, type: entry.type }));
    if (components.length === BODY_STAGE_COMPONENT_LIMIT) break;
  }

  return Object.freeze({ bodyCode, components: Object.freeze(components) });
};

export const getCatalogFieldLabel = (resourceKind, fieldName) => {
  const canonicalName = canonicalFieldName(resourceKind, fieldName);
  if (canonicalName === null) return "Datos del catálogo";

  if (!SPECIAL_FIELD_NAMES.has(canonicalName)) {
    const kinds = resourceKind
      ? [assertCatalogResourceKind(resourceKind)]
      : CATALOG_RESOURCE_KINDS;
    for (const kind of kinds) {
      const descriptor = getCatalogApiFieldDescriptor(kind, canonicalName);
      if (descriptor !== null) return descriptor.label;
    }
  }

  const labels = {
    asset_id: "Imagen",
    category: "Categoría",
    content_type: "Formato de imagen",
    data: "Datos del catálogo",
    expected_version: "Versión del borrador",
    page: "Página",
    page_size: "Tamaño de página",
    primary_asset_id: "Imagen principal",
    gallery: "Galería de fotos",
    publication: "Estado de publicación",
    resource_kind: "Tipo de recurso",
    revision_id: "Identificador del borrador",
    reviewed_live_token: "Versión publicada revisada",
    section: "Sección",
    search: "Búsqueda",
    sort: "Orden",
  };
  return Object.prototype.hasOwnProperty.call(labels, canonicalName)
    ? labels[canonicalName]
    : "Datos del catálogo";
};

export const mapCatalogPayloadFieldErrors = (error, resourceKind = null) => {
  if (
    error?.code !== "catalog_payload_invalid" ||
    error?.status !== 422 ||
    !isRecord(error.details) ||
    error.details.reason !== "invalid_payload"
  ) {
    return [];
  }
  return mapSafeFieldEntries(error.details.fields, resourceKind);
};

export const mapCatalogError = (error, resourceKind = null) => {
  const isLocalValidation =
    error?.name === "CatalogFieldValidationError" && Array.isArray(error.fields);
  const code = isLocalValidation
    ? "catalog_field_invalid"
    : typeof error?.code === "string" && /^[a-z0-9_.-]{1,80}$(?![\s\S])/u.test(error.code)
      ? error.code
      : "unknown_error";
  const isPayloadValidation =
    code === "catalog_payload_invalid" && error?.status === 422;
  const fields = isLocalValidation
    ? mapSafeFieldEntries(error.fields, resourceKind)
    : isPayloadValidation
      ? mapCatalogPayloadFieldErrors(error, resourceKind)
      : [];
  const message = fields.length > 0
    ? fields
        .map(
          ({ field, rule }) =>
            `${getCatalogFieldLabel(resourceKind, field)}. ${getCatalogFieldRuleMessage(rule)}`
        )
        .join(" ")
    : isLocalValidation
      ? "No se pudieron validar los datos del catálogo"
      : Object.prototype.hasOwnProperty.call(CATALOG_ERROR_MESSAGES, code)
        ? CATALOG_ERROR_MESSAGES[code]
        : "No se pudo completar la operación del catálogo.";

  return Object.freeze({
    code,
    message,
    fields: Object.freeze(fields),
    bodyStageInUse: mapBodyStageInUse(error),
  });
};

export const getCatalogFieldRuleMessage = (rule) => {
  const messages = {
    "catalog.field_immutable_after_publication":
      "El código no se puede cambiar después de publicar el recurso.",
    "catalog.body_inactive": "El cuerpo ya no está activo.",
    "catalog.body_option_unavailable": "El cuerpo seleccionado ya no está disponible.",
    "catalog.body_options_required": "Actualiza la lista de cuerpos compatibles.",
    "catalog.body_stage_incompatible": "El cuerpo no admite esta etapa.",
    "catalog.image_replacement_requires_asset":
      "Las imágenes nuevas deben cargarse como un archivo.",
    "catalog.asset_revision_mismatch":
      "La imagen cargada no pertenece a este borrador.",
    "type_error.bool": "El valor debe ser verdadero o falso.",
    "type_error.dict": "El valor debe ser un objeto válido.",
    "type_error.integer": "Ingresa un número entero seguro.",
    "type_error.list": "El valor debe ser una lista válida.",
    "type_error.none.not_allowed": "Este campo no puede quedar vacío al publicar.",
    "type_error.str": "El valor debe ser texto.",
    "value_error.any_str.max_length": "El texto supera el largo permitido.",
    "value_error.any_str.min_length": "El texto es más corto que el mínimo permitido.",
    "value_error.catalog_code": "Usa un código en minúsculas y separado por guiones.",
    "value_error.date": "Ingresa una fecha válida.",
    "value_error.enum": "Selecciona una opción válida.",
    "value_error.extra": "El campo no está permitido.",
    "value_error.list.max_items": "La lista supera la cantidad permitida.",
    "value_error.list.unique_items": "La lista no puede contener valores repetidos.",
    "value_error.missing": "Este campo es obligatorio para publicar.",
    "value_error.number.not_ge": "El valor es menor que el mínimo permitido.",
    "value_error.number.not_le": "El valor supera el máximo permitido.",
    "value_error.str.regex": "El formato del valor no es válido.",
  };
  return Object.prototype.hasOwnProperty.call(messages, rule)
    ? messages[rule]
    : "Revisa el valor de este campo.";
};
