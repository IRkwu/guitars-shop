
const trimValue = (value) => (typeof value === "string" ? value.trim() : "");

const normalizeApiBaseUrl = (value) => {
  const trimmedValue = trimValue(value);

  if (!trimmedValue) {
    throw new Error("VITE_API_BASE_URL is required");
  }

  if (!/^https?:\/\//i.test(trimmedValue)) {
    throw new Error("VITE_API_BASE_URL must be an absolute HTTP(S) URL");
  }

  let parsedUrl;
  try {
    parsedUrl = new URL(trimmedValue);
  } catch {
    throw new Error("VITE_API_BASE_URL must be a valid absolute URL");
  }

  if (parsedUrl.protocol !== "http:" && parsedUrl.protocol !== "https:") {
    throw new Error("VITE_API_BASE_URL must use HTTP or HTTPS");
  }

  const authority = trimmedValue.slice(trimmedValue.indexOf("://") + 3).split(/[/?#]/)[0];
  if (parsedUrl.username || parsedUrl.password || authority.includes("@")) {
    throw new Error("VITE_API_BASE_URL must not contain credentials");
  }

  if (parsedUrl.search || parsedUrl.hash || /[?#]/.test(trimmedValue)) {
    throw new Error("VITE_API_BASE_URL must not contain a query or fragment");
  }

  return parsedUrl.toString().replace(/\/+$/, "");
};

export const env = Object.freeze({
  apiBaseUrl: normalizeApiBaseUrl(import.meta.env.VITE_API_BASE_URL),
  isDevelopment: import.meta.env.DEV,
});
