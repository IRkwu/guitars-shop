import assert from "node:assert/strict";
import { after, test } from "node:test";
import { createSsrLoader } from "./helpers/ssr.mjs";

process.env.VITE_API_BASE_URL ??= "http://127.0.0.1:8000";
const loader = await createSsrLoader();
after(() => loader.close());
const { presentError } = await loader.load("/src/shared/errors/errorPresentation.js");

const MESSAGE = "Demasiados intentos. Espera unos minutos y vuelve a intentarlo.";

test("too_many_requests has its own message", () => {
  assert.equal(presentError({ code: "too_many_requests", status: 429 }), MESSAGE);
  assert.equal(presentError({ code: "too_many_requests", status: 429 }, "x", "login"), MESSAGE);
});
