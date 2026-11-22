import assert from "node:assert/strict";
import { after, before, test } from "node:test";
import React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { createSsrLoader } from "./helpers/ssr.mjs";

let loader;
let AdminCatalogFilters;

before(async () => {
  loader = await createSsrLoader();
  AdminCatalogFilters = (
    await loader.load("/src/features/admin/catalog/components/AdminCatalogFilters.jsx")
  ).default;
});

after(async () => {
  await loader?.close();
});

const initialQuery = {
  page: 1,
  search: "",
  publication: "all",
  category: null,
  sort: "name",
};

const renderFilters = ({ section, query = initialQuery, hasFilters = false }) =>
  renderToStaticMarkup(
    React.createElement(AdminCatalogFilters, {
      section,
      query,
      hasFilters,
      onChange() {},
      onReset() {},
    })
  );

test("limpiar cancela búsqueda aún no aplicada", async () => {
  const pending = new Map();
  const updates = [];
  let next = 0;
  const timer = await import(
    "../src/features/admin/catalog/model/catalogSearchDebounce.js"
  ).then(({ createCatalogSearchDebounce }) =>
    createCatalogSearchDebounce({
      setTimeout(callback, delay) {
        assert.equal(delay, 300);
        pending.set(++next, callback);
        return next;
      },
      clearTimeout(id) {
        pending.delete(id);
      },
    })
  );

  timer.schedule(() => updates.push("aurora"));
  timer.cancel();
  for (const callback of pending.values()) callback();

  assert.deepEqual(updates, []);
  assert.equal(pending.size, 0);
});

test("programar otra búsqueda reemplaza el temporizador pendiente", async () => {
  const pending = new Map();
  const updates = [];
  let next = 0;
  const { createCatalogSearchDebounce } = await import(
    "../src/features/admin/catalog/model/catalogSearchDebounce.js"
  );
  const timer = createCatalogSearchDebounce({
    setTimeout(callback, delay) {
      assert.equal(delay, 300);
      pending.set(++next, callback);
      return next;
    },
    clearTimeout(id) {
      pending.delete(id);
    },
  });

  timer.schedule(() => updates.push("aurora"));
  timer.schedule(() => updates.push("boreal"));
  assert.equal(pending.size, 1);
  const callbacks = [...pending.values()];
  pending.clear();
  for (const callback of callbacks) callback();

  assert.deepEqual(updates, ["boreal"]);
  assert.equal(pending.size, 0);
});

test("guitarras muestran un botón de reset iconográfico y deshabilitado al inicio", () => {
  const html = renderFilters({ section: "guitars" });
  const button = html.match(
    /<button\b[^>]*class="[^"]*catalog-admin-reset--icon[^"]*"[^>]*>[\s\S]*?<\/button>/
  )?.[0];

  assert.ok(button, "the guitar reset button should always render");
  assert.match(button, /aria-label="Limpiar filtros"/);
  assert.match(button, /aria-disabled="true"/);
  assert.match(button, /aria-describedby="catalog-reset-help"/);
  assert.match(button, /<svg\b[^>]*aria-hidden="true"[^>]*focusable="false"/);
  assert.equal((button.match(/<svg\b/g) ?? []).length, 1);
  assert.equal(
    button.replace(/<svg[\s\S]*?<\/svg>/, "").replace(/<\/?button\b[^>]*>/g, "").trim(),
    "",
    "the icon button should not include visible text"
  );
  assert.match(html, /role="tooltip"/);
  assert.match(html, /id="catalog-reset-help"/);
});

test("guitarras permiten limpiar filtros de URL", () => {
  const html = renderFilters({
    section: "guitars",
    query: { ...initialQuery, publication: "draft" },
    hasFilters: true,
  });
  const button = html.match(
    /<button\b[^>]*class="[^"]*catalog-admin-reset--icon[^"]*"[^>]*>[\s\S]*?<\/button>/
  )?.[0];

  assert.match(button, /aria-disabled="false"/);
});

test("componentes muestran el reset iconográfico accesible y contextual", () => {
  const withoutFilters = renderFilters({ section: "components" });
  const defaultButton = withoutFilters.match(
    /<button\b[^>]*class="[^"]*catalog-admin-reset--icon[^"]*"[^>]*>[\s\S]*?<\/button>/
  )?.[0];

  assert.ok(defaultButton, "the component reset button should always render");
  assert.match(defaultButton, /aria-label="Limpiar filtros"/);
  assert.match(defaultButton, /aria-disabled="true"/);
  assert.match(defaultButton, /aria-describedby="catalog-reset-help"/);
  assert.match(defaultButton, /<svg\b[^>]*aria-hidden="true"[^>]*focusable="false"/);
  assert.match(withoutFilters, /No hay filtros aplicados\./);

  const withFilters = renderFilters({
    section: "components",
    query: { ...initialQuery, publication: "draft" },
    hasFilters: true,
  });
  const button = withFilters.match(
    /<button\b[^>]*class="[^"]*catalog-admin-reset--icon[^"]*"[^>]*>[\s\S]*?<\/button>/
  )?.[0];

  assert.ok(button, "the component reset button should render when filters are active");
  assert.match(button, /aria-disabled="false"/);
  assert.match(withFilters, /Borra la búsqueda y restablece los filtros de componentes\./);
});
