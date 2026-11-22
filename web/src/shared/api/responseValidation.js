import { AppError } from "../errors/AppError.js";

export const invalidResponse = (message, cause = null) =>
  new AppError({
    code: "invalid_response",
    message,
    cause,
  });

export const CURRENCY_CODE = "CLP";
export const MAX_CLP = 999_999_999_999;
export const MAX_PAGE_COUNT = 1000;
export const MAX_PAGE_SIZE = 100;
export const MAX_QUANTITY = 99;
export const MAX_STABLE_CODE_LENGTH = 100;
export const STABLE_CODE_PATTERN = /^[a-z0-9]+(?:-[a-z0-9]+)*$/u;

export const isStableCode = (value) =>
  typeof value === "string" &&
  value.length > 0 &&
  value.length <= MAX_STABLE_CODE_LENGTH &&
  STABLE_CODE_PATTERN.test(value);

export const assertRecord = (value, label) => {
  if (value === null || typeof value !== "object" || Array.isArray(value)) {
    throw invalidResponse(`${label} response was invalid.`);
  }
  return value;
};

export const requiredString = (
  value,
  field,
  { allowEmpty = false, minLength = 0, maxLength = Number.MAX_SAFE_INTEGER } = {}
) => {
  if (
    typeof value !== "string" ||
    (!allowEmpty && !value.trim()) ||
    value.length < minLength ||
    value.length > maxLength
  ) {
    throw invalidResponse(`The ${field} response field was invalid.`);
  }
  return value;
};

export const positiveInteger = (
  value,
  field,
  maximum = Number.MAX_SAFE_INTEGER
) => {
  if (!Number.isSafeInteger(value) || value < 1 || value > maximum) {
    throw invalidResponse(`The ${field} response field was invalid.`);
  }
  return value;
};

export const nonNegativeInteger = (
  value,
  field,
  maximum = Number.MAX_SAFE_INTEGER
) => {
  if (!Number.isSafeInteger(value) || value < 0 || value > maximum) {
    throw invalidResponse(`The ${field} response field was invalid.`);
  }
  return value;
};

export const optionalString = (
  value,
  field,
  { maxLength = Number.MAX_SAFE_INTEGER } = {}
) => {
  if (
    value !== null &&
    value !== undefined &&
    (typeof value !== "string" || value.length > maxLength)
  ) {
    throw invalidResponse(`The ${field} response field was invalid.`);
  }
  return value ?? null;
};

const isLeapYear = (year) =>
  year % 4 === 0 && (year % 100 !== 0 || year % 400 === 0);

const isIsoDate = (value) => {
  if (!/^\d{4}-\d{2}-\d{2}$/u.test(value)) return false;
  const [year, month, day] = value.split("-").map(Number);
  const daysInMonth = [31, isLeapYear(year) ? 29 : 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31];
  return month >= 1 && month <= 12 && day >= 1 && day <= daysInMonth[month - 1];
};

export const optionalDate = (value, field) => {
  const date = optionalString(value, field);
  if (date !== null && !isIsoDate(date)) {
    throw invalidResponse(`The ${field} response field was invalid.`);
  }
  return date;
};

export const requiredDate = (value, field) => {
  const date = optionalDate(value, field);
  if (date === null) {
    throw invalidResponse(`The ${field} response field was invalid.`);
  }
  return date;
};

const RFC3339_DATE_TIME_PATTERN =
  /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2}):(\d{2})(\.\d+)?(Z|[+-]\d{2}:\d{2})$/u;

export const optionalDateTime = (value, field) => {
  const timestamp = optionalString(value, field);
  if (timestamp === null) return null;

  const match = RFC3339_DATE_TIME_PATTERN.exec(timestamp);
  if (!match) {
    throw invalidResponse(`The ${field} response field was invalid.`);
  }

  const [, yearText, monthText, dayText, hourText, minuteText, secondText] = match;
  const hour = Number(hourText);
  const minute = Number(minuteText);
  const second = Number(secondText);
  if (
    !isIsoDate(`${yearText}-${monthText}-${dayText}`) ||
    hour > 23 ||
    minute > 59 ||
    second > 59 ||
    Number.isNaN(Date.parse(timestamp))
  ) {
    throw invalidResponse(`The ${field} response field was invalid.`);
  }

  const offset = match[8];
  if (offset !== "Z") {
    const offsetHour = Number(offset.slice(1, 3));
    const offsetMinute = Number(offset.slice(4, 6));
    if (offsetHour > 23 || offsetMinute > 59) {
      throw invalidResponse(`The ${field} response field was invalid.`);
    }
  }

  return timestamp;
};

export const optionalBoolean = (value, field) => {
  if (value !== null && value !== undefined && typeof value !== "boolean") {
    throw invalidResponse(`The ${field} response field was invalid.`);
  }
  return value ?? null;
};

export const requiredBoolean = (value, field) => {
  if (typeof value !== "boolean") {
    throw invalidResponse("The " + field + " response field was invalid.");
  }
  return value;
};
export const mapPageMetadata = (
  payload,
  { pageField = "page", sizeField = "page_size", expectedPage = null } = {}
) => {
  const page = positiveInteger(payload[pageField], pageField);
  const pageSize = positiveInteger(payload[sizeField], sizeField);
  const total = nonNegativeInteger(payload.total, "total");
  if (pageSize > MAX_PAGE_SIZE || (expectedPage !== null && page !== expectedPage)) {
    throw invalidResponse("The pagination metadata was invalid.");
  }
  return { page, pageSize, total };
};

export const validatePageItems = (payload, label) => {
  if (!Array.isArray(payload.items)) {
    throw invalidResponse(`${label} items response was invalid.`);
  }
  return payload.items;
};
