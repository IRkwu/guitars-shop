import assert from "node:assert/strict";
import { afterEach, test } from "node:test";
import {
  clearCsrfToken,
  readCsrfToken,
  setCsrfToken,
} from "../src/shared/api/csrf.js";

const setCookie = (cookie) => {
  globalThis.document = { cookie };
};

afterEach(() => {
  clearCsrfToken();
  delete globalThis.document;
});

test("cookie wins over the memory token", () => {
  setCookie("guitars_shop_csrf=cookie-token");
  setCsrfToken("memory-token");
  assert.equal(readCsrfToken(), "cookie-token");
});

test("a cookie changed after setCsrfToken wins (another tab signed in)", () => {
  setCookie("");
  setCsrfToken("old");
  assert.equal(readCsrfToken(), "old");
  setCookie("guitars_shop_csrf=new");
  assert.equal(readCsrfToken(), "new");
});

test("falls back to the cookie when there is no memory token", () => {
  setCookie("other=1; guitars_shop_csrf=cookie-token");
  assert.equal(readCsrfToken(), "cookie-token");
  setCsrfToken("memory-token");
  clearCsrfToken();
  assert.equal(readCsrfToken(), "cookie-token");
});

test("works without a cookie (API on another host)", () => {
  setCookie("");
  setCsrfToken("  memory-token  ");
  assert.equal(readCsrfToken(), "memory-token");
});

test("invalid tokens are ignored", () => {
  setCookie("");
  for (const value of [null, undefined, "", "   ", 42, "bad\u0000token"]) {
    setCsrfToken(value);
    assert.equal(readCsrfToken(), null);
  }
});

test("returns null without document or memory token", () => {
  assert.equal(readCsrfToken(), null);
});
