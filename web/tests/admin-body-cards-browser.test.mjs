import assert from "node:assert/strict";
import { createRequire } from "node:module";
import fs from "node:fs/promises";
import path from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";
import react from "@vitejs/plugin-react-swc";
import { build } from "vite";

const ROOT = fileURLToPath(new URL("../", import.meta.url));
const API_BASE_URL = "http://api.admin-body-cards.invalid";
const OFFLINE_ORIGIN = "https://admin-body-cards.offline.test";
const PLAYWRIGHT_MODULE = process.env.PLAYWRIGHT_MODULE_PATH;
const EDGE_PATH = process.env.EDGE_PATH;
const isBlockedIconCatalog = (request) =>
  /^GET https:\/\/(?:api\.iconify\.design|api\.simplesvg\.com|api\.unisvg\.com)\/(?:mdi|material-symbols|mynaui)\.json$/u.test(request);
const CAPTURE_DIR = process.env.TEST_CAPTURE_DIR
  ? path.resolve(process.env.TEST_CAPTURE_DIR, "admin-body-cards")
  : path.join(ROOT, "test-results", "admin-body-cards");
const require = createRequire(import.meta.url);
let browserBundlePromise;

const buildBrowserBundle = async () => {
  if (!browserBundlePromise) {
    const previousApiBaseUrl = process.env.VITE_API_BASE_URL;
    process.env.VITE_API_BASE_URL = API_BASE_URL;
    browserBundlePromise = build({
      configFile: false,
      envFile: false,
      root: ROOT,
      cacheDir: path.join(process.env.TEMP ?? process.env.TMP ?? ".", "admin-body-cards-vite-cache"),
      logLevel: "error",
      define: {
        "process.env.NODE_ENV": JSON.stringify("production"),
        "import.meta.env.VITE_API_BASE_URL": JSON.stringify(API_BASE_URL),
      },
      plugins: [react()],
      build: {
        write: false,
        emptyOutDir: false,
        minify: false,
        cssCodeSplit: false,
        lib: {
          entry: path.join(ROOT, "src/main.jsx"),
          name: "BodyCardsFixture",
          formats: ["iife"],
          fileName: () => "admin-body-cards-app.js",
        },
        rollupOptions: { output: { inlineDynamicImports: true } },
      },
    })
      .then((result) => {
        const outputs = Array.isArray(result) ? result : [result];
        const files = outputs.flatMap((output) => output.output);
        const script = files.find((file) => file.type === "chunk" && file.isEntry);
        const styles = files.find(
          (file) => file.type === "asset" && file.fileName.endsWith(".css")
        );
        assert.ok(script, "Vite must build the real application bundle");
        return { script: script.code, styles: styles ? String(styles.source) : "" };
      })
      .finally(() => {
        if (previousApiBaseUrl === undefined) delete process.env.VITE_API_BASE_URL;
        else process.env.VITE_API_BASE_URL = previousApiBaseUrl;
      });
  }
  return browserBundlePromise;
};

const makeBodies = (count, incompatibleLast = false) =>
  Array.from({ length: count }, (_, index) => ({
    code: `body-${String(index + 1).padStart(2, "0")}`,
    name: `Aurora Body ${String(index + 1).padStart(2, "0")}`,
    is_active: true,
    stage_requirements:
      incompatibleLast && index === count - 1
        ? { neck: "required" }
        : { pickup: "required" },
  }));

const publishedRevision = () => {
  const id = "00000000-0000-4000-8000-000000000012";
  const code = "admin-body-cards-published-pickup";
  const data = {
    code,
    sale_price: 10000,
    stock: 1,
    is_active: true,
    image_link: null,
    name: "Published Pickup",
    type: "pickup",
    subtype: null,
    purchase_price: 5000,
    description: null,
    purchase_date: null,
    brand: "Offline",
    material: null,
    compatible_body_codes: ["body-01"],
  };
  return {
    id,
    code,
    resource_kind: "component",
    status: "published",
    version: 2,
    data,
    baseline_data: data,
    baseline_stock: data.stock,
    primary_asset: null,
    publication_result: {
      revision_id: id,
      revision_version: 2,
      resource_kind: "component",
      code,
      publication_state: "published",
      published_at: "2026-10-09T00:00:00Z",
    },
    created_at: "2026-10-09T00:00:00Z",
    updated_at: "2026-10-09T00:00:00Z",
  };
};

const installMemoryApi = ({ apiBaseUrl, bodies, deferCreate = false, revision = null }) => {
  const state = { calls: [], rejected: [], pendingCreate: null, revisions: new Map() };
  if (revision) state.revisions.set(revision.id, revision);
  const json = (payload, status = 200) =>
    new Response(JSON.stringify(payload), {
      status,
      headers: { "Content-Type": "application/json" },
    });
  const makeCreatedRevision = (requestBody) => {
    const data = requestBody.data;
    return {
      id: requestBody.revision_id,
      code: data.code,
      resource_kind: requestBody.resource_kind,
      status: "open",
      version: 1,
      data,
      baseline_data: null,
      baseline_stock: null,
      primary_asset: null,
      publication_result: null,
      created_at: "2026-10-09T00:00:00Z",
      updated_at: "2026-10-09T00:00:00Z",
    };
  };

  window.__adminBodyCardsMock = {
    calls: state.calls,
    rejected: state.rejected,
    resolveCreate() {
      state.pendingCreate?.finish();
    },
  };
  window.fetch = async (request, options = {}) => {
    const url = new URL(typeof request === "string" ? request : request.url);
    const method = String(options.method ?? "GET").toUpperCase();
    if (url.origin !== apiBaseUrl) {
      state.rejected.push(`${method} ${url.origin}${url.pathname}`);
      throw new Error(`Blocked non-memory fetch to ${url.origin}`);
    }
    const body = typeof options.body === "string" ? JSON.parse(options.body) : null;
    state.calls.push({ path: url.pathname, method, search: url.search, body });

    if (url.pathname === "/api/v1/auth/session" && method === "GET") {
      return json({
        user: { id: 42, first_name: "Catalog", last_name: "Manager", role: "admin" },
        csrf_token: "admin-body-cards-offline-csrf",
      });
    }
    if (url.pathname === "/api/v1/wishlist" && method === "GET") {
      return json({ items: [], page: 1, page_size: 100, total: 0 });
    }
    if (url.pathname === "/api/v1/admin/catalog/media/capabilities" && method === "GET") {
      return json({
        available: false,
        provider: null,
        reason: "configuration_missing",
        max_bytes: 5_242_880,
        max_pixels: 16_000_000,
        allowed_mime_types: ["image/jpeg", "image/png", "image/webp"],
      });
    }
    if (url.pathname === "/api/v1/admin/catalog/body-options" && method === "GET") {
      const page = Number(url.searchParams.get("page"));
      const pageSize = Number(url.searchParams.get("page_size"));
      const category = url.searchParams.get("category");
      if (!Number.isSafeInteger(page) || page < 1 || pageSize !== 20 || category !== "pickup") {
        state.rejected.push(`${method} ${url.pathname}${url.search} (invalid fixture query)`);
        return json({ error: { code: "invalid_fixture_query" } }, 400);
      }
      const search = (url.searchParams.get("search") ?? "").trim().toLowerCase();
      const filtered = bodies.filter((item) =>
        `${item.name} ${item.code}`.toLowerCase().includes(search)
      );
      return json({
        items: filtered.slice((page - 1) * pageSize, page * pageSize),
        page,
        page_size: pageSize,
        total: filtered.length,
      });
    }
    if (url.pathname === "/api/v1/admin/catalog/revisions" && method === "POST") {
      const finish = () => {
        const created = makeCreatedRevision(body);
        state.revisions.set(created.id, created);
        state.pendingCreate = null;
        state.pendingCreateResolve?.(json(created));
        state.pendingCreateResolve = null;
      };
      if (!deferCreate) {
        const created = makeCreatedRevision(body);
        state.revisions.set(created.id, created);
        return json(created);
      }
      return new Promise((resolve) => {
        state.pendingCreate = { finish };
        state.pendingCreateResolve = resolve;
      });
    }
    const revisionMatch = url.pathname.match(/^\/api\/v1\/admin\/catalog\/revisions\/([0-9a-f-]+)$/u);
    if (revisionMatch && method === "GET") {
      const found = state.revisions.get(revisionMatch[1]);
      return found
        ? json(found)
        : json({ error: { code: "not_found", message: "No memory revision" } }, 404);
    }

    state.rejected.push(`${method} ${url.pathname}${url.search}`);
    throw new Error(`No memory route for ${method} ${url.pathname}`);
  };
};

const htmlFor = ({ script, styles }) => `<!doctype html>
<html lang="es-CL">
  <head><meta charset="UTF-8"><meta name="viewport" content="width=device-width, initial-scale=1.0"><link rel="icon" href="data:,"><title>Fixture: body cards</title><style>${styles}</style></head>
  <body><div id="root"></div><script src="/admin-body-cards-app.js"></script></body>
</html>`;

test(
  "editor real de compatibilidad muestra tarjetas multiselección responsivas y conserva estados",
  { skip: !PLAYWRIGHT_MODULE || !EDGE_PATH, timeout: 120000 },
  async (t) => {
    const { chromium } = require(PLAYWRIGHT_MODULE);
    const assets = await buildBrowserBundle();
    const html = htmlFor(assets);
    await fs.mkdir(CAPTURE_DIR, { recursive: true });
    const browser = await chromium.launch({
      executablePath: EDGE_PATH,
      headless: true,
      args: [
        "--disable-background-networking",
        "--disable-component-update",
        "--disable-sync",
        "--disable-default-apps",
        "--no-first-run",
        "--metrics-recording-only",
      ],
    });
    t.after(async () => browser.close());
    const context = await browser.newContext({ serviceWorkers: "block" });
    const blockedRequests = [];
    await context.route("**/*", async (route) => {
      const request = route.request();
      const url = new URL(request.url());
      if (url.origin === OFFLINE_ORIGIN && url.pathname === "/admin-body-cards-app.js" && request.method() === "GET") {
        await route.fulfill({ status: 200, contentType: "text/javascript", body: assets.script });
        return;
      }
      if (url.origin === OFFLINE_ORIGIN && request.isNavigationRequest()) {
        await route.fulfill({ status: 200, contentType: "text/html", body: html });
        return;
      }
      blockedRequests.push(`${request.method()} ${url.origin}${url.pathname}`);
      await route.abort();
    });

    const openEditor = async ({
      bodies,
      viewport = { width: 1360, height: 960 },
      deferCreate = false,
      revision = null,
      path: editorPath = "/admin/components/new",
      selectPickup = true,
    }) => {
      const page = await context.newPage();
      await page.setViewportSize(viewport);
      await page.addInitScript(installMemoryApi, {
        apiBaseUrl: API_BASE_URL,
        bodies,
        deferCreate,
        revision,
      });
      await page.goto(`${OFFLINE_ORIGIN}${editorPath}`, { waitUntil: "domcontentloaded" });
      await page.locator("#catalog-editor-title").waitFor();
      if (selectPickup) {
        await page.getByRole("button", { name: "Pastilla", exact: true }).click();
        await page.getByRole("button", { name: /Paso 2: Características/u }).click();
        await page.locator(".catalog-body-compatibility__status").waitFor();
        await page.waitForFunction(
          () => document.querySelectorAll(".catalog-body-compatibility__option").length > 0
        );
      }
      return page;
    };

    const page = await openEditor({ bodies: makeBodies(12, true), viewport: { width: 390, height: 844 } });
    const cards = page.locator(".catalog-body-compatibility__option");
    const viewports = [320, 390, 768, 1360, 1920];
    for (const width of viewports) {
      await page.setViewportSize({ width, height: 960 });
      const first = await cards.nth(0).boundingBox();
      const second = await cards.nth(1).boundingBox();
      assert.ok(first && second, `cards must be measurable at ${width}px`);
      assert.equal(Math.round(first.y), Math.round(second.y), `cards should share a row at ${width}px`);
      assert.ok(second.x > first.x, `cards should occupy multiple columns at ${width}px`);
      const visual = await cards.first().locator(".catalog-body-compatibility__visual").boundingBox();
      const copy = await cards.first().locator(".catalog-body-compatibility__option-copy").boundingBox();
      assert.ok(visual && copy, `visual and copy must be measurable at ${width}px`);
      assert.ok(visual.y + visual.height <= copy.y + 1, `text should follow the image at ${width}px`);
      assert.ok(Math.abs(visual.width - visual.height) <= 1, `visual should be square at ${width}px`);
      const documentMetrics = await page.evaluate(() => ({
        width: document.documentElement.clientWidth,
        scrollWidth: document.documentElement.scrollWidth,
      }));
      assert.ok(
        documentMetrics.scrollWidth <= documentMetrics.width,
        `document must not overflow horizontally at ${width}px: ${JSON.stringify(documentMetrics)}`
      );
      if (width === 390 || width === 1360) {
        await page.screenshot({
          path: path.join(CAPTURE_DIR, `${width === 390 ? "mobile" : "desktop"}-${width}.png`),
          fullPage: true,
        });
      }
    }

    await page.setViewportSize({ width: 1360, height: 760 });
    const baselineCardLayout = await page.evaluate(() => {
      const options = [...document.querySelectorAll(".catalog-body-compatibility__option")];
      const firstTop = Math.round(options[0].getBoundingClientRect().top);
      const firstRowCount = options.filter(
        (option) => Math.round(option.getBoundingClientRect().top) === firstTop
      ).length;
      return {
        columns: firstRowCount,
        nameFontSize: Number.parseFloat(
          getComputedStyle(options[0].querySelector(".catalog-body-compatibility__option-name"))
            .fontSize
        ),
      };
    });
    await page.setViewportSize({ width: 680, height: 380 });
    await page.locator(".catalog-body-compatibility__results").scrollIntoViewIfNeeded();
    const halfViewportCardLayout = await page.evaluate(() => {
      const options = [...document.querySelectorAll(".catalog-body-compatibility__option")];
      const firstTop = Math.round(options[0].getBoundingClientRect().top);
      const firstRowCount = options.filter(
        (option) => Math.round(option.getBoundingClientRect().top) === firstTop
      ).length;
      const results = document.querySelector(".catalog-body-compatibility__results");
      return {
        columns: firstRowCount,
        resultsWidth: results.getBoundingClientRect().width,
        viewportWidth: document.documentElement.clientWidth,
        documentWidth: document.documentElement.scrollWidth,
      };
    });
    assert.ok(
      halfViewportCardLayout.columns < baselineCardLayout.columns,
      "half-viewport reflow should reduce the body-card column count"
    );
    assert.ok(
      halfViewportCardLayout.resultsWidth <= halfViewportCardLayout.viewportWidth,
      "the compatibility panel must remain inside the half-size viewport"
    );
    assert.ok(
      halfViewportCardLayout.documentWidth <= halfViewportCardLayout.viewportWidth,
      "the reflowed card page must not overflow horizontally at half-size"
    );
    await page.screenshot({
      path: path.join(CAPTURE_DIR, "cards-half-viewport-680x380.png"),
      fullPage: false,
    });

    await page.setViewportSize({ width: 390, height: 360 });
    await page.locator(".catalog-body-compatibility__results").scrollIntoViewIfNeeded();
    const lowHeightCardLayout = await page.evaluate(() => {
      const results = document.querySelector(".catalog-body-compatibility__results");
      return {
        resultsWidth: results.getBoundingClientRect().width,
        viewportWidth: document.documentElement.clientWidth,
        documentWidth: document.documentElement.scrollWidth,
      };
    });
    assert.ok(lowHeightCardLayout.resultsWidth <= lowHeightCardLayout.viewportWidth);
    assert.ok(lowHeightCardLayout.documentWidth <= lowHeightCardLayout.viewportWidth);
    await page.screenshot({
      path: path.join(CAPTURE_DIR, "cards-low-height-390x360.png"),
      fullPage: false,
    });

    await page.setViewportSize({ width: 1360, height: 760 });
    const textGrowthStyle = await page.addStyleTag({
      content: "html { font-size: 200% !important; }",
    });
    const enlargedTextCardLayout = await page.evaluate(() => {
      const options = [...document.querySelectorAll(".catalog-body-compatibility__option")];
      const results = document.querySelector(".catalog-body-compatibility__results");
      return {
        nameFontSize: Number.parseFloat(
          getComputedStyle(options[0].querySelector(".catalog-body-compatibility__option-name"))
            .fontSize
        ),
        rootFontSize: Number.parseFloat(getComputedStyle(document.documentElement).fontSize),
        resultsWidth: results.getBoundingClientRect().width,
        resultsScrollWidth: results.scrollWidth,
        resultsClientWidth: results.clientWidth,
        viewportWidth: document.documentElement.clientWidth,
        documentWidth: document.documentElement.scrollWidth,
      };
    });
    assert.equal(enlargedTextCardLayout.rootFontSize, 32);
    assert.ok(enlargedTextCardLayout.nameFontSize > baselineCardLayout.nameFontSize);
    assert.ok(enlargedTextCardLayout.resultsWidth <= enlargedTextCardLayout.viewportWidth);
    assert.ok(enlargedTextCardLayout.resultsScrollWidth <= enlargedTextCardLayout.resultsClientWidth);
    assert.ok(enlargedTextCardLayout.documentWidth <= enlargedTextCardLayout.viewportWidth);
    await page.locator(".catalog-body-compatibility__results").scrollIntoViewIfNeeded();
    await page.screenshot({
      path: path.join(CAPTURE_DIR, "cards-text-growth-root-200pct-1360x760.png"),
      fullPage: false,
    });
    await textGrowthStyle.evaluate((style) => style.remove());
    await page.setViewportSize({ width: 390, height: 844 });

    const emptyTrigger = page.locator(".catalog-body-compatibility__selected-trigger");
    await emptyTrigger.click();
    const emptyDialog = page.locator('[role="dialog"][aria-modal="true"]');
    assert.equal(await emptyDialog.count(), 1);
    assert.match(
      await emptyDialog.innerText(),
      /Aún no seleccionas cuerpos\. No implica compatibilidad universal\./u
    );
    assert.equal(await emptyDialog.locator(".catalog-body-selected-dialog__icon").count(), 0);
    const emptyDialogBox = await emptyDialog.boundingBox();
    assert.ok(emptyDialogBox && emptyDialogBox.height < 844 * 0.6, "an empty dialog should keep natural height");
    await page.keyboard.press("Escape");
    await page.waitForFunction(() => document.querySelector('[role="dialog"]') === null);
    assert.equal(await emptyTrigger.evaluate((trigger) => document.activeElement === trigger), true);
    assert.equal(await page.locator(".catalog-body-selected-dialog__item").count(), 0);

    const firstInput = cards.nth(0).locator("input[type=checkbox]");
    const firstInputId = await firstInput.getAttribute("id");
    assert.ok(firstInputId);
    assert.equal(await firstInput.evaluate((input) => input.closest("label")?.htmlFor), firstInputId);
    const describedBy = await firstInput.getAttribute("aria-describedby");
    assert.ok(describedBy);
    assert.equal(await page.locator(`#${describedBy}`).count(), 1);
    assert.match(await cards.nth(0).innerText(), /Aurora Body 01[\s\S]*body-01[\s\S]*Etapa Pastilla requerida\./u);

    await page.setViewportSize({ width: 390, height: 844 });
    await firstInput.focus();
    await firstInput.press("Space");
    await cards.nth(1).click();
    assert.equal(await cards.nth(0).getAttribute("data-selected"), "true");
    assert.equal(await cards.nth(1).getAttribute("data-selected"), "true");
    assert.match(await page.locator(".catalog-body-compatibility__selected-trigger").innerText(), /Ver seleccionados \(2\)/u);
    const selectedBorder = await cards.nth(0).evaluate((card) => getComputedStyle(card).borderColor);
    const unselectedBorder = await cards.nth(2).evaluate((card) => getComputedStyle(card).borderColor);
    assert.notEqual(selectedBorder, unselectedBorder, "selected cards retain their distinct border state");
    const incompatible = cards.nth(11).locator("input[type=checkbox]");
    assert.equal(await incompatible.isDisabled(), true);
    await incompatible.evaluate((input) => input.click());
    assert.match(await page.locator(".catalog-body-compatibility__selected-trigger").innerText(), /Ver seleccionados \(2\)/u);

    await page.getByLabel("Buscar cuerpos por nombre o código").fill("body-01");
    await page.waitForFunction(() => {
      const options = [...document.querySelectorAll(".catalog-body-compatibility__option")];
      return options.length === 1 && options[0].textContent.includes("body-01");
    });
    await page.setViewportSize({ width: 1360, height: 960 });
    const sparseCard = await cards.first().boundingBox();
    const results = await page.locator(".catalog-body-compatibility__results").boundingBox();
    assert.ok(sparseCard && results);
    assert.ok(sparseCard.width < results.width * 0.75, "one result must not stretch across the results panel");
    await page.screenshot({
      path: path.join(CAPTURE_DIR, "sparse-1360.png"),
      fullPage: true,
    });
    await page.getByLabel("Buscar cuerpos por nombre o código").fill("");
    await page.waitForFunction(() => document.querySelectorAll(".catalog-body-compatibility__option").length === 12);

    const paginated = await openEditor({
      bodies: makeBodies(21),
      viewport: { width: 768, height: 960 },
    });
    assert.equal(await paginated.locator(".catalog-body-compatibility__option").count(), 20);
    await paginated.getByRole("button", { name: "Siguiente", exact: true }).click();
    await paginated.getByText("Aurora Body 21", { exact: true }).waitFor();
    assert.equal(await paginated.locator(".catalog-body-compatibility__option").count(), 1);
    await paginated.getByRole("button", { name: "Anterior", exact: true }).click();
    await paginated.getByText("Aurora Body 01", { exact: true }).waitFor();
    assert.equal(await paginated.locator(".catalog-body-compatibility__option").count(), 20);

    const paginatedCards = paginated.locator(".catalog-body-compatibility__option");
    for (let index = 0; index < 12; index += 1) {
      await paginatedCards.nth(index).locator("input[type=checkbox]").check();
    }
    const selectedTrigger = paginated.locator(".catalog-body-compatibility__selected-trigger");
    await selectedTrigger.click();
    const selectedDialog = paginated.locator('[role="dialog"][aria-modal="true"]');
    assert.equal(await selectedDialog.count(), 1);
    assert.match(await selectedDialog.locator("h2").innerText(), /Cuerpos seleccionados \(12\)/u);
    assert.match(
      await selectedDialog.getAttribute("class"),
      /catalog-body-selected-dialog/u,
      "the selected-body dialog needs its local layout class"
    );
    const selectedItems = selectedDialog.locator(".catalog-body-selected-dialog__item");
    const selectedContent = selectedDialog.locator(".catalog-body-selected-dialog__content");
    const closeButton = selectedDialog.getByRole("button", { name: "Cerrar cuerpos seleccionados" });
    assert.equal(await selectedItems.count(), 12, "the long-list fixture must exercise list scrolling");
    assert.ok(await closeButton.isVisible());
    await paginated.waitForFunction(() => {
      const panel = document.querySelector("[role=dialog][aria-modal=true]");
      const overlay = panel?.parentElement;
      return panel && overlay && getComputedStyle(overlay).opacity === "1";
    });
    for (let index = 0; index < 12; index += 1) {
      const itemText = await selectedItems.nth(index).innerText();
      const code = "body-" + String(index + 1).padStart(2, "0");
      assert.ok(itemText.includes(code), "selected-body copy should remain complete for " + code);
      assert.match(itemText, /Compatibilidad verificada\./u);
      assert.equal(await selectedItems.nth(index).locator('[data-verified="true"]').count(), 1);
    }

    const modalViewports = [
      { width: 320, height: 640 },
      { width: 390, height: 360 },
      { width: 680, height: 380 },
      { width: 768, height: 540 },
      { width: 1360, height: 760 },
      { width: 1920, height: 720 },
    ];
    for (const viewport of modalViewports) {
      await paginated.setViewportSize(viewport);
      const modalLayout = await selectedDialog.evaluate((dialog) => {
        const panel = dialog.getBoundingClientRect();
        const header = dialog.querySelector("header");
        const close = dialog.querySelector('[data-dialog-close="true"]');
        const content = dialog.querySelector(".catalog-body-selected-dialog__content");
        const item = dialog.querySelector(".catalog-body-selected-dialog__item");
        const icon = item.querySelector(".catalog-body-selected-dialog__icon");
        const copy = item.querySelector(".catalog-body-selected-dialog__item-copy");
        const remove = item.querySelector("[data-selected-body-remove]");
        const panelStyle = getComputedStyle(dialog);
        const contentStyle = getComputedStyle(content);
        const rect = (element) => {
          const bounds = element.getBoundingClientRect();
          return { x: bounds.x, y: bounds.y, width: bounds.width, height: bounds.height };
        };
        return {
          panel: { ...rect(dialog), scrollHeight: dialog.scrollHeight, clientHeight: dialog.clientHeight },
          maxHeight: Number.parseFloat(panelStyle.maxHeight),
          panelBackground: panelStyle.backgroundColor,
          panelOpacity: panelStyle.opacity,
          overlayOpacity: getComputedStyle(dialog.parentElement).opacity,
          panelOverflowY: panelStyle.overflowY,
          content: {
            ...rect(content),
            scrollHeight: content.scrollHeight,
            clientHeight: content.clientHeight,
            overflowY: contentStyle.overflowY,
          },
          rootFontSize: Number.parseFloat(getComputedStyle(document.documentElement).fontSize),
          header: rect(header),
          close: rect(close),
          icon: rect(icon),
          copy: rect(copy),
          remove: rect(remove),
          width: document.documentElement.clientWidth,
          height: window.innerHeight,
          scrollWidth: document.documentElement.scrollWidth,
        };
      });
      assert.ok(
        modalLayout.panel.y >= -1 && modalLayout.panel.y + modalLayout.panel.height <= viewport.height + 1,
        "the selected-body panel must stay inside " + viewport.width + "x" + viewport.height
      );
      assert.ok(modalLayout.maxHeight <= viewport.height * 0.9 + 1);
      assert.equal(modalLayout.panelBackground, "rgb(255, 255, 255)");
      assert.equal(modalLayout.panelOpacity, "1");
      assert.equal(modalLayout.overlayOpacity, "1");
      assert.equal(modalLayout.panelOverflowY, "hidden");
      assert.ok(modalLayout.panel.scrollHeight <= modalLayout.panel.clientHeight + 1);
      assert.equal(modalLayout.content.overflowY, "auto");
      assert.ok(modalLayout.content.scrollHeight > modalLayout.content.clientHeight);
      if (viewport.width === 1360 && viewport.height === 760) {
        const previousContentCap = Math.min(viewport.height * 0.6, 32 * modalLayout.rootFontSize);
        assert.ok(
          modalLayout.content.clientHeight > previousContentCap,
          "the long selected list should exceed the former 60dvh/32rem cap at desktop height"
        );
      }
      assert.ok(modalLayout.header.y >= modalLayout.panel.y);
      assert.ok(modalLayout.close.y + modalLayout.close.height <= modalLayout.header.y + modalLayout.header.height + 1);
      assert.ok(modalLayout.icon.x < modalLayout.copy.x);
      assert.ok(modalLayout.icon.width >= 44 - 1 && modalLayout.icon.height >= 44 - 1);
      assert.ok(modalLayout.remove.width >= 44 - 1 && modalLayout.remove.height >= 44 - 1);
      assert.ok(modalLayout.scrollWidth <= modalLayout.width);
      if (viewport.width <= 320) {
        assert.ok(modalLayout.remove.y >= modalLayout.copy.y + modalLayout.copy.height - 1);
      } else {
        assert.ok(modalLayout.remove.x > modalLayout.copy.x);
      }
      if (viewport.width === 390) {
        await selectedContent.evaluate((content) => {
          content.scrollTop = content.scrollHeight;
        });
        const scrollState = await selectedDialog.evaluate((dialog) => {
          const content = dialog.querySelector(".catalog-body-selected-dialog__content");
          const header = dialog.querySelector("header");
          const headerTop = header.getBoundingClientRect().top;
          content.scrollTop = content.scrollHeight;
          return {
            headerTopBefore: headerTop,
            headerTopAfter: header.getBoundingClientRect().top,
            panelScrollTop: dialog.scrollTop,
            contentScrollTop: content.scrollTop,
          };
        });
        assert.ok(scrollState.contentScrollTop > 0, "only the long selected list should scroll");
        assert.equal(scrollState.panelScrollTop, 0);
        assert.ok(Math.abs(scrollState.headerTopAfter - scrollState.headerTopBefore) < 1);
        await selectedContent.evaluate((content) => {
          content.scrollTop = 0;
        });
        await paginated.screenshot({
          path: path.join(CAPTURE_DIR, "modal-phone-390x360.png"),
          fullPage: false,
        });
      }
    }

    await paginated.setViewportSize({ width: 1360, height: 760 });
    await paginated.screenshot({
      path: path.join(CAPTURE_DIR, "modal-desktop-1360x760.png"),
      fullPage: false,
    });
    await paginated.setViewportSize({ width: 680, height: 380 });
    await paginated.screenshot({
      path: path.join(CAPTURE_DIR, "modal-half-viewport-680x380.png"),
      fullPage: false,
    });
    await paginated.setViewportSize({ width: 1360, height: 760 });
    const modalTextGrowthStyle = await paginated.addStyleTag({
      content: "html { font-size: 200% !important; }",
    });
    const enlargedTextModal = await selectedDialog.evaluate((dialog) => {
      const content = dialog.querySelector(".catalog-body-selected-dialog__content");
      const close = dialog.querySelector('[data-dialog-close="true"]');
      const remove = dialog.querySelector("[data-selected-body-remove]");
      const bounds = dialog.getBoundingClientRect();
      return {
        panelRight: bounds.right,
        panelBottom: bounds.bottom,
        panelHeight: bounds.height,
        maxHeight: Number.parseFloat(getComputedStyle(dialog).maxHeight),
        panelOverflowY: getComputedStyle(dialog).overflowY,
        contentOverflowY: getComputedStyle(content).overflowY,
        contentScrollHeight: content.scrollHeight,
        contentClientHeight: content.clientHeight,
        contentScrollWidth: content.scrollWidth,
        contentClientWidth: content.clientWidth,
        closeVisible: close.getBoundingClientRect().height > 0,
        removeHeight: remove.getBoundingClientRect().height,
        rootFontSize: Number.parseFloat(getComputedStyle(document.documentElement).fontSize),
        viewportHeight: window.innerHeight,
        viewportWidth: document.documentElement.clientWidth,
        documentWidth: document.documentElement.scrollWidth,
      };
    });
    assert.equal(enlargedTextModal.rootFontSize, 32);
    assert.ok(enlargedTextModal.panelRight <= enlargedTextModal.viewportWidth + 1);
    assert.ok(enlargedTextModal.panelBottom <= enlargedTextModal.viewportHeight + 1);
    assert.ok(enlargedTextModal.panelHeight <= enlargedTextModal.maxHeight + 1);
    assert.ok(enlargedTextModal.maxHeight <= enlargedTextModal.viewportHeight * 0.9 + 1);
    assert.equal(enlargedTextModal.panelOverflowY, "hidden");
    assert.equal(enlargedTextModal.contentOverflowY, "auto");
    assert.ok(enlargedTextModal.contentScrollHeight > enlargedTextModal.contentClientHeight);
    assert.ok(enlargedTextModal.contentScrollWidth <= enlargedTextModal.contentClientWidth + 1);
    assert.ok(enlargedTextModal.closeVisible);
    assert.ok(enlargedTextModal.removeHeight >= 44);
    assert.ok(enlargedTextModal.documentWidth <= enlargedTextModal.viewportWidth);
    await paginated.screenshot({
      path: path.join(CAPTURE_DIR, "modal-text-growth-root-200pct-1360x760.png"),
      fullPage: false,
    });
    await modalTextGrowthStyle.evaluate((style) => style.remove());

    await closeButton.focus();
    await paginated.keyboard.press("Shift+Tab");
    assert.equal(
      await paginated.evaluate(() => document.activeElement.getAttribute("aria-label")),
      "Quitar cuerpo Aurora Body 12 (body-12)"
    );
    await paginated.keyboard.press("Tab");
    assert.equal(
      await paginated.evaluate(() => document.activeElement.getAttribute("aria-label")),
      "Cerrar cuerpos seleccionados"
    );
    await selectedItems.nth(5).getByRole("button", { name: "Quitar cuerpo Aurora Body 06 (body-06)" }).click();
    await paginated.waitForFunction(
      () => document.querySelectorAll(".catalog-body-selected-dialog__item").length === 11
    );
    assert.equal(
      await paginated.evaluate(() => document.activeElement.getAttribute("aria-label")),
      "Quitar cuerpo Aurora Body 07 (body-07)"
    );
    await selectedDialog.getByRole("button", { name: "Quitar cuerpo Aurora Body 12 (body-12)" }).click();
    await paginated.waitForFunction(
      () => document.querySelectorAll(".catalog-body-selected-dialog__item").length === 10
    );
    assert.equal(
      await paginated.evaluate(() => document.activeElement.getAttribute("aria-label")),
      "Cerrar cuerpos seleccionados"
    );
    await paginated.keyboard.press("Escape");
    await paginated.waitForFunction(() => document.querySelector('[role="dialog"]') === null);
    assert.equal(await selectedTrigger.evaluate((trigger) => document.activeElement === trigger), true);

    const unverifiedRevision = publishedRevision();
    unverifiedRevision.id = "00000000-0000-4000-8000-000000000013";
    unverifiedRevision.status = "open";
    unverifiedRevision.version = 1;
    unverifiedRevision.data = {
      ...unverifiedRevision.data,
      compatible_body_codes: ["body-unlisted"],
    };
    unverifiedRevision.baseline_data = null;
    unverifiedRevision.baseline_stock = null;
    unverifiedRevision.publication_result = null;
    const unverified = await openEditor({
      bodies: makeBodies(2),
      viewport: { width: 390, height: 640 },
      revision: unverifiedRevision,
      path: "/admin/components/drafts/" + unverifiedRevision.id,
      selectPickup: false,
    });
    await unverified.getByRole("button", { name: /Paso 2: Características/u }).click();
    await unverified.waitForFunction(
      () => document.querySelectorAll(".catalog-body-compatibility__option").length === 2
    );
    const unverifiedTrigger = unverified.locator(".catalog-body-compatibility__selected-trigger");
    await unverifiedTrigger.click();
    const unverifiedDialog = unverified.locator('[role="dialog"][aria-modal="true"]');
    const unknownRow = unverifiedDialog.locator(".catalog-body-selected-dialog__item");
    assert.equal(await unknownRow.count(), 1);
    assert.match(
      await unknownRow.innerText(),
      /Nombre no verificado[\s\S]*body-unlisted[\s\S]*Sin verificar en los resultados actuales/u
    );
    assert.equal(await unknownRow.locator('[data-verified="false"]').count(), 1);
    const unknownRemove = unknownRow.getByRole("button", {
      name: "Quitar cuerpo Nombre no verificado (body-unlisted)",
    });
    assert.equal(await unknownRemove.isDisabled(), false);
    await unknownRemove.click();
    await unverified.waitForFunction(
      () => document.querySelectorAll(".catalog-body-selected-dialog__item").length === 0
    );
    assert.equal(
      await unverified.evaluate(() => document.activeElement.getAttribute("aria-label")),
      "Cerrar cuerpos seleccionados"
    );
    await unverifiedDialog.getByRole("button", { name: "Cerrar cuerpos seleccionados" }).click();
    await unverified.waitForFunction(() => document.querySelector('[role="dialog"]') === null);
    assert.equal(
      await unverifiedTrigger.evaluate((trigger) => document.activeElement === trigger),
      true
    );

    const busy = await openEditor({
      bodies: makeBodies(2),
      viewport: { width: 768, height: 960 },
      deferCreate: true,
    });
    await busy.getByRole("button", { name: "Paso 1: Datos básicos" }).click();
    await busy.getByLabel("Código").fill("admin-body-cards-busy-pickup");
    await busy.getByLabel("Nombre").fill("Busy Pickup");
    await busy.getByLabel("Marca").fill("Offline");
    await busy.getByRole("button", { name: /Paso 2: Características/u }).click();
    await busy.waitForFunction(() => document.querySelectorAll(".catalog-body-compatibility__option").length === 2);
    await busy.locator(".catalog-body-compatibility__option input").first().check();
    await busy.getByRole("button", { name: "Guardar borrador", exact: true }).click();
    await busy.waitForFunction(() => window.__adminBodyCardsMock.calls.some((call) => call.path === "/api/v1/admin/catalog/revisions" && call.method === "POST"));
    await busy.waitForFunction(() => [...document.querySelectorAll(".catalog-body-compatibility__option input")].every((input) => input.disabled));
    await busy.locator(".catalog-body-compatibility__selected-trigger").click();
    const busyDialog = busy.locator('[role="dialog"][aria-modal="true"]');
    assert.equal(
      await busyDialog.locator("[data-selected-body-remove]").isDisabled(),
      true,
      "removal stays disabled while the editor is saving"
    );
    await busy.keyboard.press("Escape");
    await busy.evaluate(() => window.__adminBodyCardsMock.resolveCreate());
    await busy.waitForURL((url) => url.pathname.startsWith("/admin/components/drafts/"));

    const published = publishedRevision();
    const readOnly = await openEditor({
      bodies: makeBodies(2),
      viewport: { width: 768, height: 960 },
      revision: published,
      path: `/admin/components/drafts/${published.id}`,
      selectPickup: false,
    });
    await readOnly.getByRole("button", { name: /Paso 2: Características/u }).click();
    await readOnly.waitForFunction(() => document.querySelectorAll(".catalog-body-compatibility__option input").length === 2);
    assert.equal(
      await readOnly.locator(".catalog-body-compatibility__option input").first().isDisabled(),
      true,
      "published compatibility options remain read-only"
    );
    const readOnlyTrigger = readOnly.locator(".catalog-body-compatibility__selected-trigger");
    await readOnlyTrigger.click();
    const readOnlyDialog = readOnly.locator('[role="dialog"][aria-modal="true"]');
    assert.equal(
      await readOnlyDialog.locator("[data-selected-body-remove]").isDisabled(),
      true,
      "removal stays disabled for published read-only revisions"
    );
    await readOnly.keyboard.press("Escape");

    for (const pageToCheck of [page, paginated, busy, readOnly]) {
      const mock = await pageToCheck.evaluate(() => ({
        calls: window.__adminBodyCardsMock.calls,
        rejected: window.__adminBodyCardsMock.rejected,
      }));
      assert.ok(
        mock.rejected.every(isBlockedIconCatalog),
        `all unmocked fetch calls must be blocked icon catalogs: ${mock.rejected.join(", ")}`
      );
      assert.ok(mock.calls.length > 0, "the actual app should use the request mock");
    }
    assert.ok(
      blockedRequests.every(isBlockedIconCatalog),
      `all non-fixture browser requests must be known external icon catalogs and rejected: ${blockedRequests.join(", ")}`
    );
  }
);
