import assert from "node:assert/strict";
import { createRequire } from "node:module";
import test from "node:test";
import { fileURLToPath } from "node:url";
import { build } from "vite";

const ROOT = fileURLToPath(new URL("../", import.meta.url));
const API_BASE_URL = "https://catalog-gallery-hook-gallery.offline.test";
const PLAYWRIGHT_MODULE = process.env.PLAYWRIGHT_MODULE_PATH;
const EDGE_PATH = process.env.EDGE_PATH;
const require = createRequire(import.meta.url);
const FIXTURE_ENTRY = fileURLToPath(new URL("./fixtures/catalog-gallery-hook-entry.js", import.meta.url));

const buildBrowserBundle = async () => {
  const output = await build({
    configFile: false,
    envFile: false,
    root: ROOT,
    logLevel: "error",
    define: {
      "process.env.NODE_ENV": JSON.stringify("production"),
      "import.meta.env.VITE_API_BASE_URL": JSON.stringify(API_BASE_URL),
    },
    build: {
      write: false,
      emptyOutDir: false,
      minify: false,
      cssCodeSplit: false,
      lib: {
        entry: FIXTURE_ENTRY,
        name: "GalleryHookFixture",
        formats: ["iife"],
        fileName: () => "catalog-gallery-hook-gallery-hook.js",
      },
      rollupOptions: { output: { inlineDynamicImports: true } },
    },
  });
  const outputs = Array.isArray(output) ? output : [output];
  const script = outputs
    .flatMap((result) => result.output)
    .find((item) => item.type === "chunk" && item.isEntry);
  assert.ok(script, "Vite must bundle the real gallery hook fixture");
  return script.code;
};

test(
  "two immediate gallery uploads retain both accepted assets before React rerenders",
  { skip: !PLAYWRIGHT_MODULE || !EDGE_PATH, timeout: 120000 },
  async () => {
    const { chromium } = require(PLAYWRIGHT_MODULE);
    const script = await buildBrowserBundle();
    const browser = await chromium.launch({ headless: true, executablePath: EDGE_PATH });
    const context = await browser.newContext();
    const page = await context.newPage();
    const unexpectedRequests = [];
    const capabilityDto = {
      available: true,
      provider: "offline-fixture",
      reason: "available",
      max_bytes: 5242880,
      max_pixels: 16000000,
      allowed_mime_types: ["image/jpeg", "image/png", "image/webp"],
    };

    await page.route("**/*", async (route) => {
      const requestUrl = new URL(route.request().url());
      if (
        requestUrl.origin === API_BASE_URL &&
        requestUrl.pathname === "/" &&
        route.request().resourceType() === "document"
      ) {
        await route.fulfill({ status: 200, contentType: "text/html", body: '<div id="root"></div>' });
        return;
      }
      if (
        requestUrl.origin === API_BASE_URL &&
        requestUrl.pathname === "/api/v1/admin/catalog/media/capabilities" &&
        route.request().method() === "GET"
      ) {
        await route.fulfill({
          status: 200,
          contentType: "application/json",
          body: JSON.stringify(capabilityDto),
        });
        return;
      }
      if (requestUrl.origin === API_BASE_URL && requestUrl.pathname === "/favicon.ico") {
        await route.abort();
        return;
      }
      unexpectedRequests.push(`${route.request().method()} ${requestUrl.href}`);
      await route.abort();
    });
    await page.addInitScript(() => {
      const scheduledMessages = [];
      window.__holdReactMessages = true;
      const nativeQueueMicrotask = window.queueMicrotask.bind(window);
      window.queueMicrotask = (callback) => {
        if (window.__holdReactMessages) scheduledMessages.push(callback);
        else nativeQueueMicrotask(callback);
      };
      window.MessageChannel = class DeferredMessageChannel {
        constructor() {
          let onMessage = null;
          this.port1 = {
            get onmessage() {
              return onMessage;
            },
            set onmessage(callback) {
              onMessage = callback;
            },
            close() {},
          };
          this.port2 = {
            postMessage() {
              const deliver = () => onMessage?.({ data: null });
              if (window.__holdReactMessages) scheduledMessages.push(deliver);
              else queueMicrotask(deliver);
            },
            close() {},
          };
        }
      };
      window.__flushReactMessages = () => {
        let remaining = 100;
        while (scheduledMessages.length > 0 && remaining > 0) {
          scheduledMessages.shift()();
          remaining -= 1;
        }
      };
      window.createImageBitmap = async () => ({ width: 1, height: 1, close() {} });
      let previewNumber = 0;
      window.URL.createObjectURL = () => `blob:catalog-gallery-hook-gallery/${++previewNumber}`;
      window.URL.revokeObjectURL = () => {};
    });

    try {
      await page.goto(API_BASE_URL);
      await page.addScriptTag({ content: script });
      await page.evaluate(() => window.__flushReactMessages());
      await page.waitForSelector("#gallery-files");
      await page.waitForTimeout(0);
      await page.evaluate(() => window.__flushReactMessages());
      await page.waitForFunction(() => {
        const state = document.querySelector("#gallery-state")?.textContent;
        return Boolean(state) && JSON.parse(state).capabilitiesStatus === "ready";
      });

      await page.locator("#gallery-files").setInputFiles([
        { name: "front.png", mimeType: "image/png", buffer: Buffer.from([1]) },
        { name: "back.png", mimeType: "image/png", buffer: Buffer.from([2]) },
      ]);
      await page.waitForTimeout(0);
      await page.evaluate(() => window.__flushReactMessages());
      await page.waitForFunction(() => {
        const state = JSON.parse(document.querySelector("#gallery-state").textContent);
        return state.pendingFiles.length === 2 && state.canUpload;
      });

      const renderCountBeforeUpload = await page.evaluate(() => window.__renderCount);
      await page.locator("#gallery-upload").click();
      await page.waitForFunction(() => window.__uploadResult !== undefined);

      const result = await page.evaluate(() => ({
        uploadResult: window.__uploadResult,
        uploadNames: window.__uploadNames,
        uploadRenderCounts: window.__uploadRenderCounts,
        acceptedGalleries: window.__acceptedGalleries,
      }));
      assert.equal(result.uploadResult, true);
      assert.deepEqual(result.uploadNames, ["front.png", "back.png"]);
      assert.deepEqual(result.uploadRenderCounts, [renderCountBeforeUpload, renderCountBeforeUpload]);
      const finalAcceptedGallery = result.acceptedGalleries.at(-1);
      assert.deepEqual(
        finalAcceptedGallery.photos.map((photo) => photo.id),
        [
          "asset:00000000-0000-4000-8000-000000000001",
          "asset:00000000-0000-4000-8000-000000000002",
        ]
      );
      assert.equal(finalAcceptedGallery.coverId, "asset:00000000-0000-4000-8000-000000000001");
      assert.deepEqual(unexpectedRequests, []);
      await page.evaluate(() => {
        window.__holdReactMessages = false;
        window.__flushReactMessages();
      });
    } finally {
      await context.close();
      await browser.close();
    }
  }
);
