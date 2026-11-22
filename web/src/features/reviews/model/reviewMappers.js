import {
  assertRecord,
  isStableCode,
  MAX_CLP,
  invalidResponse,
  mapPageMetadata,
  nonNegativeInteger,
  optionalDateTime,
  optionalString,
  positiveInteger,
  requiredBoolean,
  requiredString,
  validatePageItems,
} from "../../../shared/api/responseValidation.js";

const stableCode = (value, field = "code") => {
  const code = requiredString(value, field);
  if (!isStableCode(code)) {
    throw invalidResponse(`The ${field} response field was invalid.`);
  }
  return code;
};

const rating = (value) => {
  if (!Number.isSafeInteger(value) || value < 1 || value > 5) {
    throw invalidResponse("The rating response field was invalid.");
  }
  return value;
};

const REVIEW_ELIGIBILITY_STATUSES = new Set([
  "eligible",
  "not_eligible",
  "already_reviewed",
  "review_deleted",
]);

export const mapReviewEligibility = (payload) => {
  const response = assertRecord(payload, "Review eligibility");
  const status = requiredString(response.status, "status");
  if (!REVIEW_ELIGIBILITY_STATUSES.has(status)) {
    throw invalidResponse("The review eligibility status was invalid.");
  }
  return Object.freeze({ status });
};

const mapGuitarSummary = (payload) => {
  const response = assertRecord(payload, "Review guitar");
  return Object.freeze({
    code: stableCode(response.code),
    displayName: requiredString(response.display_name, "display_name"),
    salePriceClp: nonNegativeInteger(response.sale_price, "sale_price", MAX_CLP),
    stock: nonNegativeInteger(response.stock, "stock", MAX_CLP),
    imageUrl: optionalString(response.image_link, "image_link"),
    available: requiredBoolean(response.available, "available"),
  });
};

export const mapReview = (payload) => {
  const response = assertRecord(payload, "Review");
  return Object.freeze({
    reviewId: positiveInteger(response.review_id, "review_id"),
    code: stableCode(response.code),
    rating: rating(response.rating),
    comment: optionalString(response.comment, "comment", { maxLength: 2000 }),
    createdAt: optionalDateTime(response.created_at, "created_at"),
    updatedAt: optionalDateTime(response.updated_at, "updated_at"),
  });
};
export const mapOwnerReview = (payload) => {
  const response = assertRecord(payload, "Owner review");
  return Object.freeze({
    reviewId: positiveInteger(response.review_id, "review_id"),
    guitar: mapGuitarSummary(response.guitar),
    rating: rating(response.rating),
    comment: optionalString(response.comment, "comment", { maxLength: 2000 }),
    createdAt: optionalDateTime(response.created_at, "created_at"),
    updatedAt: optionalDateTime(response.updated_at, "updated_at"),
  });
};

export const mapOwnerReviewPage = (payload, expectedPage = null) => {
  const response = assertRecord(payload, "Owner review page");
  const items = validatePageItems(response, "Owner review");
  const metadata = mapPageMetadata(response, { expectedPage });
  if (items.length > metadata.pageSize || items.length > metadata.total) {
    throw invalidResponse("Owner review page metadata is inconsistent with its items.");
  }
  return Object.freeze({
    ...metadata,
    items: Object.freeze(items.map(mapOwnerReview)),
  });
};

export const mapPublicReview = (payload) => {
  const response = assertRecord(payload, "Public review");
  return Object.freeze({
    reviewId: positiveInteger(response.review_id, "review_id"),
    code: stableCode(response.code),
    rating: rating(response.rating),
    comment: optionalString(response.comment, "comment", { maxLength: 2000 }),
    authorDisplayName: requiredString(response.author_display_name, "author_display_name"),
    createdAt: optionalDateTime(response.created_at, "created_at"),
    updatedAt: optionalDateTime(response.updated_at, "updated_at"),
  });
};

export const mapPublicReviewPage = (payload, expectedPage = null) => {
  const response = assertRecord(payload, "Public review page");
  const items = validatePageItems(response, "Public review");
  const metadata = mapPageMetadata(response, { expectedPage });
  if (
    typeof response.average_rating !== "number" ||
    !Number.isFinite(response.average_rating) ||
    response.average_rating < 0 ||
    response.average_rating > 5
  ) {
    throw invalidResponse("The average_rating response field was invalid.");
  }
  if (items.length > metadata.pageSize || items.length > metadata.total) {
    throw invalidResponse("Public review page metadata is inconsistent with its items.");
  }
  return Object.freeze({
    ...metadata,
    averageRating: response.average_rating,
    items: Object.freeze(items.map(mapPublicReview)),
  });
};

const toReviewPayload = (
  value,
  fields,
  label,
  { requiredFields = [], requireNonEmpty = false } = {}
) => {
  if (value === null || typeof value !== "object" || Array.isArray(value)) {
    throw new TypeError(`${label} payload must be an object.`);
  }
  const transport = {};
  for (const field of fields) {
    if (Object.prototype.hasOwnProperty.call(value, field) && value[field] !== undefined) {
      transport[field] = value[field];
    }
  }
  if (requiredFields.some((field) => !Object.prototype.hasOwnProperty.call(transport, field))) {
    throw new TypeError(`${label} payload is missing required fields.`);
  }
  if (requireNonEmpty && Object.keys(transport).length === 0) {
    throw new TypeError(`${label} payload is empty.`);
  }
  return transport;
};

export const toReviewCreatePayload = (review) =>
  toReviewPayload(review, ["code", "rating", "comment"], "Review", {
    requiredFields: ["code", "rating"],
  });

export const toReviewPatchPayload = (patch) =>
  toReviewPayload(patch, ["rating", "comment"], "Review patch", {
    requireNonEmpty: true,
  });
