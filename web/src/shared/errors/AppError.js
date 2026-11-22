const REQUEST_ID_PATTERN = /^[A-Za-z0-9._:-]{1,128}$/;

export const isValidRequestId = (value) =>
  typeof value === "string" && REQUEST_ID_PATTERN.test(value);

export const normalizeRequestId = (value) =>
  isValidRequestId(value) ? value : null;

export class AppError extends Error {
  constructor({
    code = "application_error",
    message = "An application error occurred.",
    status = 0,
    details = null,
    requestId = null,
    cause = null,
  } = {}) {
    super(message, cause ? { cause } : undefined);
    this.name = "AppError";
    this.code = code;
    this.status = status;
    this.details = details;
    this.requestId = normalizeRequestId(requestId);
    this.cause = cause;
  }
}
