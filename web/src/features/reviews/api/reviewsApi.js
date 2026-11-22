import { apiRequest } from "../../../shared/api/apiClient.js";
import {
  invalidResponse,
  isStableCode,
  MAX_PAGE_COUNT,
  MAX_PAGE_SIZE,
} from "../../../shared/api/responseValidation.js";
import {
  mapOwnerReviewPage,
  mapReview,
  mapReviewEligibility,
  mapPublicReviewPage,
  toReviewCreatePayload,
  toReviewPatchPayload,
} from "../model/reviewMappers.js";

const REVIEWS_PATH = "/api/v1/reviews";
const DEFAULT_OWNER_PAGE_SIZE = 24;
const DEFAULT_PUBLIC_PAGE_SIZE = 6;

const boundedPage = (value) => {
  const page = Number(value);
  return Number.isSafeInteger(page) && page > 0 ? page : 1;
};

const boundedPageSize = (value, fallback) => {
  const pageSize = Number(value);
  if (!Number.isSafeInteger(pageSize) || pageSize < 1) return fallback;
  return Math.min(pageSize, MAX_PAGE_SIZE);
};

const requireReviewId = (value) => {
  const reviewId = Number(value);
  if (!Number.isSafeInteger(reviewId) || reviewId < 1) {
    throw new TypeError("Review ID must be a positive integer.");
  }
  return reviewId;
};

export const listReviews = async (
  signal,
  page = 1,
  pageSize = DEFAULT_OWNER_PAGE_SIZE
) =>
  mapOwnerReviewPage(
    await apiRequest(
      REVIEWS_PATH +
        "?page=" +
        boundedPage(page) +
        "&page_size=" +
        boundedPageSize(pageSize, DEFAULT_OWNER_PAGE_SIZE),
      { signal }
    ),
    boundedPage(page)
  );

export const listAllOwnerReviews = async (signal, pageSize = MAX_PAGE_SIZE) => {
  const firstPage = await listReviews(signal, 1, pageSize);
  const items = [...firstPage.items];
  const totalPages =
    firstPage.total === 0 ? 0 : Math.ceil(firstPage.total / firstPage.pageSize);

  if (totalPages > MAX_PAGE_COUNT) {
    throw invalidResponse("Pagination metadata exceeded the safe page bound.");
  }

  for (let page = 2; page <= totalPages; page += 1) {
    const nextPage = await listReviews(signal, page, firstPage.pageSize);
    if (nextPage.pageSize !== firstPage.pageSize) {
      throw invalidResponse("Review pagination metadata changed unexpectedly.");
    }
    items.push(...nextPage.items);
  }

  if (items.length !== firstPage.total) {
    throw invalidResponse("Review pagination metadata omitted records.");
  }

  return Object.freeze({ items: Object.freeze(items), total: firstPage.total });
};

export const getPublicReviews = async (
  code,
  signal,
  page = 1,
  pageSize = DEFAULT_PUBLIC_PAGE_SIZE
) => {
  const stableCode = code;
  if (
    !isStableCode(stableCode)
  ) {
    throw new TypeError("Guitar code must be lowercase kebab-case.");
  }

  const requestedPage = boundedPage(page);

  return mapPublicReviewPage(
    await apiRequest(
      "/api/v1/catalog/guitars/" +
        encodeURIComponent(stableCode) +
        "/reviews?page=" +
        requestedPage +
        "&page_size=" +
        boundedPageSize(pageSize, DEFAULT_PUBLIC_PAGE_SIZE),
      { signal }
    ),
    requestedPage
  );
};

export const getReviewEligibility = async (code, signal) => {
  if (!isStableCode(code)) {
    throw new TypeError("Guitar code must be lowercase kebab-case.");
  }

  return mapReviewEligibility(
    await apiRequest(
      REVIEWS_PATH + "/eligibility/" + encodeURIComponent(code),
      { signal }
    )
  );
};

export const createReview = async (review, signal) =>
  mapReview(
    await apiRequest(REVIEWS_PATH, {
      method: "POST",
      body: toReviewCreatePayload(review),
      signal,
    })
  );

export const updateReview = async (reviewId, patch, signal) =>
  mapReview(
    await apiRequest(REVIEWS_PATH + "/" + requireReviewId(reviewId), {
      method: "PATCH",
      body: toReviewPatchPayload(patch),
      signal,
    })
  );

export const deleteReview = (reviewId, signal) =>
  apiRequest(REVIEWS_PATH + "/" + requireReviewId(reviewId), {
    method: "DELETE",
    signal,
  });
