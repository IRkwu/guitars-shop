import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { createRequire } from 'node:module';
import { createServer as createHttpServer } from 'node:http';
import { once } from 'node:events';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { test } from 'node:test';
import { createServer as createViteServer } from 'vite';
import react from '@vitejs/plugin-react-swc';
import { CUSTOMIZER_STAGE_ORDER } from '../src/features/customizer/model/customizerStages.js';

const require = createRequire(import.meta.url);
const playwrightModulePath = process.env.PLAYWRIGHT_MODULE_PATH
  ?? 'playwright';
const { chromium } = require(playwrightModulePath);
const catalog = JSON.parse(await readFile(
  new URL('./fixtures/customizer-catalog-line-art.json', import.meta.url),
  'utf8',
));
const TECHNICAL_STAGES = new Set(['electronics', 'potentiometer', 'jack']);
const expectedOrder = Object.freeze({
  body: 10,
  neck: 20,
  headstock: 30,
  frets: 40,
  pickup: 50,
  electronics: 60,
  potentiometer: 70,
  jack: 80,
  bridge: 90,
});

async function poll(check, timeout = 10000) {
  const deadline = Date.now() + timeout;
  let lastError;
  do {
    try {
      return await check();
    } catch (error) {
      lastError = error;
      await new Promise((resolve) => setTimeout(resolve, 25));
    }
  } while (Date.now() < deadline);
  throw lastError;
}

const optionId = (category, code) =>
  `#customizer-option-${category}-${code}`;

const optionLabel = (category, code) =>
  `label[for="customizer-option-${category}-${code}"]`;

async function chooseOption(page, category, code) {
  await page.locator(`#customizer-tab-${category}`).click();
  const radio = page.locator(optionId(category, code));
  const card = page.locator(optionLabel(category, code));
  await card.waitFor({ state: 'visible' });
  await card.click();
  await poll(async () => assert.equal(await radio.isChecked(), true));
  const layer = page.locator(`[data-preview-layer="${category}:${code}"]`);
  await layer.waitFor({ state: 'attached' });
  await poll(async () => {
    assert.equal(await layer.getAttribute('data-preview-status'), 'selected');
  });
  const image = layer.locator('image');
  await image.waitFor({ state: 'attached' });
  const href = await image.getAttribute('href');
  assert.match(href, /\.svg(?:\?|$)/u, `${category}:${code} should load an SVG`);
  return { href, layer };
}

async function assertSelectedLayersRemainVisible(page, selected, phase) {
  assert.equal(selected.size, CUSTOMIZER_STAGE_ORDER.length, `${phase} should have a complete configuration`);
  const expectedKeys = [...selected]
    .map(([category, code]) => `${category}:${code}`)
    .sort();
  const mountedKeys = await page.locator('[data-preview-layer]').evaluateAll((nodes) =>
    nodes.map((node) => node.getAttribute('data-preview-layer')).sort(),
  );
  assert.deepEqual(mountedKeys, expectedKeys, `${phase} should keep exactly the selected layer keys mounted`);

  for (const [category, code] of selected) {
    const layer = page.locator(`[data-preview-layer="${category}:${code}"]`);
    assert.equal(await layer.getAttribute('data-preview-status'), 'selected', `${phase}: ${category}:${code} stays selected`);
    assert.equal(await layer.locator('image').count(), 1, `${phase}: ${category}:${code} keeps its image`);
    assert.equal(
      await layer.evaluate((node) => getComputedStyle(node).opacity),
      '1',
      `${phase}: ${category}:${code} remains fully opaque`,
    );
  }
}

async function replaceOptionAndKeepOtherLayers(page, category, option, selected) {
  const previous = new Map(selected);
  const replacedCode = previous.get(category);
  assert.ok(replacedCode, `${category} should be selected before replacement`);
  const { layer } = await chooseOption(page, category, option.code);
  assert.equal(await layer.getAttribute('data-preview-status'), 'selected', `${category}:${option.code} should load`);
  selected.set(category, option.code);
  assert.equal(await page.locator(`[data-preview-layer="${category}:${replacedCode}"]`).count(), 0);

  let preservedCount = 0;
  for (const [retainedCategory, retainedCode] of previous) {
    if (retainedCategory === category) continue;
    preservedCount += 1;
    assert.equal(selected.get(retainedCategory), retainedCode, `${retainedCategory} selection should stay unchanged`);
  }
  assert.equal(preservedCount, CUSTOMIZER_STAGE_ORDER.length - 1, `${category} change should preserve the other eight keys`);
  await assertSelectedLayersRemainVisible(page, selected, `after changing ${category}`);
}

async function waitForCatalogOption(page, category, code, diagnostics, apiRequests) {
  try {
    await page.locator(optionId(category, code)).waitFor({
      state: 'attached',
      timeout: 10000,
    });
  } catch (error) {
    const pageText = await page.locator('body').innerText().catch(() => 'unavailable');
    throw new Error([
      error.message,
      `API requests: ${apiRequests.join(', ') || 'none'}`,
      `Browser errors: ${diagnostics.join(' | ') || 'none'}`,
      `Page text: ${pageText.slice(0, 2000)}`,
    ].join('\n'));
  }
}

async function verifyAssetMarkup(page, href, category) {
  return page.evaluate(async ({ href: assetUrl, category: assetCategory }) => {
    const text = await fetch(assetUrl).then((response) => {
      if (!response.ok) throw new Error(`SVG request failed: ${response.status} ${assetUrl}`);
      return response.text();
    });
    const document = new DOMParser().parseFromString(text, 'image/svg+xml');
    const svg = document.documentElement;
    if (svg.localName !== 'svg') throw new Error(`Invalid SVG: ${assetUrl}`);
    const strokes = [...document.querySelectorAll('[stroke]')]
      .map((element) => element.getAttribute('stroke'));
    const positions = [...document.querySelectorAll('[data-pickup-position]')]
      .map((element) => element.getAttribute('data-pickup-position'));
    return {
      viewBox: svg.getAttribute('viewBox'),
      fill: svg.getAttribute('fill'),
      strokes: [...new Set(strokes)],
      hasGradientOrFilter: Boolean(document.querySelector('linearGradient, radialGradient, filter')),
      pickupPositions: positions,
      inlineTuners: document.querySelectorAll('[data-string]').length,
      category: assetCategory,
    };
  }, { href, category });
}

test('customizer renders catalog line art across all bodies and stages', async () => {
  const vite = await createViteServer({
    root: process.cwd(),
    configFile: false,
    envDir: false,
    plugins: [react()],
    appType: 'spa',
    define: {
      'import.meta.env.VITE_API_BASE_URL': 'window.location.origin',
    },
    build: { assetsInlineLimit: 0 },
    server: { middlewareMode: true, hmr: false },
  });
  let http;
  let browser;
  try {
    const { CUSTOMIZER_ASSET_MANIFEST } = await vite.ssrLoadModule(
      '/src/features/customizer/assets/customizerAssetManifest.js',
    );
    const expectedAssets = [
      ...catalog.bodies.map((body) => ['body', body.code]),
      ...catalog.components.map((component) => [component.type, component.code]),
    ];
    for (const [category, code] of expectedAssets) {
      const asset = CUSTOMIZER_ASSET_MANIFEST[`${category}:${code}`];
      assert.ok(asset, `missing manifest entry for ${category}:${code}`);
      assert.equal(asset.status, 'ready', `${category}:${code} should be renderable`);
      assert.equal(asset.layerOrder, expectedOrder[category]);
      assert.match(asset.url, /\.svg(?:\?|$)/u);
    }

    http = createHttpServer((request, response) => vite.middlewares(request, response));
    http.listen(0, '127.0.0.1');
    await once(http, 'listening');
    const base = `http://127.0.0.1:${http.address().port}`;
    browser = await chromium.launch({
      executablePath: 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe',
      headless: true,
      chromiumSandbox: true,
    });

    const desktopContext = await browser.newContext({ viewport: { width: 1360, height: 760 } });
    const desktopPage = await desktopContext.newPage();
    const writes = [];
    const desktopDiagnostics = [];
    const desktopApiRequests = [];
    desktopPage.on('console', (message) => {
      if (message.type() === 'error') desktopDiagnostics.push(message.text());
    });
    desktopPage.on('pageerror', (error) => desktopDiagnostics.push(error.message));
    desktopPage.on('requestfailed', (request) => {
      desktopDiagnostics.push(`Request failed ${request.url()}: ${request.failure()?.errorText || 'unknown'}`);
    });
    let bodyAssetRequested = false;
    let holdFirstStratBody = true;
    let releaseBodyAsset;
    const bodyAssetGate = new Promise((resolve) => {
      releaseBodyAsset = resolve;
    });
    await desktopContext.route('**/*', async (route) => {
      const request = route.request();
      const url = new URL(request.url());
      if (url.origin === base && !url.pathname.startsWith('/api/v1/')) {
        const isImageAssetRequest = request.resourceType() === 'image'
          && !url.searchParams.has('import');
        if (
          holdFirstStratBody
          && isImageAssetRequest
          && url.pathname.endsWith('/body-strat-s14539.svg')
        ) {
          holdFirstStratBody = false;
          bodyAssetRequested = true;
          await bodyAssetGate;
        }
        return route.continue();
      }
      if (url.origin !== base) return route.abort();
      desktopApiRequests.push(`${request.method()} ${url.pathname}`);
      if (request.method() !== 'GET') {
        writes.push(request.method());
        return route.abort();
      }
      if (url.pathname === '/api/v1/catalog/customizer') {
        return route.fulfill({
          status: 200,
          contentType: 'application/json',
          body: JSON.stringify(catalog),
        });
      }
      if (url.pathname === '/api/v1/catalog/guitars') {
        return route.fulfill({
          status: 200,
          contentType: 'application/json',
          body: JSON.stringify({ items: [], total: 0, page: 1, page_size: 20 }),
        });
      }
      return route.fulfill({ status: 401, contentType: 'application/json', body: '{"detail":"Sin sesión de prueba"}' });
    });

    const selected = new Map();
    try {
      await desktopPage.goto(`${base}/customizer`);
      await waitForCatalogOption(
        desktopPage,
        'body',
        catalog.bodies[0].code,
        desktopDiagnostics,
        desktopApiRequests,
      );

      const firstBody = catalog.bodies[0];
      await desktopPage.locator('#customizer-tab-body').click();
      const firstBodyRadio = desktopPage.locator(optionId('body', firstBody.code));
      await desktopPage.locator(optionLabel('body', firstBody.code)).click();
      await poll(async () => assert.equal(await firstBodyRadio.isChecked(), true));
      await poll(async () => assert.equal(bodyAssetRequested, true));
      const firstBodyLayer = desktopPage.locator(`[data-preview-layer="body:${firstBody.code}"]`);
      await firstBodyLayer.waitFor({ state: 'attached' });
      assert.equal(await firstBodyLayer.getAttribute('data-preview-status'), 'pending');
      assert.equal(await desktopPage.locator('[data-guide-segment="body"]').count(), 1);
      releaseBodyAsset();
      await poll(async () => {
        assert.equal(await firstBodyLayer.getAttribute('data-preview-status'), 'selected');
      });
      assert.equal(await desktopPage.locator('[data-guide-segment="body"]').count(), 0);
      assert.equal(await desktopPage.locator('[data-guide-segment="neck"]').count(), 1);

      selected.set('body', firstBody.code);
      for (const [bodyIndex, body] of catalog.bodies.entries()) {
        if (bodyIndex > 0) {
          const previousSelection = new Map(selected);
          await desktopPage.locator('#customizer-tab-body').click();
          const { layer: nextBodyLayer } = await chooseOption(desktopPage, 'body', body.code);
          assert.equal(await nextBodyLayer.getAttribute('data-preview-status'), 'selected');
          for (const category of ['pickup', 'electronics']) {
            assert.equal(
              await desktopPage.locator(`[data-preview-layer^="${category}:"]`).count(),
              0,
              `${category} selections incompatible with ${body.code} should be cleared`,
            );
          }
          for (const category of ['neck', 'headstock', 'frets', 'potentiometer', 'jack', 'bridge']) {
            const retainedCode = previousSelection.get(category);
            if (!retainedCode) continue;
            assert.equal(
              await desktopPage.locator(`[data-preview-layer="${category}:${retainedCode}"]`)
                .getAttribute('data-preview-status'),
              'selected',
              `${category} should remain selected when compatible with ${body.code}`,
            );
          }
          selected.clear();
          selected.set('body', body.code);
        }
        assert.equal(await desktopPage.locator('[data-guide-segment="body"]').count(), 0);
        const bodyLayer = desktopPage.locator(`[data-preview-layer="body:${body.code}"]`);
        assert.equal(await bodyLayer.getAttribute('data-preview-status'), 'selected');

        for (const category of CUSTOMIZER_STAGE_ORDER.filter((stage) => stage !== 'body')) {
          const options = catalog.components.filter((component) =>
            component.type === category && component.compatible_body_codes.includes(body.code));
          assert.equal(options.length, 3, `${body.code} should expose three ${category} choices`);

          for (const component of options) {
            const { href } = await chooseOption(desktopPage, category, component.code);
            selected.set(category, component.code);
            const asset = CUSTOMIZER_ASSET_MANIFEST[`${category}:${component.code}`];
            assert.equal(href, asset.url, `preview URL should match the manifest for ${component.code}`);

            for (const [selectedCategory, selectedCode] of selected) {
              const retained = desktopPage.locator(
                `[data-preview-layer="${selectedCategory}:${selectedCode}"]`,
              );
              assert.equal(
                await retained.getAttribute('data-preview-status'),
                'selected',
                `${selectedCategory}:${selectedCode} should remain loaded after changing stages`,
              );
            }

            if (category === 'neck' || category === 'headstock' || category === 'bridge') {
              assert.equal(
                await desktopPage.locator(`[data-guide-segment="${category}"]`).count(),
                0,
                `the ${category} guide should disappear after its SVG loads`,
              );
            }
            if (TECHNICAL_STAGES.has(category)) {
              assert.equal(
                await desktopPage.locator('[data-canvas-mode="technical"]').count(),
                1,
              );
              const technicalLayer = desktopPage.locator(
                `[data-preview-layer="${category}:${component.code}"]`,
              );
              assert.equal(await technicalLayer.getAttribute('data-layer-mode'), 'technical');
              assert.equal(await technicalLayer.locator('image').count(), 1);
              assert.equal(await technicalLayer.evaluate((node) => getComputedStyle(node).opacity), '1');
            }

            if (category === 'pickup') {
              const markup = await verifyAssetMarkup(desktopPage, href, category);
              assert.deepEqual(markup.pickupPositions.sort(), ['bridge', 'neck']);
            }
            if (category === 'headstock') {
              const markup = await verifyAssetMarkup(desktopPage, href, category);
              assert.equal(markup.inlineTuners, 6, 'SG381 artwork should show six inline tuners');
            }

            const markup = await verifyAssetMarkup(desktopPage, href, category);
            assert.equal(markup.viewBox, '72.5 42 44 150');
            assert.equal(markup.fill, 'none');
            assert.deepEqual(markup.strokes, ['#202020']);
            assert.equal(markup.hasGradientOrFilter, false);
          }
        }

        const geometry = await desktopPage.evaluate(() => ({
          width: innerWidth,
          scrollWidth: document.documentElement.scrollWidth,
        }));
        assert.ok(geometry.scrollWidth <= geometry.width + 1, 'desktop layout should not overflow horizontally');

        for (const category of CUSTOMIZER_STAGE_ORDER) {
          await desktopPage.locator(`#customizer-tab-${category}`).click();
          await assertSelectedLayersRemainVisible(desktopPage, selected, `while visiting ${category}`);
        }

        const alternateBridge = catalog.components.find((component) =>
          component.type === 'bridge'
          && component.compatible_body_codes.includes(body.code)
          && component.code !== selected.get('bridge'));
        assert.ok(alternateBridge, `${body.code} should provide an alternate bridge`);
        await replaceOptionAndKeepOtherLayers(desktopPage, 'bridge', alternateBridge, selected);

        const alternateJack = catalog.components.find((component) =>
          component.type === 'jack'
          && component.compatible_body_codes.includes(body.code)
          && component.code !== selected.get('jack'));
        assert.ok(alternateJack, `${body.code} should provide an alternate jack`);
        await replaceOptionAndKeepOtherLayers(desktopPage, 'jack', alternateJack, selected);
        const screenshotPath = join(tmpdir(), `customizer-line-art-desktop-${body.code}.png`);
        await desktopPage.screenshot({ path: screenshotPath, fullPage: true });

      }
      assert.deepEqual(writes, [], 'the preview test should not write to API routes');
    } finally {
      await desktopContext.close();
    }

    const mobileContext = await browser.newContext({ viewport: { width: 390, height: 844 } });
    const mobilePage = await mobileContext.newPage();
    const mobileDiagnostics = [];
    const mobileApiRequests = [];
    mobilePage.on('console', (message) => {
      if (message.type() === 'error') mobileDiagnostics.push(message.text());
    });
    mobilePage.on('pageerror', (error) => mobileDiagnostics.push(error.message));
    mobilePage.on('requestfailed', (request) => {
      mobileDiagnostics.push(`Request failed ${request.url()}: ${request.failure()?.errorText || 'unknown'}`);
    });
    await mobileContext.route('**/*', async (route) => {
      const request = route.request();
      const url = new URL(request.url());
      if (url.origin === base && !url.pathname.startsWith('/api/v1/')) return route.continue();
      if (url.origin !== base) return route.abort();
      mobileApiRequests.push(`${request.method()} ${url.pathname}`);
      if (url.pathname === '/api/v1/catalog/customizer') {
        return route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(catalog) });
      }
      if (url.pathname === '/api/v1/catalog/guitars') {
        return route.fulfill({ status: 200, contentType: 'application/json', body: '{"items":[],"total":0,"page":1,"page_size":20}' });
      }
      return route.fulfill({ status: 401, contentType: 'application/json', body: '{"detail":"Sin sesión de prueba"}' });
    });
    try {
      await mobilePage.goto(`${base}/customizer`);
      const body = catalog.bodies[2];
      await waitForCatalogOption(mobilePage, 'body', body.code, mobileDiagnostics, mobileApiRequests);
      await chooseOption(mobilePage, 'body', body.code);
      const mobileSelected = new Map([['body', body.code]]);
      for (const category of CUSTOMIZER_STAGE_ORDER.filter((stage) => stage !== 'body')) {
        const option = catalog.components.find((component) =>
          component.type === category && component.compatible_body_codes.includes(body.code));
        assert.ok(option, `mobile fixture should provide ${category}`);
        await chooseOption(mobilePage, category, option.code);
        mobileSelected.set(category, option.code);
      }
      for (const category of ['jack', 'bridge']) {
        await mobilePage.locator(`#customizer-tab-${category}`).click();
        await assertSelectedLayersRemainVisible(mobilePage, mobileSelected, `mobile ${category} stage`);
      }
      const geometry = await mobilePage.evaluate(() => ({
        width: innerWidth,
        scrollWidth: document.documentElement.scrollWidth,
      }));
      assert.ok(geometry.scrollWidth <= geometry.width + 1, 'mobile layout should not overflow horizontally');
      await mobilePage.screenshot({
        path: join(tmpdir(), 'customizer-line-art-mobile-jack-to-bridge.png'),
        fullPage: true,
      });
    } finally {
      await mobileContext.close();
    }
  } finally {
    await browser?.close();
    http?.closeAllConnections?.();
    if (http?.listening) {
      await new Promise((resolve, reject) => http.close((error) => error ? reject(error) : resolve()));
    }
    await vite.close();
  }
});
