import assert from "node:assert/strict";
import { createRequire } from "node:module";
import fs from "node:fs/promises";
import path from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";
import { deflateSync } from "node:zlib";
import react from "@vitejs/plugin-react-swc";
import { build } from "vite";

const ROOT = fileURLToPath(new URL("../", import.meta.url));
const OFFLINE_ORIGIN = "https://gallery.offline.test";
const API_BASE_URL = OFFLINE_ORIGIN;
const PLAYWRIGHT_MODULE = process.env.PLAYWRIGHT_MODULE_PATH;
const EDGE_PATH = process.env.EDGE_PATH;
const CAPTURE_DIR = process.env.TEST_CAPTURE_DIR
  ? path.resolve(process.env.TEST_CAPTURE_DIR, "public-gallery")
  : path.join(ROOT, "test-results", "guitar-gallery");
const require = createRequire(import.meta.url);
let browserBundlePromise;
const isBlockedIconCatalog = (request) =>
  /^GET https:\/\/(?:api\.iconify\.design|api\.simplesvg\.com|api\.unisvg\.com)\/(?:mdi|material-symbols|mynaui)\.json$/u.test(request);

const ART_SCALE = 4;
const PNG_WIDTH = 96 * ART_SCALE;
const PNG_HEIGHT = 128 * ART_SCALE;
const photoBackgrounds = [
  [239, 227, 207], [226, 234, 221], [220, 232, 239], [242, 224, 218],
  [231, 224, 239], [221, 237, 228], [242, 234, 213], [224, 228, 241],
];
const guitarWoods = [
  [133, 73, 34], [111, 69, 39], [154, 91, 46], [119, 57, 37],
  [142, 86, 48], [101, 76, 49], [163, 95, 45], [109, 67, 45],
];
const pngCrcTable = new Uint32Array(256);
for (let index = 0; index < pngCrcTable.length; index += 1) {
  let crc = index;
  for (let bit = 0; bit < 8; bit += 1) {
    crc = crc & 1 ? 0xedb88320 ^ (crc >>> 1) : crc >>> 1;
  }
  pngCrcTable[index] = crc >>> 0;
}

const pngCrc32 = (buffer) => {
  let crc = 0xffffffff;
  for (const value of buffer) {
    crc = pngCrcTable[(crc ^ value) & 0xff] ^ (crc >>> 8);
  }
  return (crc ^ 0xffffffff) >>> 0;
};

const pngChunk = (name, data) => {
  const type = Buffer.from(name);
  const size = Buffer.alloc(4);
  size.writeUInt32BE(data.length);
  const checksum = Buffer.alloc(4);
  checksum.writeUInt32BE(pngCrc32(Buffer.concat([type, data])));
  return Buffer.concat([size, type, data, checksum]);
};

const makeGuitarPng = (variant) => {
  const background = photoBackgrounds[variant];
  const wood = guitarWoods[variant];
  const pixels = Buffer.alloc(PNG_HEIGHT * (1 + PNG_WIDTH * 4));

  for (let y = 0; y < PNG_HEIGHT; y += 1) {
    const row = y * (1 + PNG_WIDTH * 4);
    for (let x = 0; x < PNG_WIDTH; x += 1) {
      const sourceX = Math.floor(x / ART_SCALE);
      const sourceY = Math.floor(y / ART_SCALE);
      let color = background;
      const body = ((sourceX - 48) ** 2) / 18 ** 2 + ((sourceY - 72) ** 2) / 19 ** 2 <= 1 ||
        ((sourceX - 48) ** 2) / 13 ** 2 + ((sourceY - 58) ** 2) / 16 ** 2 <= 1;
      const neck = sourceX >= 44 && sourceX <= 51 && sourceY >= 20 && sourceY <= 61;
      const headstock = sourceX >= 42 && sourceX <= 53 && sourceY >= 12 && sourceY <= 23;
      if (body || neck || headstock) color = wood;
      if (body && sourceX >= 45 && sourceX <= 47) {
        color = wood.map((channel) => Math.min(255, channel + 28));
      }
      const soundholeDistance = (sourceX - 48) ** 2 + (sourceY - 59) ** 2;
      if (body && soundholeDistance <= 36) {
        color = soundholeDistance <= 16 ? [56, 39, 28] : [205, 157, 96];
      }
      if (body && sourceY >= 75 && sourceY <= 78 && sourceX >= 42 && sourceX <= 54) {
        color = [62, 45, 33];
      }
      if (neck && sourceY >= 27 && sourceY <= 58 && (sourceY - 27) % 6 === 0) {
        color = [214, 185, 139];
      }
      if (neck && sourceX >= 46 && sourceX <= 49 && sourceY >= 23 && sourceY <= 59) {
        color = [223, 209, 178];
      }
      if (headstock && (sourceX + sourceY + variant) % 11 === 0) {
        color = [218, 191, 144];
      }

      const pixel = row + 1 + x * 4;
      pixels[pixel] = color[0];
      pixels[pixel + 1] = color[1];
      pixels[pixel + 2] = color[2];
      pixels[pixel + 3] = 255;
    }
  }

  const header = Buffer.alloc(13);
  header.writeUInt32BE(PNG_WIDTH, 0);
  header.writeUInt32BE(PNG_HEIGHT, 4);
  header[8] = 8;
  header[9] = 6;
  return Buffer.concat([
    Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]),
    pngChunk("IHDR", header),
    pngChunk("IDAT", deflateSync(pixels)),
    pngChunk("IEND", Buffer.alloc(0)),
  ]);
};

const pngFixtures = Array.from({ length: 8 }, (_, index) => makeGuitarPng(index));

const PRODUCT_CASES = {
  "gallery-aurora": { name: "Gallery Aurora", count: 8, cover: 2 },
  "gallery-empty": { name: "Gallery Empty", count: 0, cover: null },
  "gallery-single": { name: "Gallery Solo", count: 1, cover: 0 },
};

const photoId = (index) =>
  `asset:00000000-0000-4000-8000-${String(index + 1).padStart(12, "0")}`;
const photoUrl = (code, index) => `https://images.gallery.invalid/${code}-${index + 1}.png`;

const makeProduct = (code) => {
  const scenario = PRODUCT_CASES[code];
  const photos = Array.from({ length: scenario.count }, (_, index) => ({
    id: photoId(index),
    url: photoUrl(code, index),
    alt_text: `${scenario.name}, vista ${index + 1}`,
  }));
  const cover = scenario.cover === null ? null : photos[scenario.cover];
  return {
    code,
    model: scenario.name,
    brand: "Taller de Prueba",
    description: "Guitarra de prueba para la galería pública.",
    sale_price: 325000,
    liquidation_price: null,
    stock: 1,
    image_link: cover?.url ?? null,
    wood_type: "Arce",
    color: "Miel",
    fret_count: 22,
    gallery: { photos, cover_id: cover?.id ?? null },
  };
};

const buildBrowserBundle = async () => {
  if (!browserBundlePromise) {
    const previousApiBaseUrl = process.env.VITE_API_BASE_URL;
    process.env.VITE_API_BASE_URL = API_BASE_URL;
    browserBundlePromise = build({
      configFile: false,
      envFile: false,
      root: ROOT,
      cacheDir: path.join(process.env.TEMP ?? process.env.TMP ?? ".", "guitar-gallery-vite-cache"),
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
          name: "GalleryFixture",
          formats: ["iife"],
          fileName: () => "guitar-gallery-app.js",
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

const htmlFor = ({ script, styles }) => `<!doctype html>
<html lang="es-CL">
  <head>
    <meta charset="UTF-8">
    <meta name="viewport" content="width=device-width, initial-scale=1.0">
    <link rel="icon" href="data:,">
    <title>Fixture: gallery</title>
    <style>${styles}</style>
  </head>
  <body><div id="root"></div><script src="/guitar-gallery-app.js"></script></body>
</html>`;

const apiJson = (payload, status = 200) => ({
  status,
  contentType: "application/json",
  body: JSON.stringify(payload),
});

test(
  "la ficha pública usa la galería real y el visor conserva foco y límites responsivos",
  { skip: !PLAYWRIGHT_MODULE || !EDGE_PATH, timeout: 120000 },
  async () => {
    const { chromium } = require(PLAYWRIGHT_MODULE);
    const assets = await buildBrowserBundle();
    const html = htmlFor(assets);
    const browser = await chromium.launch({ headless: true, executablePath: EDGE_PATH });
    const context = await browser.newContext({ viewport: { width: 1360, height: 960 } });
    const rejectedRequests = [];
    const apiCalls = [];
    const imageRequests = [];
    const pageErrors = [];
    const requestLog = [];
    const imageUrls = new Set(
      Object.entries(PRODUCT_CASES).flatMap(([code, scenario]) =>
        Array.from({ length: scenario.count }, (_, index) => photoUrl(code, index))
      )
    );

    await fs.mkdir(CAPTURE_DIR, { recursive: true });
    await context.route("**/*", async (route) => {
      const request = route.request();
      const url = new URL(request.url());
      const method = request.method();
      requestLog.push(`${method} ${url.origin}${url.pathname}${url.search}`);

      if (isBlockedIconCatalog(`${method} ${url.origin}${url.pathname}`)) {
        await route.abort();
        return;
      }

      if (url.origin === OFFLINE_ORIGIN && url.pathname === "/guitar-gallery-app.js" && method === "GET") {
        await route.fulfill({ status: 200, contentType: "text/javascript", body: assets.script });
        return;
      }
      if (url.origin === OFFLINE_ORIGIN && request.isNavigationRequest()) {
        await route.fulfill({ status: 200, contentType: "text/html", body: html });
        return;
      }
      if (url.origin === API_BASE_URL) {
        apiCalls.push(`${method} ${url.pathname}${url.search}`);
        if (method === "GET" && url.pathname === "/api/v1/auth/session") {
          await route.fulfill(apiJson({ error: { code: "unauthenticated" } }, 401));
          return;
        }
        const detailMatch = url.pathname.match(/^\/api\/v1\/catalog\/guitars\/(gallery-[a-z]+)$/u);
        if (method === "GET" && detailMatch && PRODUCT_CASES[detailMatch[1]]) {
          await route.fulfill(apiJson(makeProduct(detailMatch[1])));
          return;
        }
        const reviewMatch = url.pathname.match(/^\/api\/v1\/catalog\/guitars\/(gallery-[a-z]+)\/reviews$/u);
        if (
          method === "GET" &&
          reviewMatch &&
          PRODUCT_CASES[reviewMatch[1]] &&
          url.search === "?page=1&page_size=6"
        ) {
          await route.fulfill(
            apiJson({ items: [], page: 1, page_size: 6, total: 0, average_rating: 0 })
          );
          return;
        }
        rejectedRequests.push(`${method} ${url.pathname}${url.search}`);
        await route.abort();
        return;
      }
      if (imageUrls.has(url.href) && method === "GET") {
        imageRequests.push(url.href);
        if (url.pathname === "/gallery-aurora-8.png") {
          await route.fulfill({ status: 502, contentType: "image/png", body: "broken image fixture" });
          return;
        }
        const imageIndex = Number(url.pathname.match(/-(\d+)\.png$/u)?.[1]) - 1;
        await route.fulfill({ status: 200, contentType: "image/png", body: pngFixtures[imageIndex] });
        return;
      }

      rejectedRequests.push(`${method} ${url.origin}${url.pathname}${url.search}`);
      await route.abort();
    });

    const openDetail = async (code, viewport = { width: 1360, height: 960 }) => {
      const page = await context.newPage();
      page.setDefaultTimeout(8000);
      page.on("pageerror", (error) => pageErrors.push(error.message));
      await page.setViewportSize(viewport);
      await page.goto(`${OFFLINE_ORIGIN}/guitars/${code}`, { waitUntil: "domcontentloaded" });
      try {
        await page.getByRole("heading", { name: PRODUCT_CASES[code].name, exact: true }).waitFor();
      } catch (error) {
        const pageState = await page.evaluate(() => ({
          body: document.body.innerText,
          root: document.querySelector("#root")?.innerHTML.slice(0, 1200) ?? "",
          scripts: [...document.scripts].map((script) => script.src),
        }));
        throw new Error(
          `${error.message}\nRequests: ${requestLog.join(", ")}\nAPI calls: ${apiCalls.join(", ")}\nRejected: ${rejectedRequests.join(", ")}\nPage errors: ${pageErrors.join(" | ")}\nPage state: ${JSON.stringify(pageState)}`
        );
      }
      return page;
    };

    try {
      const page = await openDetail("gallery-aurora");
      const gallery = page.getByRole("region", { name: "Fotos de Gallery Aurora" });

      assert.equal(await gallery.count(), 1, "the real product detail must expose a named photo region");
      const selectedCover = gallery.getByRole("button", { name: "Ver foto 3 de 8" });
      assert.equal(await selectedCover.getAttribute("aria-pressed"), "true");
      assert.equal(
        await gallery.getByRole("button", { name: "Ampliar foto 3 de Gallery Aurora" }).locator("img").getAttribute("src"),
        photoUrl("gallery-aurora", 2)
      );
      const coverDimensions = await gallery
        .getByRole("button", { name: "Ampliar foto 3 de Gallery Aurora" })
        .locator("img")
        .evaluate(async (image) => {
          await image.decode();
          return { width: image.naturalWidth, height: image.naturalHeight };
        });
      assert.deepEqual(coverDimensions, { width: PNG_WIDTH, height: PNG_HEIGHT });

      const originalTrigger = gallery.getByRole("button", { name: "Ampliar foto 3 de Gallery Aurora" });
      const originalTriggerHandle = await originalTrigger.elementHandle();
      await gallery.getByRole("button", { name: "Ver foto 2 de 8" }).click();
      assert.equal(
        await gallery.getByRole("button", { name: "Ampliar foto 2 de Gallery Aurora" }).locator("img").getAttribute("src"),
        photoUrl("gallery-aurora", 1)
      );
      await gallery.getByRole("button", { name: "Ampliar foto 2 de Gallery Aurora" }).click();
      const viewer = page.getByRole("dialog", { name: "Fotos de Gallery Aurora" });
      assert.equal(await viewer.getByText("Foto 2 de 8", { exact: true }).count(), 1);

      const closeButton = viewer.getByRole("button", { name: "Cerrar visor de fotos" });
      await closeButton.focus();
      await page.keyboard.press("Tab");
      assert.equal(await viewer.evaluate((element) => element.contains(document.activeElement)), true);
      await page.keyboard.press("Shift+Tab");
      assert.equal(await viewer.evaluate((element) => element.contains(document.activeElement)), true);

      const inputHandle = await viewer.evaluateHandle((element) => {
        const input = document.createElement("input");
        input.dataset.galleryFixtureInput = "true";
        element.append(input);
        input.focus();
        return input;
      });
      await page.keyboard.press("ArrowRight");
      assert.equal(await viewer.getByText("Foto 2 de 8", { exact: true }).count(), 1);
      await inputHandle.evaluate((element) => element.remove());
      await closeButton.focus();

      await page.keyboard.press("ArrowRight");
      assert.equal(await viewer.getByText("Foto 3 de 8", { exact: true }).count(), 1);
      await page.keyboard.press("Control+ArrowRight");
      assert.equal(await viewer.getByText("Foto 3 de 8", { exact: true }).count(), 1);

      await viewer.getByRole("button", { name: "Foto anterior" }).click();
      assert.equal(await viewer.getByText("Foto 2 de 8", { exact: true }).count(), 1);
      await viewer.getByRole("button", { name: "Foto anterior" }).click();
      assert.equal(await viewer.getByText("Foto 1 de 8", { exact: true }).count(), 1);
      assert.equal(
        await viewer.getByRole("button", { name: "Foto anterior" }).getAttribute("aria-disabled"),
        "true"
      );

      const viewerFrame = viewer.locator("[data-gallery-viewer-frame]");
      await viewerFrame.dispatchEvent("pointerdown", {
        pointerId: 41,
        pointerType: "touch",
        isPrimary: true,
        clientX: 300,
        clientY: 100,
      });
      await viewerFrame.dispatchEvent("pointerup", {
        pointerId: 41,
        pointerType: "touch",
        isPrimary: true,
        clientX: 220,
        clientY: 101,
      });
      assert.equal(await viewer.getByText("Foto 2 de 8", { exact: true }).count(), 1);

      await viewerFrame.dispatchEvent("pointerdown", {
        pointerId: 43,
        pointerType: "touch",
        isPrimary: true,
        clientX: 300,
        clientY: 100,
      });
      await viewerFrame.dispatchEvent("pointercancel", {
        pointerId: 43,
        pointerType: "touch",
        isPrimary: true,
        clientX: 280,
        clientY: 100,
      });
      await viewerFrame.dispatchEvent("pointerup", {
        pointerId: 43,
        pointerType: "touch",
        isPrimary: true,
        clientX: 220,
        clientY: 101,
      });
      assert.equal(await viewer.getByText("Foto 2 de 8", { exact: true }).count(), 1);

      await viewerFrame.dispatchEvent("pointerdown", {
        pointerId: 44,
        pointerType: "touch",
        isPrimary: true,
        clientX: 300,
        clientY: 100,
      });
      await viewerFrame.dispatchEvent("pointerup", {
        pointerId: 44,
        pointerType: "touch",
        isPrimary: true,
        clientX: 290,
        clientY: 175,
      });
      assert.equal(await viewer.getByText("Foto 2 de 8", { exact: true }).count(), 1);

      await viewerFrame.dispatchEvent("pointerdown", {
        pointerId: 45,
        pointerType: "touch",
        isPrimary: true,
        clientX: 300,
        clientY: 100,
      });
      await viewerFrame.dispatchEvent("pointerdown", {
        pointerId: 46,
        pointerType: "touch",
        isPrimary: false,
        clientX: 295,
        clientY: 100,
      });
      await viewerFrame.dispatchEvent("pointerup", {
        pointerId: 45,
        pointerType: "touch",
        isPrimary: true,
        clientX: 220,
        clientY: 101,
      });
      assert.equal(await viewer.getByText("Foto 2 de 8", { exact: true }).count(), 1);
      await viewer.getByRole("button", { name: "Foto anterior" }).click();
      assert.equal(await viewer.getByText("Foto 1 de 8", { exact: true }).count(), 1);
      assert.equal(
        await originalTriggerHandle.evaluate((element) => document.contains(element)),
        true,
        "changing the index must not remount the enlarger trigger"
      );

      await page.keyboard.press("Escape");
      assert.equal(await viewer.count(), 0, "Escape closes the shared Dialog");
      assert.equal(
        await originalTriggerHandle.evaluate((element) => element === document.activeElement),
        true,
        "closing restores focus to the same trigger after its accessible name changes"
      );
      assert.equal(
        await gallery.getByRole("button", { name: "Ampliar foto 1 de Gallery Aurora" }).count(),
        1
      );

      const inlineFrame = gallery.locator("[data-gallery-frame] button");
      await inlineFrame.dispatchEvent("pointerdown", {
        pointerId: 50,
        pointerType: "touch",
        isPrimary: true,
        clientX: 300,
        clientY: 100,
      });
      await inlineFrame.dispatchEvent("pointerup", {
        pointerId: 50,
        pointerType: "touch",
        isPrimary: true,
        clientX: 220,
        clientY: 101,
      });
      await inlineFrame.dispatchEvent("click", { detail: 1, button: 0 });
      assert.equal(await gallery.getByRole("dialog", { name: "Fotos de Gallery Aurora" }).count(), 0);
      assert.equal(await gallery.getByRole("button", { name: "Ver foto 2 de 8" }).getAttribute("aria-pressed"), "true");

      await inlineFrame.dispatchEvent("pointerdown", {
        pointerId: 51,
        pointerType: "touch",
        isPrimary: true,
        clientX: 300,
        clientY: 100,
      });
      await inlineFrame.dispatchEvent("pointerup", {
        pointerId: 51,
        pointerType: "touch",
        isPrimary: true,
        clientX: 290,
        clientY: 175,
      });
      assert.equal(await gallery.getByRole("button", { name: "Ver foto 2 de 8" }).getAttribute("aria-pressed"), "true");

      await inlineFrame.dispatchEvent("pointerdown", {
        pointerId: 52,
        pointerType: "touch",
        isPrimary: true,
        clientX: 300,
        clientY: 100,
      });
      await inlineFrame.dispatchEvent("pointercancel", {
        pointerId: 52,
        pointerType: "touch",
        isPrimary: true,
        clientX: 280,
        clientY: 100,
      });
      await inlineFrame.dispatchEvent("pointerup", {
        pointerId: 52,
        pointerType: "touch",
        isPrimary: true,
        clientX: 220,
        clientY: 101,
      });
      assert.equal(await gallery.getByRole("button", { name: "Ver foto 2 de 8" }).getAttribute("aria-pressed"), "true");

      await inlineFrame.dispatchEvent("pointerdown", {
        pointerId: 53,
        pointerType: "touch",
        isPrimary: true,
        clientX: 300,
        clientY: 100,
      });
      await inlineFrame.dispatchEvent("pointerdown", {
        pointerId: 54,
        pointerType: "touch",
        isPrimary: false,
        clientX: 295,
        clientY: 100,
      });
      await inlineFrame.dispatchEvent("pointerup", {
        pointerId: 53,
        pointerType: "touch",
        isPrimary: true,
        clientX: 220,
        clientY: 101,
      });
      assert.equal(await gallery.getByRole("button", { name: "Ver foto 2 de 8" }).getAttribute("aria-pressed"), "true");
      assert.equal(await gallery.getByRole("dialog", { name: "Fotos de Gallery Aurora" }).count(), 0);

      await inlineFrame.click();
      assert.equal(await gallery.getByRole("dialog", { name: "Fotos de Gallery Aurora" }).count(), 1);
      await page.keyboard.press("Escape");
      await inlineFrame.focus();
      await page.keyboard.press("Enter");
      assert.equal(await gallery.getByRole("dialog", { name: "Fotos de Gallery Aurora" }).count(), 1);
      assert.equal(await gallery.getByRole("dialog", { name: "Fotos de Gallery Aurora" }).getByText("Foto 2 de 8", { exact: true }).count(), 1);
      await page.keyboard.press("Escape");

      const frame = gallery.locator("[data-gallery-frame]");
      const frameHeightBeforeBrokenPhoto = await frame.evaluate((element) => element.getBoundingClientRect().height);
      await gallery.getByRole("button", { name: "Ver foto 8 de 8" }).click();
      await gallery.getByRole("img", { name: "Gallery Aurora, vista 8" }).waitFor();
      const frameHeightAfterBrokenPhoto = await frame.evaluate((element) => element.getBoundingClientRect().height);
      assert.ok(Math.abs(frameHeightBeforeBrokenPhoto - frameHeightAfterBrokenPhoto) <= 1);
      await gallery.getByRole("button", { name: "Ver foto 7 de 8" }).click();

      const responsiveWidths = [320, 390, 768, 1360, 1920];
      for (const width of responsiveWidths) {
        await page.setViewportSize({ width, height: 844 });
        const layout = await page.evaluate(() => ({
          clientWidth: document.documentElement.clientWidth,
          scrollWidth: document.documentElement.scrollWidth,
          fit: getComputedStyle(document.querySelector("[data-gallery-frame] img") ?? document.querySelector("[data-gallery-frame] [role=img]")).objectFit,
          frameHeight: document.querySelector("[data-gallery-frame]").getBoundingClientRect().height,
          frameWidth: document.querySelector("[data-gallery-frame]").getBoundingClientRect().width,
          image: (() => {
            const image = document.querySelector("[data-gallery-frame] img");
            const bounds = image.getBoundingClientRect();
            return {
              width: bounds.width,
              height: bounds.height,
              naturalWidth: image.naturalWidth,
              naturalHeight: image.naturalHeight,
            };
          })(),
        }));
        assert.ok(layout.scrollWidth <= layout.clientWidth, `no horizontal overflow at ${width}px`);
        assert.equal(layout.fit, "contain", `the main image remains contained at ${width}px`);
        assert.ok(layout.frameHeight >= 256, `the gallery frame remains measurable at ${width}px`);
        assert.ok(layout.image.width <= layout.frameWidth && layout.image.height <= layout.frameHeight);
        assert.ok(layout.image.naturalWidth < layout.image.naturalHeight, "fixture art is non-square");
      }

      await page.setViewportSize({ width: 390, height: 360 });
      await gallery.getByRole("button", { name: "Ampliar foto 7 de Gallery Aurora" }).click();
      const smallViewer = page.getByRole("dialog", { name: "Fotos de Gallery Aurora" });
      const smallLayout = await smallViewer.evaluate((dialog) => {
        const rect = (element) => {
          const box = element.getBoundingClientRect();
          return { top: box.top, bottom: box.bottom, width: box.width, height: box.height };
        };
        return {
          clientWidth: document.documentElement.clientWidth,
          scrollWidth: document.documentElement.scrollWidth,
          viewportHeight: document.documentElement.clientHeight,
          dialog: rect(dialog),
          heading: rect(dialog.querySelector("h2")),
          controls: rect(dialog.querySelector("[data-gallery-controls]")),
          frame: rect(dialog.querySelector("[data-gallery-viewer-frame]")),
          image: (() => {
            const image = dialog.querySelector("[data-gallery-viewer-frame] img");
            const bounds = image.getBoundingClientRect();
            return {
              width: bounds.width,
              height: bounds.height,
              naturalWidth: image.naturalWidth,
              naturalHeight: image.naturalHeight,
              fit: getComputedStyle(image).objectFit,
            };
          })(),
        };
      });
      assert.ok(smallLayout.dialog.top >= 0 && smallLayout.dialog.bottom <= 360);
      assert.equal(smallLayout.clientWidth, 390);
      assert.ok(
        smallLayout.scrollWidth <= smallLayout.clientWidth,
        `the 390x360 viewer has no document overflow: ${smallLayout.scrollWidth} > ${smallLayout.clientWidth}`
      );
      assert.ok(smallLayout.heading.bottom <= 360, "the viewer title stays visible in a short viewport");
      assert.ok(smallLayout.controls.bottom <= 360, "the viewer controls stay visible in a short viewport");
      assert.ok(smallLayout.frame.height > 0, "the image frame gets the remaining short-viewport space");
      assert.ok(smallLayout.image.width <= smallLayout.frame.width && smallLayout.image.height <= smallLayout.frame.height);
      assert.equal(smallLayout.image.fit, "contain");
      assert.ok(smallLayout.image.naturalWidth < smallLayout.image.naturalHeight, "viewer renders non-square fixture art");
      await page.waitForFunction(() => {
        const overlay = document.querySelector("[data-dialog-overlay]");
        return overlay && overlay.getAnimations({ subtree: true }).every((animation) => animation.playState === "finished");
      });
      await page.screenshot({ path: path.join(CAPTURE_DIR, "viewer-390x360.png"), fullPage: false });
      await page.keyboard.press("Escape");

      await page.setViewportSize({ width: 390, height: 844 });
      await page.screenshot({ path: path.join(CAPTURE_DIR, "gallery-phone-390x844.png"), fullPage: true });
      await page.setViewportSize({ width: 1360, height: 960 });
      await page.screenshot({ path: path.join(CAPTURE_DIR, "gallery-desktop-1360x960.png"), fullPage: true });

      await page.setViewportSize({ width: 390, height: 844 });
      await page.addStyleTag({ content: ":root { font-size: 200% !important; }" });
      const enlargedTextLayout = await page.evaluate(() => ({
        clientWidth: document.documentElement.clientWidth,
        scrollWidth: document.documentElement.scrollWidth,
        buttonHeight: document.querySelector("[data-gallery-frame] button").getBoundingClientRect().height,
      }));
      assert.ok(enlargedTextLayout.scrollWidth <= enlargedTextLayout.clientWidth, "200% text proxy has no horizontal overflow");
      assert.ok(enlargedTextLayout.buttonHeight >= 44, "gallery controls retain a 44px target with enlarged text");
      await gallery.getByRole("button", { name: /Ampliar foto/u }).click();
      const enlargedViewer = page.getByRole("dialog", { name: "Fotos de Gallery Aurora" });
      const enlargedControls = await enlargedViewer.locator("[data-gallery-controls]").boundingBox();
      assert.ok(enlargedControls && enlargedControls.x >= 0 && enlargedControls.x + enlargedControls.width <= 390);
      await page.keyboard.press("Escape");

      const emptyPage = await openDetail("gallery-empty", { width: 320, height: 760 });
      const emptyGallery = emptyPage.getByRole("region", { name: "Fotos de Gallery Empty" });
      assert.equal(await emptyGallery.getByRole("img", { name: "Sin fotos disponibles" }).count(), 1);
      assert.equal(await emptyGallery.getByRole("button", { name: /Ampliar foto/u }).count(), 0);
      assert.equal(await emptyGallery.getByRole("button", { name: /Ver foto/u }).count(), 0);

      const singlePage = await openDetail("gallery-single", { width: 390, height: 760 });
      const singleGallery = singlePage.getByRole("region", { name: "Fotos de Gallery Solo" });
      await singleGallery.getByRole("button", { name: "Ampliar foto 1 de Gallery Solo" }).click();
      const singleViewer = singlePage.getByRole("dialog", { name: "Fotos de Gallery Solo" });
      assert.equal(await singleViewer.getByText("Foto 1 de 1", { exact: true }).count(), 1);
      assert.equal(await singleViewer.getByRole("button", { name: "Foto anterior" }).count(), 0);
      assert.equal(await singleViewer.getByRole("button", { name: "Foto siguiente" }).count(), 0);
      await singlePage.keyboard.press("Escape");

      assert.ok(apiCalls.includes("GET /api/v1/auth/session"));
      assert.ok(apiCalls.includes("GET /api/v1/catalog/guitars/gallery-aurora"));
      assert.ok(apiCalls.includes("GET /api/v1/catalog/guitars/gallery-aurora/reviews?page=1&page_size=6"));
      assert.deepEqual(rejectedRequests, [], "the browser must not contact an unapproved route or origin");
      assert.ok(imageRequests.includes(photoUrl("gallery-aurora", 7)), "the broken image is served by the local interceptor");
    } finally {
      await context.close();
      await browser.close();
    }
  }
);
