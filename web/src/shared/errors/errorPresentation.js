const DEFAULT_ERROR_MESSAGE = "Ocurrió un problema inesperado. Inténtalo nuevamente.";

const STATUS_MESSAGES = Object.freeze({
  0: "No pudimos conectar con el servicio.",
  401: "Tu sesión no es válida. Inicia sesión nuevamente.",
  403: "No tienes permisos para realizar esta acción.",
  404: "No encontramos la información solicitada.",
  409: "No pudimos completar la operación porque los datos cambiaron.",
  422: "Revisa los datos ingresados e inténtalo nuevamente.",
  429: "Hay demasiadas solicitudes. Espera un momento e inténtalo nuevamente.",
  500: "Ocurrió un problema en el servicio. Inténtalo nuevamente.",
  503: "El servicio no está disponible temporalmente.",
});

const ERROR_MESSAGES = Object.freeze({
  abort_error: "La operación fue cancelada.",
  body_required: "Elige un cuerpo antes de guardar.",
  body_not_found: "El cuerpo seleccionado ya no está disponible.",
  address_default_conflict: "No pudimos cambiar la dirección predeterminada.",
  address_limit_reached: "Alcanzaste el límite de direcciones guardadas. Elimina una para agregar otra.",
  address_not_found: "No encontramos esa dirección.",
  application_error: "Ocurrió un problema inesperado. Inténtalo nuevamente.",
  authentication_required: "Inicia sesión para continuar.",
  auth_operation_in_progress: "Espera a que termine la operación de autenticación.",
  catalog_body_in_use: "No pudimos actualizar el cuerpo porque todavía está en uso.",
  catalog_price_unavailable: "El precio de un producto cambió. Actualiza el carrito antes de reintentar.",
  checkout_amount_out_of_range: "El total del pedido no está disponible dentro del rango permitido.",
  checkout_validation_error: "Revisa los datos del pedido antes de continuar.",
  conflict: "No pudimos completar la operación porque los datos cambiaron.",
  component_not_found: "Un componente seleccionado ya no está disponible.",
  custom_build_body_unavailable: "El cuerpo seleccionado ya no tiene disponibilidad.",
  custom_build_component_incompatible: "La configuración personalizada tiene componentes incompatibles.",
  custom_build_component_unavailable: "Un componente seleccionado ya no tiene disponibilidad.",
  custom_build_component_type_mismatch: "La configuración personalizada tiene un componente no válido.",
  custom_build_duplicate_component_category: "La configuración personalizada repite una categoría.",
  custom_build_invalid_code: "La configuración personalizada contiene un código no válido.",
  custom_build_invalid_component_category: "La configuración personalizada contiene una categoría no válida.",
  custom_build_invalid_components: "La configuración personalizada necesita actualizarse antes de comprar.",
  custom_build_invalid_transition: "Esta configuración personalizada no puede cambiar a ese estado.",
  custom_build_missing_required_categories: "Completa las etapas obligatorias antes de guardar.",
  custom_build_not_editable: "Esta configuración personalizada ya no se puede editar.",
  custom_build_not_found: "No encontramos esa configuración personalizada.",
  custom_build_not_applicable_categories: "La configuración incluye selecciones que no aplican al cuerpo elegido.",
  custom_build_not_orderable: "La configuración personalizada ya no está disponible para comprar.",
  custom_build_price_unavailable: "El precio de la configuración cambió. Actualízala antes de reintentar.",
  database_unavailable: "El servicio no está disponible temporalmente.",
  duplicate_component_code: "La configuración personalizada repite un componente.",
  guitar_not_found: "No encontramos esa guitarra.",
  http_error: "No pudimos completar la solicitud.",
  idempotency_conflict: "Esta solicitud ya fue asociada a otro pedido.",
  incompatible_selection: "Algunas selecciones se quitaron porque no son compatibles con el cuerpo elegido.",
  insufficient_stock: "La disponibilidad cambió. Revisa el carrito antes de reintentar.",
  internal_error: "Ocurrió un problema en el servicio. Inténtalo nuevamente.",
  invalid_credentials: "El correo o la contraseña no son correctos.",
  invalid_path: "No pudimos preparar la solicitud.",
  invalid_request: "No pudimos preparar la solicitud.",
  invalid_response: "El servicio devolvió una respuesta no válida.",
  network_error: "No pudimos conectar con el servicio.",
  order_not_found: "No encontramos ese pedido.",
  permission_denied: "No tienes permisos para realizar esta acción.",
  review_data_conflict: "No pudimos procesar esta reseña.",
  review_exists: "Ya tienes una reseña para esta guitarra.",
  review_not_eligible: "Solo puedes reseñar guitarras de pedidos entregados.",
  review_not_found: "No encontramos esa reseña.",
  shipment_invalid_transition: "No pudimos actualizar el estado del envío.",
  shipment_link_ambiguous: "No pudimos determinar el pedido asociado al envío.",
  shipment_not_found: "No encontramos ese envío.",
  shipment_order_state_conflict: "El estado del envío y del pedido no permite esta operación.",
  stale_custom_build: "La configuración cambió. Recarga el borrador más reciente antes de guardar.",
  too_many_requests: "Demasiados intentos. Espera unos minutos y vuelve a intentarlo.",
  unsupported_email_identity: "Usa un correo electrónico válido.",
  unknown_error: "Ocurrió un problema inesperado. Inténtalo nuevamente.",
  user_not_found: "No encontramos ese usuario.",
  validation_error: "Revisa los datos ingresados e inténtalo nuevamente.",
  wishlist_exists: "Esta guitarra ya está en tus favoritos.",
  wishlist_not_found: "No encontramos ese favorito.",
});

const CONTEXT_MESSAGES = Object.freeze({
  checkout: Object.freeze({
    authentication_required: "Inicia sesión para confirmar el pedido.",
    conflict: "Los datos del pedido cambiaron. Actualiza el carrito e inténtalo nuevamente.",
    network_error: "No pudimos confirmar la conexión con el servicio de pedidos.",
    invalid_response: "No pudimos validar la respuesta del servicio de pedidos.",
  }),
  customizer: Object.freeze({
    authentication_required: "Inicia sesión para guardar esta configuración personalizada.",
    catalog_price_unavailable: "El precio cambió. Actualiza la configuración antes de reintentar.",
    conflict: "La configuración o el carrito cambiaron. Revisa el estado actual e inténtalo nuevamente.",
    custom_build_price_unavailable: "El precio de la configuración cambió. Actualízala antes de reintentar.",
    database_unavailable: "El servicio de configuraciones no está disponible temporalmente.",
    insufficient_stock: "La disponibilidad cambió. Revisa la configuración antes de reintentar.",
    network_error: "No pudimos conectar con el servicio de configuraciones.",
    invalid_response: "No pudimos validar la respuesta de la configuración.",
  }),
  customizer_catalog: Object.freeze({
    network_error: "No pudimos conectar con el catálogo.",
    invalid_response: "No pudimos validar la respuesta del catálogo.",
  }),
  login: Object.freeze({
    authentication_required: "Inicia sesión para continuar.",
    network_error: "No pudimos conectar con el servicio de inicio de sesión.",
    invalid_response: "No pudimos validar la respuesta de inicio de sesión.",
  }),
  order_confirmation: Object.freeze({
    authentication_required: "Inicia sesión para consultar la confirmación del pedido.",
    network_error: "No se pudo conectar con el servidor. Inténtalo nuevamente.",
    invalid_response: "La confirmación recibió una respuesta inválida. Inténtalo nuevamente.",
  }),
  registration: Object.freeze({
    database_unavailable: "El servicio de registro no está disponible temporalmente.",
    network_error: "No pudimos conectar con el servicio de registro.",
    invalid_response: "No pudimos validar la respuesta del servicio de registro.",
    validation_error: "Revisa los datos ingresados e inténtalo nuevamente.",
  }),
  session_retry: Object.freeze({
    network_error: "No fue posible comprobar la sesión. Inténtalo nuevamente.",
    invalid_response: "No fue posible validar la sesión. Inténtalo nuevamente.",
    database_unavailable: "No fue posible comprobar la sesión porque el servicio no está disponible.",
  }),
  wishlist: Object.freeze({
    network_error: "No pudimos conectar con el servicio de favoritos.",
    invalid_response: "No pudimos validar la respuesta de favoritos.",
  }),
});

const CONTEXT_STATUS_MESSAGES = Object.freeze({
  login: Object.freeze({
    401: "El correo o la contraseña no son correctos.",
  }),
  session_retry: Object.freeze({
    401: "Tu sesión no es válida. Inicia sesión nuevamente.",
  }),
});

const CONTEXT_DETAIL_MESSAGES = Object.freeze({
  checkout: Object.freeze({
    catalog_price_unavailable: Object.freeze([
      "El precio de un producto cambió. Actualiza el carrito antes de reintentar.",
    ]),
    conflict: Object.freeze([
      "Los datos del pedido cambiaron. Actualiza el carrito antes de reintentar.",
    ]),
    custom_build_component_incompatible: Object.freeze([
      "Actualiza la configuración personalizada antes de reintentar.",
    ]),
    custom_build_invalid_components: Object.freeze([
      "Actualiza la configuración personalizada antes de reintentar.",
    ]),
    custom_build_not_orderable: Object.freeze([
      "Actualiza la configuración personalizada antes de reintentar.",
    ]),
    custom_build_price_unavailable: Object.freeze([
      "El precio de la configuración cambió. Actualízala antes de reintentar.",
    ]),
    insufficient_stock: Object.freeze([
      "Uno o más productos ya no tienen disponibilidad suficiente.",
    ]),
  }),
});

const SAFE_FIELD_PATTERN = /^[A-Za-z][A-Za-z0-9_.-]{0,99}$/u;
const SAFE_TOKEN_PATTERN = /^[a-z][a-z0-9_.-]{0,100}$/u;
const INHERITED_FIELD_NAMES = new Set(Object.getOwnPropertyNames(Object.prototype));
const LOCAL_CHECKOUT_FIELDS = new Set([
  "address_id",
  "address_type",
  "commune",
  "directions",
  "items",
  "region",
  "shippingAddress",
  "shipping_address",
  "street_name",
]);

const hasOwn = (value, key) =>
  value !== null &&
  (typeof value === "object" || typeof value === "function") &&
  Object.prototype.hasOwnProperty.call(value, key);

const isPlainObject = (value) =>
  value !== null && typeof value === "object" && !Array.isArray(value);

const createFieldErrorRecord = () => Object.create(null);

const normalizeFallback = (fallback) =>
  typeof fallback === "string" && fallback.trim()
    ? fallback.trim()
    : DEFAULT_ERROR_MESSAGE;

const normalizeCode = (value) => {
  if (typeof value !== "string") return null;
  const code = value.trim().toLowerCase();
  return SAFE_TOKEN_PATTERN.test(code) ? code : null;
};

const normalizeStatus = (value) =>
  Number.isSafeInteger(value) && value >= 0 ? value : null;

export const isSafeFieldKey = (value) =>
  typeof value === "string" &&
  !INHERITED_FIELD_NAMES.has(value) &&
  SAFE_FIELD_PATTERN.test(value);

const normalizeFieldKey = (value, rootField = null) => {
  if (typeof value !== "string") return null;
  const field = value.trim();
  if (field === "__root__") {
    return isSafeFieldKey(rootField) ? rootField : null;
  }
  return isSafeFieldKey(field) ? field : null;
};

const fieldFromLocation = (location, rootField) => {
  if (!Array.isArray(location)) return normalizeFieldKey(location, rootField);
  for (let index = location.length - 1; index >= 0; index -= 1) {
    if (typeof location[index] !== "string") continue;
    return normalizeFieldKey(location[index], rootField);
  }
  return null;
};

const fieldLabel = Object.freeze({
  address_id: "la dirección guardada",
  address_type: "el tipo de dirección",
  birth_date: "la fecha de nacimiento",
  code: "el código",
  comment: "el comentario",
  commune: "la comuna",
  current_password: "la contraseña actual",
  directions: "las indicaciones",
  email: "el correo electrónico",
  first_name: "el nombre",
  items: "los productos",
  last_name: "el apellido",
  password: "la contraseña",
  phone: "el teléfono",
  rating: "la calificación",
  region: "la región",
  rut: "el RUT",
  shipping_address: "la dirección de envío",
  shippingAddress: "la dirección de envío",
  street_name: "la calle y número",
});

const TYPE_MESSAGES = Object.freeze({
  "type_error.integer": "Ingresa un número entero válido.",
  "type_error.str": "Ingresa un texto válido.",
  "value_error.any_str.max_length": "El texto es demasiado largo.",
  "value_error.any_str.min_length": "El texto es demasiado corto.",
  "value_error.email": "Ingresa un correo electrónico válido.",
  "value_error.missing": "Completa este campo.",
  "value_error.number.not_ge": "Ingresa un valor válido.",
  "value_error.number.not_gt": "Ingresa un valor válido.",
  "value_error.str.max_length": "El texto es demasiado largo.",
  "value_error.str.min_length": "El texto es demasiado corto.",
  "value_error.str.regex": "Ingresa un formato válido.",
  greater_than_equal: "Ingresa un valor válido.",
  missing: "Completa este campo.",
  string_too_long: "El texto es demasiado largo.",
  string_too_short: "El texto es demasiado corto.",
  type_error: "Ingresa un valor válido.",
});

const readDetailField = (details) =>
  isPlainObject(details) ? normalizeFieldKey(details.field) : null;

const registrationFieldMessage = (errorCode, field) => {
  if (errorCode === "conflict") {
    if (field === "email") return "Ya existe una cuenta con ese correo.";
    if (field === "rut") return "Ya existe una cuenta con ese RUT.";
    return "Los datos de la cuenta ya están registrados.";
  }
  if (errorCode === "unsupported_email_identity" && field === "email") {
    return "Usa un correo electrónico válido.";
  }
  return null;
};

const copyLocalCheckoutFieldErrors = (source, target) => {
  if (!isPlainObject(source)) return;

  for (const [field, message] of Object.entries(source)) {
    const normalizedField = normalizeFieldKey(field);
    if (
      !normalizedField ||
      !LOCAL_CHECKOUT_FIELDS.has(normalizedField) ||
      hasOwn(target, normalizedField)
    ) {
      continue;
    }
    if (typeof message === "string" && message.trim()) {
      target[normalizedField] = message.trim();
    }
  }
};

export const presentError = (
  error,
  fallback = DEFAULT_ERROR_MESSAGE,
  context = null,
) => {
  const code = normalizeCode(error?.code);
  const status = normalizeStatus(error?.status);
  const isGenericHttpError = code === "http_error";
  const contextMessages =
    typeof context === "string" && hasOwn(CONTEXT_MESSAGES, context)
      ? CONTEXT_MESSAGES[context]
      : null;
  const contextStatusMessages =
    typeof context === "string" && hasOwn(CONTEXT_STATUS_MESSAGES, context)
      ? CONTEXT_STATUS_MESSAGES[context]
      : null;

  if (status === 422 && code === "http_error") {
    if (context === "checkout") return "Revisa los datos del pedido antes de continuar.";
    if (context === "registration") {
      return "Revisa los datos ingresados e inténtalo nuevamente.";
    }
  }

  if (context === "registration" && code === "conflict") {
    const fieldMessage = registrationFieldMessage(code, readDetailField(error?.details));
    if (fieldMessage) return fieldMessage;
  }

  if (
    isGenericHttpError &&
    contextStatusMessages &&
    status !== null &&
    hasOwn(contextStatusMessages, status)
  ) {
    return contextStatusMessages[status];
  }

  if (!isGenericHttpError && contextMessages && code && hasOwn(contextMessages, code)) {
    return contextMessages[code];
  }
  if (!isGenericHttpError && code && hasOwn(ERROR_MESSAGES, code)) {
    return ERROR_MESSAGES[code];
  }
  if (!isGenericHttpError && code?.endsWith("_not_found")) {
    return "No encontramos la información solicitada.";
  }
  if (status !== null && hasOwn(STATUS_MESSAGES, status)) return STATUS_MESSAGES[status];
  return normalizeFallback(fallback);
};

export const presentFieldError = (
  field,
  { type, code, errorCode, status, context = null, fallback = "Revisa este campo." } = {},
) => {
  const normalizedField = normalizeFieldKey(field);
  if (!normalizedField) return null;

  if (context === "registration") {
    const registrationMessage = registrationFieldMessage(errorCode, normalizedField);
    if (registrationMessage) return registrationMessage;
  }

  const normalizedErrorCode = normalizeCode(errorCode);
  const normalizedDetailCode = normalizeCode(code);
  const normalizedType = normalizeCode(type);
  if (normalizedErrorCode === "invalid_current_password" && normalizedField === "current_password") {
    return "La contraseña actual no es correcta.";
  }
  if (
    normalizedErrorCode === "unsupported_email_identity" &&
    normalizedField === "email"
  ) {
    return "Usa un correo electrónico válido.";
  }
  if (normalizedDetailCode && hasOwn(TYPE_MESSAGES, normalizedDetailCode)) {
    return TYPE_MESSAGES[normalizedDetailCode];
  }
  if (normalizedType && hasOwn(TYPE_MESSAGES, normalizedType)) {
    return TYPE_MESSAGES[normalizedType];
  }
  if (normalizedType?.includes("email") && normalizedField === "email") {
    return "Ingresa un correo electrónico válido.";
  }

  const label = hasOwn(fieldLabel, normalizedField)
    ? fieldLabel[normalizedField]
    : null;
  if (normalizedType === "value_error.missing" || normalizedType === "missing") {
    return label ? `Completa ${label}.` : "Completa este campo.";
  }
  if (
    normalizedErrorCode === "validation_error" ||
    normalizedErrorCode === "http_error" ||
    normalizedErrorCode === "conflict" ||
    normalizeStatus(status) === 422
  ) {
    return label ? `Revisa ${label}.` : normalizeFallback(fallback);
  }
  return normalizeFallback(fallback);
};

export const getFieldErrors = (
  error,
  { rootField = null, context = null, fallback = "Revisa este campo." } = {},
) => {
  const fieldErrors = createFieldErrorRecord();
  const details = error?.details;
  const errorCode = normalizeCode(error?.code);
  const status = normalizeStatus(error?.status);

  if (errorCode === "checkout_validation_error") {
    copyLocalCheckoutFieldErrors(error?.fieldErrors, fieldErrors);
  }

  const assign = (field, descriptor = {}) => {
    const normalizedField = normalizeFieldKey(field, rootField);
    if (!normalizedField || hasOwn(fieldErrors, normalizedField)) return;
    const message = presentFieldError(normalizedField, {
      ...descriptor,
      context,
      errorCode,
      fallback,
      status,
    });
    if (message) fieldErrors[normalizedField] = message;
  };

  if (Array.isArray(details)) {
    for (const detail of details) {
      if (!isPlainObject(detail)) continue;
      assign(fieldFromLocation(detail.loc, rootField), {
        code: detail.code ?? detail.reason,
        type: detail.type,
      });
    }
    return fieldErrors;
  }

  if (!isPlainObject(details)) return fieldErrors;

  assign(readDetailField(details), {
    code: details.code ?? details.reason,
    type: details.type,
  });

  for (const [key, value] of Object.entries(details)) {
    if (!isPlainObject(value)) continue;
    if (!hasOwn(value, "type") && !hasOwn(value, "code") && !hasOwn(value, "reason")) {
      continue;
    }
    assign(key, {
      code: value.code ?? value.reason,
      type: value.type,
    });
  }

  return fieldErrors;
};

export const presentErrorDetails = (error, context = null) => {
  const code = normalizeCode(error?.code);
  const contextDetails =
    typeof context === "string" && hasOwn(CONTEXT_DETAIL_MESSAGES, context)
      ? CONTEXT_DETAIL_MESSAGES[context]
      : null;
  if (contextDetails && code && hasOwn(contextDetails, code)) {
    return [...contextDetails[code]];
  }
  return [];
};

export { DEFAULT_ERROR_MESSAGE };
