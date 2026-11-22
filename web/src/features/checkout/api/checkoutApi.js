import { apiRequest } from "../../../shared/api/apiClient.js";
import { AppError } from "../../../shared/errors/AppError.js";
import { listAllAddresses } from "../../addresses/api/addressApi.js";
import { mapOrder } from "../../orders/model/orderMappers.js";

const IDEMPOTENCY_KEY_PATTERN = /^[A-Za-z0-9._:-]{16,128}$/u;

const mapOrderResponse = (payload, status) => {
  try {
    return mapOrder(payload);
  } catch (error) {
    if (error?.code !== "invalid_response") throw error;
    throw new AppError({
      code: "invalid_response",
      message: error.message,
      status,
      details: error.details,
      requestId: error.requestId,
      cause: error,
    });
  }
};
export const createIdempotencyKey = () => {
  if (typeof crypto !== "undefined" && typeof crypto.randomUUID === "function") {
    return crypto.randomUUID();
  }

  if (typeof crypto !== "undefined" && typeof crypto.getRandomValues === "function") {
    const bytes = new Uint8Array(16);
    crypto.getRandomValues(bytes);
    return `web-${Array.from(bytes, (byte) => byte.toString(16).padStart(2, "0")).join("")}`;
  }

  throw new Error("A cryptographic random source is required for checkout.");
};

export const placeOrder = async (payload, idempotencyKey, signal) => {
  if (
    typeof idempotencyKey !== "string" ||
    !IDEMPOTENCY_KEY_PATTERN.test(idempotencyKey)
  ) {
    throw new TypeError("Checkout requires a valid Idempotency-Key header.");
  }

  return mapOrderResponse(
    await apiRequest("/api/v1/orders", {
      method: "POST",
      body: payload,
      headers: { "Idempotency-Key": idempotencyKey },
      signal,
    }),
    201
  );
};

export const listCheckoutAddresses = (signal) => listAllAddresses(signal);
