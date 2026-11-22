import test, { after, before } from "node:test";
import assert from "node:assert/strict";
import React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { createSsrLoader } from "./helpers/ssr.mjs";

let loader;
let AdminUserRoleField;

before(async () => {
  loader = await createSsrLoader();
  AdminUserRoleField = (
    await loader.load("/src/features/admin/components/AdminUserRoleField.jsx")
  ).default;
});

after(async () => {
  await loader?.close();
});

test("el campo de rol SSR expone nombre accesible y conserva el selector nativo", () => {
  const html = renderToStaticMarkup(
    React.createElement(AdminUserRoleField, {
      userItem: {
        id: 9,
        firstName: "Camila",
        lastName: "Soto",
        role: "user",
      },
      actorId: 7,
      busy: false,
      onRequestChange() {},
    }),
  );

  assert.match(html, /<label class="admin-users__role-label">/);
  assert.match(html, /<span class="sr-only">Rol de Camila Soto<\/span>/);
  assert.match(html, /<select data-admin-user-focus-target="9:role">/);
  assert.match(html, /<option value="user" selected="">Usuario<\/option>/);
});
