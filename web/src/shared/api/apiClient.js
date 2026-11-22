import { env } from "../config/env.js";
import {
  AppError,
  isValidRequestId,
  normalizeRequestId,
} from "../errors/AppError.js";
import { readCsrfToken } from "./csrf.js";
import { notifyAuthorizationDenied } from "./authorization.js";
import {
  getAuthEpoch,
  isCurrentAuthEpoch,
  notifyUnauthorized,
} from "./unauthorized.js";

const SAFE_METHODS = new Set(["GET", "HEAD", "OPTIONS"]);
const JSON_MEDIA_TYPES = new Set(["application/json"]);
const ADMIN_API_PATH_PREFIX = "/api/v1/admin/";

const hasBody = (body) => body !== undefined;

const isBodyInit = (value) => {
  if (typeof value === "string") return true;
  if (typeof FormData !== "undefined" && value instanceof FormData) return true;
  if (typeof URLSearchParams !== "undefined" && value instanceof URLSearchParams) {
    return true;
  }
  if (typeof Blob !== "undefined" && value instanceof Blob) return true;
  if (typeof ArrayBuffer !== "undefined") {
    if (value instanceof ArrayBuffer || ArrayBuffer.isView(value)) return true;
  }
  if (typeof ReadableStream !== "undefined" && value instanceof ReadableStream) {
    return true;
  }
  return false;
};

const serializeBody = (body) => {
  if (!hasBody(body) || isBodyInit(body)) return body;

  const serializedBody = JSON.stringify(body);
  if (serializedBody === undefined) {
    throw new TypeError("Request body is not JSON serializable.");
  }
  return serializedBody;
};

const isRootRelativePath = (path) =>
  typeof path === "string" &&
  path.startsWith("/") &&
  !path.startsWith("//") &&
  !path.startsWith("/\\") &&
  !/^[a-z][a-z\d+.-]*:/iu.test(path);

const createRequestId = () => {
  const generatedRequestId =
    typeof crypto !== "undefined" && typeof crypto.randomUUID === "function"
      ? crypto.randomUUID()
      : `web-${Date.now().toString(36)}-${Math.random().toString(36).slice(2)}`;

  return normalizeRequestId(generatedRequestId) ?? "web-request";
};

const getHeader = (headers, name) =>
  headers && typeof headers.get === "function" ? headers.get(name) : null;

const isJsonContentType = (contentType) => {
  const mediaType = contentType.split(";", 1)[0].trim().toLowerCase();
  return JSON_MEDIA_TYPES.has(mediaType) || mediaType.endsWith("+json");
};

const getPayloadRequestId = (payload) => {
  const candidates = [payload?.error?.request_id, payload?.request_id];

  for (const candidate of candidates) {
    const requestId = normalizeRequestId(candidate);
    if (requestId) return requestId;
  }

  return null;
};

const getDetailMessage = (detail) => {
  if (typeof detail === "string" && detail.trim()) return detail;

  if (Array.isArray(detail)) {
    const messages = detail
      .map((item) => {
        if (typeof item === "string") return item;
        return typeof item?.msg === "string" ? item.msg : null;
      })
      .filter(Boolean);

    if (messages.length > 0) return messages.join(", ");
  }

  return null;
};

const getFallbackErrorMessage = (payload, status) =>
  getDetailMessage(payload?.detail) ??
  (typeof payload?.message === "string" && payload.message.trim()
    ? payload.message
    : `Request failed with status ${status}.`);

const readResponsePayload = async (response, method) => {
  if (method === "HEAD" || response.status === 204) {
    return { payload: null, invalid: false, empty: true, cause: null };
  }

  try {
    const text = await response.text();
    const trimmedText = text.trim();
    if (!trimmedText) {
      return { payload: null, invalid: false, empty: true, cause: null };
    }

    const contentType = getHeader(response.headers, "Content-Type") ?? "";
    if (!isJsonContentType(contentType)) {
      return { payload: null, invalid: true, empty: false, cause: null };
    }

    try {
      return { payload: JSON.parse(trimmedText), invalid: false, empty: false, cause: null };
    } catch (cause) {
      return { payload: null, invalid: true, empty: false, cause };
    }
  } catch (cause) {
    return { payload: null, invalid: true, empty: false, cause };
  }
};

const invalidResponseError = ({ status, requestId, cause = null }) =>
  new AppError({
    code: "invalid_response",
    message: "The API returned an invalid response.",
    status,
    requestId,
    cause,
  });

const createPathError = () =>
  new AppError({
    code: "invalid_path",
    message: "API paths must be root-relative.",
  });

const createBodyMethodError = (method) =>
  new AppError({
    code: "invalid_request",
    message: `${method} requests cannot include a body.`,
  });

const createInvalidRequestError = (cause) =>
  new AppError({
    code: "invalid_request",
    message: "The API request could not be prepared.",
    cause,
  });

const createInvalidRequestIdError = () =>
  new AppError({
    code: "invalid_request",
    message: "The X-Request-ID header is invalid.",
  });

export async function apiRequest(path, options = {}) {
  const authEpochAtStart = getAuthEpoch();

  if (!isRootRelativePath(path)) {
    throw createPathError();
  }

  const { skipUnauthorized = false, ...transportOptions } = options ?? {};
  let requestOptions;
  let method;
  let requestId;
  let requestUrl;
  let requestInit;
  try {
    requestOptions = transportOptions;
    method = (requestOptions.method ?? "GET").toString().toUpperCase();
    const requestBody = requestOptions.body;

    if ((method === "GET" || method === "HEAD") && hasBody(requestBody)) {
      throw createBodyMethodError(method);
    }

    const headers = new Headers(requestOptions.headers);
    const hasCallerRequestId = headers.has("X-Request-ID");
    if (
      hasCallerRequestId &&
      !isValidRequestId(getHeader(headers, "X-Request-ID"))
    ) {
      throw createInvalidRequestIdError();
    }

    headers.set("Accept", "application/json");

    const body = serializeBody(requestBody);
    if (hasBody(requestBody) && !isBodyInit(requestBody) && !headers.has("Content-Type")) {
      headers.set("Content-Type", "application/json");
    }

    if (!SAFE_METHODS.has(method) && !headers.has("X-CSRF-Token")) {
      const csrfToken = readCsrfToken();
      if (csrfToken) headers.set("X-CSRF-Token", csrfToken);
    }

    if (!hasCallerRequestId) {
      headers.set("X-Request-ID", createRequestId());
    }

    requestId = normalizeRequestId(getHeader(headers, "X-Request-ID"));
    requestUrl = `${env.apiBaseUrl}${path}`;
    requestInit = {
      ...requestOptions,
      method,
      headers,
      credentials: "include",
      body,
    };
  } catch (cause) {
    if (cause instanceof AppError) throw cause;
    throw createInvalidRequestError(cause);
  }

  let fetchPromise;
  try {
    fetchPromise = fetch(requestUrl, requestInit);
  } catch (cause) {
    throw createInvalidRequestError(cause);
  }

  let response;
  try {
    response = await fetchPromise;
  } catch (cause) {
    const isAbort = cause?.name === "AbortError";
    throw new AppError({
      code: isAbort ? "abort_error" : "network_error",
      message: isAbort ? "The request was aborted." : "The API is unavailable.",
      requestId,
      cause,
    });
  }

  const responseRequestId = normalizeRequestId(
    getHeader(response.headers, "X-Request-ID")
  );
  const responsePayload = await readResponsePayload(response, method);
  const resolvedRequestId = responseRequestId || getPayloadRequestId(responsePayload.payload) || requestId;

  if (responsePayload.cause?.name === "AbortError") {
    throw new AppError({
      code: "abort_error",
      message: "The request was aborted.",
      status: response.status,
      requestId: resolvedRequestId,
      cause: responsePayload.cause,
    });
  }

  if (response.ok) {
    if (responsePayload.invalid) {
      throw invalidResponseError({
        status: response.status,
        requestId: resolvedRequestId,
        cause: responsePayload.cause,
      });
    }

    return responsePayload.payload;
  }

  const envelope = responsePayload.payload?.error;
  let httpError;
  if (envelope && typeof envelope === "object" && !Array.isArray(envelope)) {
    httpError = new AppError({
      code:
        typeof envelope.code === "string" && envelope.code.trim()
          ? envelope.code
          : "http_error",
      message:
        typeof envelope.message === "string" && envelope.message.trim()
          ? envelope.message
          : getFallbackErrorMessage(responsePayload.payload, response.status),
      status: response.status,
      details: envelope.details ?? null,
      requestId: resolvedRequestId,
    });
  } else {
    httpError = new AppError({
      code: "http_error",
      message: getFallbackErrorMessage(responsePayload.payload, response.status),
      status: response.status,
      details: responsePayload.payload?.detail ?? null,
      requestId: resolvedRequestId,
    });
  }

  if (
    !skipUnauthorized &&
    response.status === 401 &&
    httpError instanceof AppError &&
    httpError.status === 401 &&
    httpError.code !== "abort_error" &&
    !transportOptions.signal?.aborted &&
    isCurrentAuthEpoch(authEpochAtStart)
  ) {
    notifyUnauthorized(authEpochAtStart);
  }

  if (
    !skipUnauthorized &&
    response.status === 403 &&
    path.startsWith(ADMIN_API_PATH_PREFIX) &&
    httpError instanceof AppError &&
    httpError.status === 403 &&
    !transportOptions.signal?.aborted &&
    isCurrentAuthEpoch(authEpochAtStart)
  ) {
    notifyAuthorizationDenied(authEpochAtStart);
  }

  throw httpError;
}

export const createClientValidationTuple = (message, code = "invalid_request") => {
  const appError = new AppError({ code, message });
  return [null, message, appError];
};

export const apiGet = (path, options = {}) =>
  apiRequest(path, { ...options, method: "GET" });

export const apiPost = (path, body, options = {}) =>
  apiRequest(path, {
    ...options,
    method: "POST",
    ...(body === undefined ? {} : { body }),
  });

export const apiPatch = (path, body, options = {}) =>
  apiRequest(path, {
    ...options,
    method: "PATCH",
    ...(body === undefined ? {} : { body }),
  });

export const apiDelete = (path, options = {}) =>
  apiRequest(path, { ...options, method: "DELETE" });
