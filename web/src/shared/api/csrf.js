export const CSRF_COOKIE_NAME = "guitars_shop_csrf";

const hasSafeCookieValue = (value) =>
  value.length > 0 &&
  [...value].every((character) => {
    const codePoint = character.codePointAt(0);
    return codePoint > 0x1f && codePoint !== 0x7f;
  });

const readCsrfCookie = () => {
  if (typeof document === "undefined" || typeof document.cookie !== "string") {
    return null;
  }

  for (const cookiePart of document.cookie.split(";")) {
    const separatorIndex = cookiePart.indexOf("=");
    if (separatorIndex === -1) continue;

    const name = cookiePart.slice(0, separatorIndex).trim();
    if (name !== CSRF_COOKIE_NAME) continue;

    const encodedValue = cookiePart.slice(separatorIndex + 1).trim();
    if (!encodedValue) return null;

    try {
      const decodedValue = decodeURIComponent(encodedValue);
      return hasSafeCookieValue(decodedValue) ? decodedValue : null;
    } catch {
      return null;
    }
  }

  return null;
};

let inMemoryCsrfToken = null;

export const setCsrfToken = (token) => {
  const value = typeof token === "string" ? token.trim() : "";
  inMemoryCsrfToken = value && hasSafeCookieValue(value) ? value : null;
};

export const clearCsrfToken = () => {
  inMemoryCsrfToken = null;
};

export const readCsrfToken = () => readCsrfCookie() ?? inMemoryCsrfToken;
