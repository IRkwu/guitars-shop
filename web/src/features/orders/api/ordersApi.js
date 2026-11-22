import { apiRequest } from "../../../shared/api/apiClient.js";
import {
  invalidResponse,
  MAX_PAGE_COUNT,
  MAX_PAGE_SIZE,
} from "../../../shared/api/responseValidation.js";
import { mapOrder, mapOrderPage, mapShipment } from "../model/orderMappers.js";

const ORDERS_PATH = "/api/v1/orders";
const DEFAULT_PAGE_SIZE = 24;

const normalizePositiveId = (value) => {
  const parsed = Number(value);
  return Number.isSafeInteger(parsed) && parsed > 0 ? parsed : null;
};

const requireOrderId = (value) => {
  const orderId = normalizePositiveId(value);
  if (orderId === null) throw new TypeError("Order ID must be a positive integer.");
  return orderId;
};

const boundedPage = (value) => {
  const page = Number(value);
  return Number.isSafeInteger(page) && page > 0 ? page : 1;
};

const boundedPageSize = (value, fallback = DEFAULT_PAGE_SIZE) => {
  const pageSize = Number(value);
  if (!Number.isSafeInteger(pageSize) || pageSize < 1) return fallback;
  return Math.min(pageSize, MAX_PAGE_SIZE);
};

export const listOrders = async (
  signal,
  page = 1,
  pageSize = DEFAULT_PAGE_SIZE
) => {
  const requestedPage = boundedPage(page);
  const requestedPageSize = boundedPageSize(pageSize);
  return mapOrderPage(
    await apiRequest(
      ORDERS_PATH +
        "?page=" +
        requestedPage +
        "&page_size=" +
        requestedPageSize,
      { signal }
    ),
    requestedPage
  );
};

export const listAllOwnerOrders = async (signal, pageSize = MAX_PAGE_SIZE) => {
  const firstPage = await listOrders(signal, 1, pageSize);
  const items = [...firstPage.items];
  const totalPages =
    firstPage.total === 0 ? 0 : Math.ceil(firstPage.total / firstPage.pageSize);

  if (totalPages > MAX_PAGE_COUNT) {
    throw invalidResponse("Pagination metadata exceeded the safe page bound.");
  }

  for (let page = 2; page <= totalPages; page += 1) {
    const nextPage = await listOrders(signal, page, firstPage.pageSize);
    if (nextPage.pageSize !== firstPage.pageSize) {
      throw invalidResponse("Order pagination metadata changed unexpectedly.");
    }
    items.push(...nextPage.items);
  }

  if (items.length !== firstPage.total) {
    throw invalidResponse("Order pagination metadata omitted records.");
  }

  return Object.freeze({ items: Object.freeze(items), total: firstPage.total });
};

export const getOrder = async (orderId, signal) =>
  mapOrder(await apiRequest(ORDERS_PATH + "/" + requireOrderId(orderId), { signal }));

export const getOrderShipment = async (orderId, signal) =>
  mapShipment(
    await apiRequest(
      ORDERS_PATH + "/" + requireOrderId(orderId) + "/shipment",
      { signal }
    )
  );
