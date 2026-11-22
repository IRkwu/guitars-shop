import assert from "node:assert/strict";
import { once } from "node:events";
import { readFile } from "node:fs/promises";
import { createServer as createHttpServer } from "node:http";
import { createRequire } from "node:module";
import { join } from "node:path";
import { test } from "node:test";
import react from "@vitejs/plugin-react-swc";
import { createServer as createViteServer } from "vite";

const { valid_examples: examples, negative_examples: _negativeExamples, ...catalog } = JSON.parse(
  await readFile(new URL("./fixtures/customizer-distinct-options.json", import.meta.url), "utf8"),
);
const legacyCatalog = JSON.parse(
  await readFile(new URL("./fixtures/customizer-catalog-line-art.json", import.meta.url), "utf8"),
);
const draftKey = "guitar-shop:v1:customizer:anonymous";
const screenshotDir = process.env.CUSTOMIZER_SCREENSHOT_DIR;
const radioId = (category, code) => `customizer-option-${category}-${code}`;
const reasonTriggerId = (category, code) => `${radioId(category, code)}-reason-trigger`;
const compatibilityDialogId = "customizer-compatibility-dialog";
const radio = (page, category, code) => page.locator(`#${radioId(category, code)}`);
const label = (page, category, code) => page.locator(`label[for="${radioId(category, code)}"]`);
const layer = (page, category, code) => page.locator(`[data-preview-layer="${category}:${code}"]`);
const selectedLayer = (page, category, code) => page.locator(
  `[data-preview-layer="${category}:${code}"][data-preview-status="selected"]`,
);
const stageTab = (page, category) => page.locator(`#customizer-tab-${category}`);

async function openStage(page, category) {
  const tab = stageTab(page, category);
  await tab.click();
  await page.locator(`#customizer-panel-${category}`).waitFor({ state: "visible" });
}

async function showCard(page, category, code) {
  const card = label(page, category, code);
  if (await card.count() === 0) {
    const panel = page.locator(`#customizer-panel-${category}`);
    for (const direction of ["next", "previous"]) {
      const button = panel.locator(`[data-customizer-option-navigation="${direction}"][aria-disabled="false"]`);
      for (let tries = 0; tries < 3 && await button.count(); tries += 1) {
        await button.click();
        if (await card.count()) return card;
      }
    }
  }
  await card.waitFor({ state: "visible" });
  return card;
}

async function selectOption(page, category, code, keyboard = false) {
  await openStage(page, category);
  const card = await showCard(page, category, code);
  const input = radio(page, category, code);
  assert.equal(await input.isEnabled(), true, `${category}:${code}`);
  if (keyboard) {
    await input.focus();
    await input.press("Space");
  } else {
    await card.click();
  }
  await selectedLayer(page, category, code).waitFor({ state: "attached" });
  assert.equal(await input.isChecked(), true);
}

async function assertLayers(page, body, selections) {
  const all = Object.entries({ body, ...selections });
  const expected = all.map(([category, code]) => `${category}:${code}`).sort();
  for (const [category, code] of all) {
    await selectedLayer(page, category, code).waitFor({ state: "attached" });
  }
  const mounted = await page.locator("[data-preview-layer]").evaluateAll((layers) =>
    layers.map((node) => [node.dataset.previewLayer, node.dataset.previewStatus, getComputedStyle(node).opacity])
      .sort(([a], [b]) => a.localeCompare(b)),
  );
  assert.deepEqual(mounted, expected.map((key) => [key, "selected", "1"]));
}

async function assertDrawnImage(image, fragment) {
  await image.waitFor({ state: "visible" });
  const drawing = await image.evaluate(async (node) => {
    await node.decode();
    const canvas = document.createElement("canvas");
    canvas.width = 100;
    canvas.height = 100;
    const ctx = canvas.getContext("2d");
    ctx.drawImage(node, 0, 0, 100, 100);
    const data = ctx.getImageData(0, 0, 100, 100).data;
    const ink = [];
    for (let y = 0; y < 100; y += 1) {
      for (let x = 0; x < 100; x += 1) {
        if (data[4 * (100 * y + x) + 3] > 100) ink.push([x, y]);
      }
    }
    const xs = ink.map(([x]) => x);
    const ys = ink.map(([, y]) => y);
    return {
      src: node.getAttribute("src"),
      alt: node.alt,
      xSpan: Math.max(...xs) - Math.min(...xs),
      ySpan: Math.max(...ys) - Math.min(...ys),
    };
  });
  assert.ok(drawing.src.endsWith(fragment), drawing.src);
  assert.ok(Math.max(drawing.xSpan, drawing.ySpan) > 40, JSON.stringify(drawing));
  assert.ok(Math.min(drawing.xSpan, drawing.ySpan) > 12, JSON.stringify(drawing));
  return drawing;
}

async function openFixturePage(browser, base, viewport, fixture = catalog, draft) {
  const context = await browser.newContext({ viewport, reducedMotion: "reduce" });
  if (draft) {
    await context.addInitScript(({ key, data }) => {
      sessionStorage.setItem(key, JSON.stringify({ version: 1, data }));
    }, { key: draftKey, data: draft });
  }
  const page = await context.newPage();
  const diagnostics = [];
  const writes = [];
  page.on("pageerror", (error) => diagnostics.push(error.message));
  await context.route("**/*", async (route) => {
    const request = route.request();
    const url = new URL(request.url());
    if (url.origin !== base) return route.abort();
    if (!url.pathname.startsWith("/api/v1/")) return route.continue();
    if (request.method() !== "GET") {
      writes.push(request.method());
      return route.abort();
    }
    if (url.pathname === "/api/v1/catalog/customizer") return route.fulfill({ json: fixture });
    if (url.pathname === "/api/v1/catalog/guitars") {
      return route.fulfill({ json: { items: [], total: 0, page: 1, page_size: 20 } });
    }
    return route.fulfill({ status: 401, json: { detail: "Sin sesión de prueba" } });
  });
  await page.goto(`${base}/customizer`);
  if (fixture.bodies.length > 0) {
    await radio(page, "body", fixture.bodies[0].code).waitFor({ state: "attached" });
  }
  return { page, context, diagnostics, writes };
}

async function assertUnavailableBodyRecovery(browser, base, example) {
  const [body] = legacyCatalog.bodies;
  const sharedNeck = catalog.components.find(({ code }) => code === example.selections.neck);
  const draft = {
    schemaVersion: 2,
    bodyCode: example.body_code,
    selections: example.selections,
  };
  const viewport = { width: 1440, height: 900 };
  const mixed = await openFixturePage(browser, base, viewport, {
    ...legacyCatalog,
    components: [
      ...legacyCatalog.components,
      { ...sharedNeck, compatible_body_codes: [body.code] },
    ],
  }, draft);
  const readDraft = (page) => page.evaluate(
    (key) => JSON.parse(sessionStorage.getItem(key)).data,
    draftKey,
  );
  const recoveryText = "El cuerpo de tu configuración ya no está en el catálogo.";
  await mixed.page.getByText(`${recoveryText} Elige otro cuerpo para continuar.`).waitFor();
  assert.deepEqual(await readDraft(mixed.page), draft);
  assert.equal(await radio(mixed.page, "body", draft.bodyCode).count(), 0);
  assert.equal(await radio(mixed.page, "body", body.code).isChecked(), false);
  assert.equal(await stageTab(mixed.page, "headstock").isDisabled(), true);

  await selectOption(mixed.page, "body", body.code, true);
  await mixed.page.getByText(recoveryText, { exact: false }).waitFor({ state: "detached" });
  await selectedLayer(mixed.page, "neck", sharedNeck.code).waitFor({ state: "attached" });
  assert.deepEqual(await readDraft(mixed.page), {
    ...draft,
    bodyCode: body.code,
    selections: {
      neck: sharedNeck.code,
      frets: example.selections.frets,
      bridge: example.selections.bridge,
    },
  });
  await openStage(mixed.page, "headstock");
  assert.equal(await radio(mixed.page, "headstock", example.selections.headstock).count(), 0);
  assert.deepEqual(mixed.diagnostics, []);
  assert.deepEqual(mixed.writes, []);
  await mixed.context.close();

  const empty = await openFixturePage(browser, base, viewport, {
    stage_order: legacyCatalog.stage_order,
    bodies: [],
    components: [],
  }, draft);
  await empty.page.getByText(`${recoveryText} No hay otros cuerpos disponibles.`).waitFor();
  assert.deepEqual(await readDraft(empty.page), draft);
  assert.equal(await empty.page.getByRole("radio").count(), 0);
  assert.deepEqual(empty.diagnostics, []);
  assert.deepEqual(empty.writes, []);
  await empty.context.close();
}

test("Edge monta las piezas v2, compara dibujos y permite corregir montajes con el teclado", async () => {
  const require = createRequire(import.meta.url);
  const { chromium } = require(process.env.PLAYWRIGHT_MODULE_PATH ?? "playwright");
  const vite = await createViteServer({
    configFile: false,
    envDir: false,
    plugins: [react()],
    appType: "spa",
    define: { "import.meta.env.VITE_API_BASE_URL": "window.location.origin" },
    optimizeDeps: { entries: ["index.html"] },
    build: { assetsInlineLimit: 0 },
    server: { middlewareMode: true, hmr: false, watch: null },
  });
  const http = createHttpServer((request, response) => vite.middlewares(request, response));
  let browser;
  try {
    http.listen(0, "127.0.0.1");
    await once(http, "listening");
    const base = `http://127.0.0.1:${http.address().port}`;
    browser = await chromium.launch({
      executablePath: "C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe",
      headless: true,
      chromiumSandbox: true,
    });
    const desktop = await openFixturePage(browser, base, { width: 1440, height: 900 });
    const { page } = desktop;
    const [strat, tele] = catalog.bodies.map(({ code }) => code);
    const initial = examples.find(({ body_code }) => body_code === tele);
    await assertUnavailableBodyRecovery(browser, base, initial);
    const visited = new Set();
    const checkImage = async (category, code) => {
      if (visited.has(code)) return;
      const card = await showCard(page, category, code);
      const miniature = await assertDrawnImage(card.locator("img"), "#thumbnail");
      assert.equal(miniature.alt, "");
      visited.add(code);
    };
    for (const [index, { body_code: bodyCode, selections }] of examples.entries()) {
      if (index > 0) {
        await desktop.context.clearCookies();
        await page.evaluate(() => sessionStorage.clear());
        await page.reload();
      }
      await selectOption(page, "body", bodyCode, index === 0);
      await checkImage("body", bodyCode);
      for (const category of catalog.stage_order.slice(1)) {
        const code = selections[category];
        await selectOption(page, category, code);
        await checkImage(category, code);
      }
      await assertLayers(page, bodyCode, selections);
    }
    assert.equal(visited.size, catalog.bodies.length + catalog.components.length);

    await page.evaluate(() => sessionStorage.clear());
    await page.reload();
    await selectOption(page, "body", tele);
    for (const [category, code] of Object.entries(initial.selections)) {
      await selectOption(page, category, code);
    }
    for (const category of catalog.stage_order) {
      await openStage(page, category);
      await assertLayers(page, tele, initial.selections);
    }
    await openStage(page, "neck");
    const nextNeck = catalog.assembly_options.options_by_body[tele].neck[1];
    const nextTuner = catalog.assembly_options.options_by_body[tele].headstock[1];
    const pairCard = await showCard(page, "neck", nextNeck);
    const blocked = radio(page, "neck", nextNeck);
    assert.equal(await blocked.isDisabled(), true);
    assert.match(await pairCard.innerText(), /Incompatible/);
    assert.doesNotMatch(await pairCard.innerText(), /SD91/);
    const pairToggle = page.locator(`#${reasonTriggerId("neck", nextNeck)}`);
    assert.equal(await pairToggle.getAttribute("aria-controls"), null);
    assert.equal(await pairToggle.getAttribute("aria-haspopup"), "dialog");
    assert.equal(await pairToggle.getAttribute("aria-expanded"), "false");
    await pairToggle.focus();
    await pairToggle.press("Enter");
    const pairDialog = page.locator(`#${compatibilityDialogId}`);
    await pairDialog.waitFor({ state: "visible" });
    assert.equal(await pairToggle.getAttribute("aria-controls"), compatibilityDialogId);
    assert.equal(await pairToggle.getAttribute("aria-expanded"), "true");
    assert.match(await pairDialog.innerText(), /Quieres montar/u);
    assert.match(await pairDialog.innerText(), /Pieza actual/u);
    assert.match(await pairDialog.innerText(), /SD91/u);
    assert.match(await pairDialog.innerText(), /SG381/u);
    const pairHeading = pairDialog.getByRole("heading", { name: "Quieres montar" });
    assert.equal(await pairHeading.evaluate((heading) => heading === document.activeElement), true);
    const pairImages = pairDialog.locator("img");
    assert.equal(await pairImages.count(), 3);
    for (let index = 0; index < 3; index += 1) {
      await assertDrawnImage(pairImages.nth(index), "#thumbnail");
    }
    if (screenshotDir) await page.screenshot({ path: join(screenshotDir, "v2-escritorio-pareja.png"), fullPage: true });
    const pair = pairDialog.getByRole("button", { name: /Montar.*GN-W.*SG381/ });
    assert.equal(await pair.count(), 1);
    const cancelPair = pairDialog.getByRole("button", { name: "Cancelar" });
    await page.keyboard.press("Tab");
    assert.equal(await cancelPair.evaluate((button) => button === document.activeElement), true);
    await page.keyboard.press("Tab");
    assert.equal(await pair.evaluate((button) => button === document.activeElement), true);
    await page.keyboard.press("Tab");
    assert.equal(await pairDialog.getByRole("button", { name: "Cerrar motivo de incompatibilidad" })
      .evaluate((button) => button === document.activeElement), true);
    await page.keyboard.press("Tab");
    await page.keyboard.press("Tab");
    await pair.press("Enter");
    await pairDialog.waitFor({ state: "detached" });
    await assertLayers(page, tele, { ...initial.selections, neck: nextNeck, headstock: nextTuner });
    assert.equal(await blocked.isChecked(), true);
    assert.equal(await blocked.evaluate((radio) => radio === document.activeElement), true);
    assert.match(await page.getByText("Montaste Warmoth GN-W", { exact: false }).innerText(), /SG381/);

    await openStage(page, "headstock");
    const otherTuner = catalog.assembly_options.options_by_body[tele].headstock[2];
    await showCard(page, "headstock", otherTuner);
    const headstockToggle = page.locator(`#${reasonTriggerId("headstock", otherTuner)}`);
    await headstockToggle.focus();
    await headstockToggle.press("Enter");
    const headstockDialog = page.locator(`#${compatibilityDialogId}`);
    await headstockDialog.waitFor({ state: "visible" });
    assert.match(await headstockDialog.innerText(), /Pieza actual/u);
    assert.match(await headstockDialog.innerText(), /GN-W/u);
    assert.match(await headstockDialog.innerText(), /Meadowhawk/u);
    assert.equal(await headstockDialog.locator("img").count(), 3);
    await page.keyboard.press("Escape");
    await headstockDialog.waitFor({ state: "detached" });
    assert.equal(await headstockToggle.evaluate((button) => button === document.activeElement), true);

    await openStage(page, "jack");
    const otherJack = catalog.assembly_options.options_by_body[tele].jack[1];
    await selectOption(page, "jack", otherJack);
    const retained = { ...initial.selections, neck: nextNeck, headstock: nextTuner, jack: otherJack };
    const blockedJackCode = "switchcraft-11-oval-plate";
    await showCard(page, "jack", blockedJackCode);
    assert.equal(await radio(page, "jack", blockedJackCode).isDisabled(), true);
    const jackToggle = page.locator(`#${reasonTriggerId("jack", blockedJackCode)}`);
    await jackToggle.focus();
    await jackToggle.press("Enter");
    const jackDialog = page.locator(`#${compatibilityDialogId}`);
    await jackDialog.waitFor({ state: "visible" });
    assert.match(await jackDialog.innerText(), /Pieza actual/u);
    assert.match(await jackDialog.innerText(), /Cuerpos compatibles/u);
    assert.match(await jackDialog.innerText(), /Jazzmaster/u);
    assert.equal(await jackDialog.locator("img").count(), 3);
    const goToJackBodies = jackDialog.getByRole("button", { name: /Ir a Cuerpo/ });
    await goToJackBodies.focus();
    await goToJackBodies.press("Enter");
    await jackDialog.waitFor({ state: "detached" });
    assert.equal(await stageTab(page, "body").evaluate((tab) => tab === document.activeElement), true);
    assert.equal(await radio(page, "body", tele).isChecked(), true);
    await assertLayers(page, tele, retained);
    await assertDrawnImage(page.locator('[data-customizer-canvas] img[src$="#detail"]'), "#detail");

    await openStage(page, "bridge");
    const stratBridge = catalog.assembly_options.options_by_body[strat].bridge[1];
    const disabledBridge = await showCard(page, "bridge", stratBridge);
    assert.match(await disabledBridge.innerText(), /Incompatible/);
    assert.doesNotMatch(await disabledBridge.innerText(), /42 mm/);
    const bridgeToggle = page.locator(`#${reasonTriggerId("bridge", stratBridge)}`);
    await bridgeToggle.focus();
    await bridgeToggle.press("Space");
    const bridgeDialog = page.locator(`#${compatibilityDialogId}`);
    await bridgeDialog.waitFor({ state: "visible" });
    assert.match(await bridgeDialog.innerText(), /42 mm/);
    assert.match(await bridgeDialog.innerText(), /Pieza actual/u);
    assert.match(await bridgeDialog.innerText(), /Cuerpos compatibles/u);
    assert.match(await bridgeDialog.innerText(), /Strat/u);
    assert.equal(await bridgeDialog.locator("img").count(), 3);
    const bridgeHeading = bridgeDialog.getByRole("heading", { name: "Quieres montar" });
    assert.equal(await bridgeHeading.evaluate((heading) => heading === document.activeElement), true);
    const goToBody = bridgeDialog.getByRole("button", { name: /Ir a Cuerpo/ });
    await goToBody.focus();
    await goToBody.press("Space");
    await bridgeDialog.waitFor({ state: "detached" });
    await stageTab(page, "body").waitFor({ state: "visible" });
    assert.equal(await stageTab(page, "body").evaluate((tab) => tab === document.activeElement), true);
    assert.equal(await radio(page, "body", tele).isChecked(), true);
    await assertLayers(page, tele, retained);
    await selectOption(page, "body", strat);
    await selectOption(page, "bridge", stratBridge);
    assert.equal(await layer(page, "bridge", initial.selections.bridge).count(), 0);
    for (const category of ["neck", "headstock", "frets", "electronics", "potentiometer"]) {
      await selectedLayer(page, category, retained[category]).waitFor({ state: "attached" });
    }
    assert.deepEqual(desktop.diagnostics, []);
    assert.deepEqual(desktop.writes, []);
    await desktop.context.close();

    const mobileFixture = structuredClone(catalog);
    const stockCode = catalog.assembly_options.options_by_body[tele].jack[2];
    mobileFixture.components.find(({ code }) => code === stockCode).stock = 0;
    const mobile = await openFixturePage(browser, base, { width: 390, height: 844 }, mobileFixture);
    await selectOption(mobile.page, "body", tele);
    for (const [category, code] of Object.entries(initial.selections)) {
      await selectOption(mobile.page, category, code);
    }
    await openStage(mobile.page, "jack");
    await assertLayers(mobile.page, tele, initial.selections);
    const stockCard = await showCard(mobile.page, "jack", stockCode);
    const stockRadio = radio(mobile.page, "jack", stockCode);
    assert.equal(await stockRadio.isDisabled(), true);
    assert.match(await stockCard.locator(`#${await stockRadio.getAttribute("aria-describedby")}`).innerText(), /Agotado/);
    const selectedCard = await showCard(mobile.page, "jack", initial.selections.jack);
    await selectedCard.scrollIntoViewIfNeeded();
    await assertDrawnImage(selectedCard.locator("img"), "#thumbnail");
    await assertDrawnImage(mobile.page.locator('[data-customizer-canvas] img[src$="#detail"]'), "#detail");
    assert.ok(await mobile.page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1));
    assert.ok(await mobile.page.locator("[data-customizer-canvas] figure").evaluate((figure) => {
      const badge = figure.querySelector("aside").getBoundingClientRect();
      const guitar = figure.querySelector("svg").getBoundingClientRect();
      return badge.bottom <= guitar.top + 1;
    }), "mobile price should not cover the mounted guitar");
    if (screenshotDir) await mobile.page.screenshot({ path: join(screenshotDir, "v2-movil-jack.png"), fullPage: true });
    assert.deepEqual(mobile.diagnostics, []);
    assert.deepEqual(mobile.writes, []);
    await mobile.context.close();
  } finally {
    await browser?.close();
    if (http.listening) await new Promise((resolve) => http.close(resolve));
    await vite.close();
  }
});
