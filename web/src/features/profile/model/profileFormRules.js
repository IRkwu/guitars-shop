import { validateEmail, validatePersonName, validatePhone } from "../../../shared/validation/userFieldRules.js";

export const PROFILE_FIELDS = ["firstName", "lastName", "email", "phone"];
const REQUIRED_ERROR = "Este campo es obligatorio.";
const CURRENT_PASSWORD_ERROR = "Ingresa tu contraseña actual para guardar los cambios.";

const FIELD_VALIDATORS = {
  firstName: validatePersonName,
  lastName: validatePersonName,
  email: validateEmail,
  phone: validatePhone,
};

export const readProfileChanges = (form, profile) => {
  const changed = {};
  for (const field of PROFILE_FIELDS) {
    if (form[field] !== (profile?.[field] ?? "")) changed[field] = form[field];
  }
  if (Object.keys(changed).length > 0) changed.currentPassword = form.currentPassword;
  return changed;
};

export const readProfileErrors = (form, profile) => {
  const errors = {};
  for (const field of PROFILE_FIELDS) {
    const value = String(form[field] ?? "");
    if (!value.trim()) {
      errors[field] = REQUIRED_ERROR;
    } else if (value !== (profile?.[field] ?? "")) {
      const message = FIELD_VALIDATORS[field](value);
      if (message) errors[field] = message;
    }
  }
  const hasChanges = PROFILE_FIELDS.some((field) => form[field] !== (profile?.[field] ?? ""));
  if (hasChanges && !form.currentPassword) errors.currentPassword = CURRENT_PASSWORD_ERROR;
  return errors;
};

export const readPasswordErrors = ({ currentPassword, password, passwordConfirmation }) => {
  const errors = {};
  if (!currentPassword) errors.currentPassword = "Ingresa tu contraseña actual.";
  if (!password) {
    errors.password = "Ingresa la nueva contraseña.";
  } else if (password.length < 8) {
    errors.password = "Usa al menos 8 caracteres.";
  } else if (password !== passwordConfirmation) {
    errors.passwordConfirmation = "Las contraseñas no coinciden.";
  }
  return errors;
};
