import { apiPost } from "../../../shared/api/apiClient.js";
import { AppError } from "../../../shared/errors/AppError.js";
import { mapUserRead } from "../model/userMappers.js";

const REGISTRATION_PATH = "/api/v1/users";
const REQUIRED_FIELDS = Object.freeze([
  "first_name",
  "last_name",
  "email",
  "phone",
  "birth_date",
  "rut",
  "password",
]);

const normalizeText = (value) =>
  typeof value === "string" && value.trim() ? value.trim() : null;

const createValidationError = () =>
  new AppError({
    code: "validation_error",
    message: "Complete all required registration fields.",
    status: 422,
  });

const toRegistrationPayload = (formData) => {
  if (formData === null || typeof formData !== "object" || Array.isArray(formData)) {
    throw createValidationError();
  }

  const payload = {
    first_name: normalizeText(formData.first_name),
    last_name: normalizeText(formData.last_name),
    email: normalizeText(formData.email),
    phone: normalizeText(formData.phone),
    birth_date: normalizeText(formData.birth_date),
    rut: normalizeText(formData.rut)?.toUpperCase() ?? null,
    password: formData.password,
  };

  const hasMissingField = REQUIRED_FIELDS.some((field) => {
    const value = payload[field];
    return typeof value !== "string" || value.trim() === "";
  });

  if (hasMissingField) throw createValidationError();
  return payload;
};

export const registerUser = async (formData, signal) => {
  const payload = toRegistrationPayload(formData);
  const response = await apiPost(REGISTRATION_PATH, payload, {
    signal,
    skipUnauthorized: true,
  });
  return mapUserRead(response);
};
