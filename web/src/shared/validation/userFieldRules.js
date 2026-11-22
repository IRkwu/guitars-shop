export const PERSON_NAME_MAX_LENGTH = 50;
export const EMAIL_MAX_LENGTH = 254;
export const MOBILE_DIGITS_LENGTH = 8;
export const PASSWORD_MAX_LENGTH = 72;

export const PERSON_NAME_ERROR = "Usa solo letras, espacios, apóstrofo o guion (2 a 50 caracteres).";
export const EMAIL_ERROR = "Ingresa un correo válido, por ejemplo nombre@dominio.cl.";
export const EMAIL_LENGTH_ERROR = "El correo no puede superar 254 caracteres.";
export const PHONE_ERROR = "Ingresa un celular chileno: +56 9 y 8 dígitos.";

const PERSON_NAME_PATTERN = /^\p{L}+(?:[ '-]\p{L}+)*$/u;
const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/u;
const CHILEAN_MOBILE_PATTERN = /^(?:\+?56)?(9\d{8})$/u;

export const validatePersonName = (value) => {
  const name = String(value ?? "").trim();
  return name.length >= 2 && name.length <= PERSON_NAME_MAX_LENGTH && PERSON_NAME_PATTERN.test(name)
    ? null
    : PERSON_NAME_ERROR;
};

export const validateEmail = (value) => {
  const email = String(value ?? "").trim();
  if (email.length > EMAIL_MAX_LENGTH) return EMAIL_LENGTH_ERROR;
  return EMAIL_PATTERN.test(email) ? null : EMAIL_ERROR;
};

export const normalizeChileanMobile = (value) => {
  const match = CHILEAN_MOBILE_PATTERN.exec(String(value ?? "").replace(/ /gu, ""));
  return match ? match[1] : null;
};

export const validatePhone = (value) => (normalizeChileanMobile(value) ? null : PHONE_ERROR);

export const formatChileanMobile = (value) => {
  const digits = String(value ?? "");
  return /^9\d{8}$/u.test(digits)
    ? `+56 9 ${digits.slice(1, 5)} ${digits.slice(5)}`
    : digits;
};

export const toMobileDigits = (phone) => {
  const value = String(phone ?? "");
  return /^9\d{8}$/u.test(value) ? value.slice(1) : "";
};

const stripMobilePrefix = (digits) => {
  if (digits.length > MOBILE_DIGITS_LENGTH && digits.startsWith("569")) return digits.slice(3);
  if (digits.length === MOBILE_DIGITS_LENGTH + 1 && digits.startsWith("9")) return digits.slice(1);
  return digits;
};

export const fromMobileDigits = (digits, previousDigits = "") => {
  const raw = String(digits ?? "").replace(/\D/gu, "");
  const previous = String(previousDigits ?? "");
  if (raw.length > MOBILE_DIGITS_LENGTH && previous.length === MOBILE_DIGITS_LENGTH && raw.startsWith(previous)) {
    return `9${previous}`;
  }
  const value = stripMobilePrefix(raw).slice(0, MOBILE_DIGITS_LENGTH);
  return value ? `9${value}` : "";
};
