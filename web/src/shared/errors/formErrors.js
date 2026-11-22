import {
  getFieldErrors as presentFieldErrors,
  isSafeFieldKey,
  presentError,
} from "./errorPresentation.js";

export const getFieldErrors = (error, options) =>
  presentFieldErrors(error, options);

export const getFormErrorMessage = (error, fallback, context = null) =>
  presentError(error, fallback, context);

export const toCamelFieldErrors = (fieldErrors) => {
  const nextFieldErrors = Object.create(null);

  for (const [field, message] of Object.entries(fieldErrors ?? {})) {
    if (!isSafeFieldKey(field)) continue;
    const camelField = field.replace(/_([a-z])/gu, (_, letter) => letter.toUpperCase());
    if (!isSafeFieldKey(camelField)) continue;
    if (typeof message !== "string" || !message.trim()) continue;
    nextFieldErrors[camelField] = message;
  }

  return nextFieldErrors;
};

export const focusFirstInvalidField = (fieldErrors, fieldRefs) => {
  const field = Object.keys(fieldErrors ?? {}).find((key) => {
    if (!isSafeFieldKey(key)) return false;
    if (
      !fieldRefs ||
      !Object.prototype.hasOwnProperty.call(fieldRefs, key)
    ) {
      return false;
    }
    const ref = fieldRefs[key];
    return ref?.current || ref;
  });
  if (!field) return;
  const ref = Object.prototype.hasOwnProperty.call(fieldRefs, field)
    ? fieldRefs[field]
    : null;
  const element = ref?.current ?? ref;
  element?.focus?.();
};
