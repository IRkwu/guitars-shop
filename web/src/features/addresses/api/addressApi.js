import { apiRequest } from "../../../shared/api/apiClient.js";
import {
  invalidResponse,
  MAX_PAGE_COUNT,
  MAX_PAGE_SIZE,
} from "../../../shared/api/responseValidation.js";
import {
  mapAddress,
  mapAddressPage,
  toAddressCreatePayload,
  toAddressPatchPayload,
} from "../model/addressMappers.js";

const ADDRESSES_PATH = "/api/v1/addresses";
const DEFAULT_PAGE_SIZE = MAX_PAGE_SIZE;

const boundedPage = (value) => {
  const page = Number(value);
  return Number.isSafeInteger(page) && page > 0 ? page : 1;
};

const boundedPageSize = (value) => {
  const pageSize = Number(value);
  if (!Number.isSafeInteger(pageSize) || pageSize < 1) return DEFAULT_PAGE_SIZE;
  return Math.min(pageSize, DEFAULT_PAGE_SIZE);
};

const requireAddressId = (value) => {
  const addressId = Number(value);
  if (!Number.isSafeInteger(addressId) || addressId < 1) {
    throw new TypeError("Address ID must be a positive integer.");
  }
  return addressId;
};

const listPath = (page = 1, pageSize = MAX_PAGE_SIZE) =>
  ADDRESSES_PATH +
  "?page=" +
  boundedPage(page) +
  "&page_size=" +
  boundedPageSize(pageSize);

export const listAddresses = async (signal, page = 1, pageSize = MAX_PAGE_SIZE) => {
  const requestedPage = boundedPage(page);
  return mapAddressPage(
    await apiRequest(listPath(requestedPage, pageSize), { signal }),
    requestedPage
  );
};

export const listAllAddresses = async (signal, pageSize = MAX_PAGE_SIZE) => {
  const firstPage = await listAddresses(signal, 1, pageSize);
  const items = [...firstPage.items];
  const totalPages =
    firstPage.total === 0 ? 0 : Math.ceil(firstPage.total / firstPage.pageSize);

  if (totalPages > MAX_PAGE_COUNT) {
    throw invalidResponse("Pagination metadata exceeded the safe page bound.");
  }

  for (let page = 2; page <= totalPages; page += 1) {
    const nextPage = await listAddresses(signal, page, firstPage.pageSize);
    if (
      nextPage.pageSize !== firstPage.pageSize ||
      nextPage.total !== firstPage.total
    ) {
      throw invalidResponse("Address pagination metadata changed unexpectedly.");
    }
    items.push(...nextPage.items);
  }

  if (items.length !== firstPage.total) {
    throw invalidResponse("Address pagination metadata omitted records.");
  }

  return Object.freeze({ items: Object.freeze(items), total: firstPage.total });
};

export const createAddress = async (address, signal) =>
  mapAddress(
    await apiRequest(ADDRESSES_PATH, {
      method: "POST",
      body: toAddressCreatePayload(address),
      signal,
    })
  );

export const updateAddress = async (addressId, addressPatch, signal) =>
  mapAddress(
    await apiRequest(
      ADDRESSES_PATH + "/" + requireAddressId(addressId),
      {
        method: "PATCH",
        body: toAddressPatchPayload(addressPatch),
        signal,
      }
    )
  );

export const setDefaultAddress = async (addressId, signal) =>
  mapAddress(
    await apiRequest(
      ADDRESSES_PATH + "/" + requireAddressId(addressId) + "/default",
      { method: "PATCH", signal }
    )
  );

export const archiveAddress = (addressId, signal) =>
  apiRequest(ADDRESSES_PATH + "/" + requireAddressId(addressId), {
    method: "DELETE",
    signal,
  });
