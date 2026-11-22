import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { createServer as createHttpServer } from 'node:http';
import { mkdir } from 'node:fs/promises';
import { once } from 'node:events';
import { test } from 'node:test';
import { createServer as createViteServer } from 'vite';
import react from '@vitejs/plugin-react-swc';
import { CUSTOMIZER_STAGE_ORDER } from '../src/features/customizer/model/customizerStages.js';

const require = createRequire(import.meta.url);
const playwrightModulePath = process.env.PLAYWRIGHT_MODULE_PATH
  ?? 'playwright';
const { chromium } = require(playwrightModulePath);
const screenshots = 'test-results/offline-catalog';
const matrix = process.env.TEST_MATRIX === '1';
const sizes = matrix
  ? [[1920, 1080], [1360, 760], [1024, 768], [768, 1024], [390, 844], [844, 390], [1360, 500], [680, 380]]
  : [[1920, 1080], [1360, 760]];

function customizerPayload(withBody = false) {
  return {
    stage_order: [...CUSTOMIZER_STAGE_ORDER],
    bodies: withBody ? [{
      code: 'fixture-body', name: 'Cuerpo de prueba', description: null,
      sale_price: 299990, stock: 2, image_link: null,
      stage_requirements: { neck: 'required' },
    }] : [],
    components: [],
  };
}

async function poll(check) {
  const deadline = Date.now() + 10000;
  let last;
  do {
    try { return await check(); } catch (error) { last = error; }
    await new Promise(resolve => setTimeout(resolve, 25));
  } while (Date.now() < deadline);
  throw last;
}

async function geometry(page) {
  return page.evaluate(() => {
    const root = document.querySelector('[data-customizer-page]');
    const layout = document.querySelector('[data-customizer-layout]');
    return {
      areas: getComputedStyle(layout).gridTemplateAreas,
      fallback: root.dataset.contentFlowFallback,
      horizontalOverflow: document.documentElement.scrollWidth > innerWidth + 1,
    };
  });
}

test('offline catalog notification and recovery regression', async () => {
  const vite = await createViteServer({
    root: process.cwd(), configFile: false, envDir: false,
    plugins: [react()], appType: 'spa',
    define: { 'import.meta.env.VITE_API_BASE_URL': JSON.stringify('http://fixture.invalid') },
    server: { middlewareMode: true, hmr: false },
  });
  const http = createHttpServer((req, res) => vite.middlewares(req, res));
  let browser;
  try {
    http.listen(0, '127.0.0.1');
    await once(http, 'listening');
    const base = `http://127.0.0.1:${http.address().port}`;
    browser = await chromium.launch({
      executablePath: 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe',
      headless: true,
    });
    await mkdir(screenshots, { recursive: true });

    for (const [width, height] of sizes) {
      const context = await browser.newContext({ viewport: { width, height } });
      const page = await context.newPage();
      let mode = 'error';
      let requests = 0;
      const pending = [];
      const writes = [];
      async function respond(route, responseMode = mode) {
        const url = new URL(route.request().url());
        const body = url.pathname.endsWith('/customizer')
          ? customizerPayload(responseMode === 'body')
          : { items: [], total: 0, page: 1, page_size: Number(url.searchParams.get('page_size')) };
        await route.fulfill({
          status: responseMode === 'error' ? 503 : 200,
          contentType: 'application/json',
          body: JSON.stringify(responseMode === 'error' ? { detail: 'Fallo simulado' } : body),
        });
      }
      await context.route('**/*', async route => {
        const request = route.request();
        const url = new URL(request.url());
        if (url.origin === base) return route.continue();
        if (url.origin !== 'http://fixture.invalid') return route.abort();
        if (request.method() !== 'GET') {
          writes.push(request.method());
          return route.abort();
        }
        if (!['/api/v1/catalog/customizer', '/api/v1/catalog/guitars'].includes(url.pathname)) {
          return route.fulfill({ status: 401, contentType: 'application/json', body: '{"detail":"Sin sesión de prueba"}' });
        }
        requests += 1;
        if (mode === 'pending') { pending.push(route); return; }
        return respond(route);
      });

      try {
        await page.goto(`${base}/customizer`);
        const retry = page.getByRole('button', { name: 'Reintentar catálogo', exact: true });
        await retry.waitFor();
        assert.equal(await retry.isEnabled(), true);
        assert.equal(await retry.locator('xpath=ancestor::*[@data-customizer-option-panel]').count(), 1);
        await poll(async () => assert.equal(await page.locator('.Toastify__toast').count(), 1));
        const initial = await geometry(page);
        assert.equal(initial.horizontalOverflow, false);
        if (width >= 1280 && height >= 592) {
          assert.equal(initial.areas, '"tabs tray canvas checkout"');
          assert.notEqual(initial.fallback, 'true');
        }
        await page.evaluate(() => dispatchEvent(new Event('resize')));
        assert.equal(await page.locator('.Toastify__toast').count(), 1);

        mode = 'pending';
        const beforeRetry = requests;
        await retry.click();
        await poll(async () => assert.ok(requests > beforeRetry && pending.length > 0));
        await page.getByText('Cargando opciones del catálogo…', { exact: true }).waitFor();
        for (const route of pending.splice(0)) await respond(route, 'error');
        await retry.waitFor();
        assert.ok(await page.locator('.Toastify__toast').count() <= 1);

        const toast = page.locator('.Toastify__toast');
        if (await toast.count()) await toast.locator('button').click();
        await poll(async () => assert.equal(await toast.count(), 0));
        mode = 'pending';
        await retry.click();
        await poll(async () => assert.ok(pending.length > 0));
        for (const route of pending.splice(0)) await respond(route, 'error');
        await retry.waitFor();
        await poll(async () => assert.equal(await toast.count(), 1));
        await page.locator('[data-customizer-option-panel]').focus();
        for (
          let attempt = 0;
          attempt < 12 && !(await retry.evaluate(node => node === document.activeElement));
          attempt += 1
        ) {
          await page.keyboard.press('Tab');
        }
        const retryMetrics = await retry.evaluate(node => ({
          height: node.getBoundingClientRect().height,
          inViewport: (() => {
            const rect = node.getBoundingClientRect();
            return rect.top >= 0 && rect.left >= 0
              && rect.bottom <= innerHeight && rect.right <= innerWidth;
          })(),
          receivesCenterHit: (() => {
            const rect = node.getBoundingClientRect();
            const target = document.elementFromPoint(
              rect.left + rect.width / 2,
              rect.top + rect.height / 2,
            );
            return target === node || node.contains(target);
          })(),
          focused: node === document.activeElement,
          focusVisible: node.matches(':focus-visible'),
          outlineStyle: getComputedStyle(node).outlineStyle,
          outlineWidth: getComputedStyle(node).outlineWidth,
        }));
        assert.ok(
          retryMetrics.height >= 44,
          `Expected retry target >=44px, got ${retryMetrics.height}px`,
        );
        assert.equal(
          retryMetrics.inViewport,
          true,
          'Keyboard focus should bring the retry button into the viewport',
        );
        assert.equal(
          retryMetrics.receivesCenterHit,
          true,
          'The retry button should receive a pointer hit at its center',
        );
        assert.equal(
          retryMetrics.focused,
          true,
          'Keyboard focus should remain on the retry button',
        );
        assert.equal(
          retryMetrics.focusVisible,
          true,
          'Keyboard focus should have a visible focus state',
        );
        assert.equal(retryMetrics.outlineStyle, 'solid');
        assert.equal(retryMetrics.outlineWidth, '3px');
        await page.screenshot({ path: `${screenshots}/customizer-error-${width}x${height}.png`, fullPage: true });

        mode = 'empty';
        await retry.click();
        await page.getByText('No hay cuerpos disponibles actualmente.', { exact: true }).waitFor();
        assert.equal(await retry.count(), 0);
        const recovered = await geometry(page);
        assert.equal(recovered.horizontalOverflow, false);
        if (width >= 1280 && height >= 592) assert.equal(recovered.areas, initial.areas);

        mode = 'body';
        await page.goto(`${base}/customizer`);
        const choice = page.getByRole('radio', { name: /Cuerpo de prueba/ });
        await choice.check();
        assert.equal(await choice.isChecked(), true);
        mode = 'error';
        await page.goto(`${base}/customizer`);
        await page.getByRole('button', { name: 'Reintentar catálogo', exact: true }).waitFor();
        mode = 'body';
        await page.getByRole('button', { name: 'Reintentar catálogo', exact: true }).click();
        await choice.waitFor();
        await poll(async () => assert.equal(await choice.isChecked(), true));

        const activeToast = page.locator('.Toastify__toast');
        if (await activeToast.count()) await activeToast.first().locator('button').click();
        await poll(async () => assert.equal(await activeToast.count(), 0));
        mode = 'pending';
        await page.goto(`${base}/customizer`);
        await poll(async () => assert.ok(pending.length > 0));
        await page.goto(`${base}/catalog`);
        await poll(async () => assert.ok(pending.some(route =>
          new URL(route.request().url()).pathname === '/api/v1/catalog/guitars')));
        mode = 'empty';
        for (const route of pending.splice(0)) {
          if (route.request().url().endsWith('/customizer')) {
            try { await respond(route, 'error'); }
            catch (error) {
              if (!/closed|handled|cancel|abort|invalid interception/i.test(error.message)) throw error;
            }
          } else {
            await respond(route, 'empty');
          }
        }
        await page.getByText('Todavía no hay guitarras disponibles.', { exact: true }).waitFor();
        assert.equal(await page.locator('.Toastify__toast').count(), 0);

        mode = 'error';
        await page.goto(`${base}/catalog`);
        const catalogRetry = page.getByRole('button', { name: 'Reintentar', exact: true });
        await catalogRetry.waitFor();
        assert.equal(await page.locator('.catalog-state--error').count(), 0);
        await poll(async () => assert.equal(await page.locator('.Toastify__toast').count(), 1));
        const catalogAreas = await page.locator('section[aria-label="Instrumentos de la colección"]').evaluate(node => getComputedStyle(node.parentElement).gridTemplateColumns);
        if (width >= 640) assert.ok(catalogAreas.trim().split(/\s+/).length >= 2);
        mode = 'empty';
        await catalogRetry.click();
        await page.getByText('Todavía no hay guitarras disponibles.', { exact: true }).waitFor();
        assert.equal(await catalogRetry.count(), 0);
        await page.screenshot({ path: `${screenshots}/catalog-empty-${width}x${height}.png`, fullPage: true });
        assert.deepEqual(writes, []);
      } finally {
        await context.close();
      }
    }
  } finally {
    await browser?.close();
    http.closeAllConnections?.();
    if (http.listening) await new Promise((resolve, reject) => http.close(error => error ? reject(error) : resolve()));
    await vite.close();
  }
});
