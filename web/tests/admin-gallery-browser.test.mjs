import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { mkdir } from "node:fs/promises";
import test from "node:test";
import { fileURLToPath } from "node:url";
import os from "node:os";
import path from "node:path";
import react from "@vitejs/plugin-react-swc";
import { build } from "vite";

const ROOT = fileURLToPath(new URL("../", import.meta.url));
const API_BASE_URL = "https://admin-gallery-api.invalid";
const OFFLINE_ORIGIN = "https://admin-gallery.offline.test";
const CAPTURE_DIR = process.env.TEST_CAPTURE_DIR
  ? path.resolve(process.env.TEST_CAPTURE_DIR, "admin-gallery")
  : path.join(ROOT, "test-results", "admin-gallery");
const PLAYWRIGHT_MODULE = process.env.PLAYWRIGHT_MODULE_PATH;
const EDGE_PATH = process.env.EDGE_PATH;
const require = createRequire(import.meta.url);
let browserBundlePromise;

const REVISION_ID = "00000000-0000-4000-8000-000000000101";
const HISTORICAL_REVISION_ID = "00000000-0000-4000-8000-000000000303";
const GALLERY_CODE = "gallery-aurora";

const assetId = (number) => `00000000-0000-4000-8000-${String(number).padStart(12, "0")}`;

const assetDto = (number, revisionId = REVISION_ID) => ({
  id: assetId(number),
  revision_id: revisionId,
  mime_type: "image/png",
  byte_size: 2048,
  width: 640,
  height: 480,
  preview_path: `/api/v1/admin/catalog/media/${assetId(number)}`,
});

const adminGalleryDto = (coverNumber = 1, revisionId = REVISION_ID) => {
  const photos = [1, 2].map((number) => ({
    id: `asset:${assetId(number)}`,
    asset: assetDto(number, revisionId),
    image_link: null,
    alt_text: number === 1 ? "Frente de la guitarra" : "Detalle del puente",
  }));
  return { photos, cover_id: `asset:${assetId(coverNumber)}` };
};

const historicalPublishedGalleryDto = () => ({
  photos: [{
    id: `asset:${assetId(3)}`,
    asset: assetDto(3, HISTORICAL_REVISION_ID),
    image_link: null,
    alt_text: "Foto histórica publicada",
  }],
  cover_id: `asset:${assetId(3)}`,
});

const publicGalleryDto = () => ({
  photos: [1, 2].map((number) => ({
    id: `asset:${assetId(number)}`,
    url: `/api/v1/catalog/media/${assetId(number)}`,
    alt_text: number === 1 ? "Frente de la guitarra" : "Detalle del puente",
  })),
  cover_id: `asset:${assetId(1)}`,
});

const guitarData = (code = GALLERY_CODE) => ({
  code,
  model: "Gallery Aurora",
  brand: "Workshop",
  description: "Instrumento de prueba sin datos reales.",
  purchase_price: 150000,
  sale_price: 399990,
  liquidation_price: null,
  purchase_date: "2026-01-01",
  wood_type: "Maple",
  image_link: "/uploads/gallery-aurora.webp",
  color: "Sunburst",
  stock: 2,
  is_custom: false,
  is_active: true,
  fret_count: 22,
});

const guitarRevision = ({
  id = REVISION_ID,
  code = GALLERY_CODE,
  status = "open",
  version = 3,
  legacyGallerySchema = false,
} = {}) => {
  const revision = {
    id,
    resource_kind: "guitar",
    code,
    status,
    version,
    data: guitarData(code),
    baseline_data: guitarData(code),
    baseline_stock: 2,
    primary_asset: null,
    publication_result: status === "published"
      ? {
          revision_id: id,
          revision_version: version,
          resource_kind: "guitar",
          code,
          publication_state: "published",
          published_at: "2026-10-10T00:10:00Z",
        }
      : null,
    gallery_available: !legacyGallerySchema,
    gallery: legacyGallerySchema ? null : adminGalleryDto(1, id),
    baseline_gallery: legacyGallerySchema ? null : adminGalleryDto(1, id),
    created_at: "2026-10-10T00:00:00Z",
    updated_at: "2026-10-10T00:00:00Z",
  };
  if (legacyGallerySchema) {
    delete revision.gallery_available;
    delete revision.gallery;
    delete revision.baseline_gallery;
  }
  return revision;
};

const syntheticGalleryImage = (number) => {
  const body = number === 1 ? "#9d4d22" : "#31566a";
  const label = number === 1 ? "Frente · Sunburst" : "Puente · detalle";
  return `<svg xmlns="http://www.w3.org/2000/svg" width="720" height="480" viewBox="0 0 720 480" role="img" aria-label="Foto sintética de guitarra">
    <rect width="720" height="480" fill="#eee8de" />
    <path d="M390 72h38v186h-38z" fill="#76502e" />
    <path d="M386 66h46v20h-46z" rx="5" fill="#493a2b" />
    <path d="M390 90h38M390 112h38M390 134h38M390 156h38M390 178h38M390 200h38" stroke="#e7d8b9" stroke-width="2" />
    <path d="M404 232c-23-29-71-18-76 16-3 18 7 32 22 42-24 17-28 47-11 67 18 21 52 19 69-1 17 20 51 22 69 1 17-20 13-50-11-67 15-10 25-24 22-42-5-34-53-45-76-16z" fill="${body}" stroke="#54341f" stroke-width="6" />
    <circle cx="408" cy="286" r="24" fill="#eee8de" stroke="#54341f" stroke-width="6" />
    <rect x="373" y="323" width="70" height="12" rx="3" fill="#d7c8ab" />
    <path d="M404 72v235M410 72v235M416 72v235M422 72v235" stroke="#e6d5b5" stroke-width="1.5" />
    <rect x="42" y="390" width="636" height="50" rx="8" fill="#faf8f3" />
    <text x="64" y="422" fill="#171512" font-family="Arial, sans-serif" font-size="24" font-weight="700">${label}</text>
  </svg>`;
};

const buildBrowserBundle = async () => {
  if (!browserBundlePromise) {
    const previousApiBaseUrl = process.env.VITE_API_BASE_URL;
    process.env.VITE_API_BASE_URL = API_BASE_URL;
    browserBundlePromise = build({
      configFile: false,
      envFile: false,
      root: ROOT,
      cacheDir: path.join(os.tmpdir(), "admin-gallery-gallery-vite-cache"),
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
          name: "AdminGalleryFixture",
          formats: ["iife"],
          fileName: () => "admin-gallery-admin-gallery.js",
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

const installGalleryApi = ({
  apiBaseUrl,
  revisionId,
  code,
  revision,
  publicGallery,
  capabilityAvailable = false,
  userId = 701,
  userRole = "admin",
  pixelLimitFileName = "",
}) => {
  const objectUrls = { created: [], revoked: [] };
  const nativeCreateObjectURL = URL.createObjectURL.bind(URL);
  const nativeRevokeObjectURL = URL.revokeObjectURL.bind(URL);
  URL.createObjectURL = (value) => {
    const url = nativeCreateObjectURL(value);
    objectUrls.created.push(url);
    return url;
  };
  URL.revokeObjectURL = (url) => {
    objectUrls.revoked.push(url);
    nativeRevokeObjectURL(url);
  };
  window.__galleryObjectUrls = objectUrls;
  if (pixelLimitFileName && typeof window.createImageBitmap === "function") {
    const decodeImage = window.createImageBitmap.bind(window);
    window.createImageBitmap = async (file, ...options) => {
      if (file?.name === pixelLimitFileName) {
        return { width: 5000, height: 5000, close() {} };
      }
      return decodeImage(file, ...options);
    };
  }
  const storageKey = "admin-gallery-gallery-fixture-state";
  let storedState = null;
  try {
    storedState = JSON.parse(sessionStorage.getItem(storageKey) ?? "null");
  } catch {
    storedState = null;
  }
  const revisions = storedState?.revisions ?? { [revisionId]: structuredClone(revision) };
  const state = {
    revisions,
    revision: revisions[revisionId] ?? structuredClone(revision),
    liveData: structuredClone((revisions[revisionId] ?? revision).baseline_data ?? revision.data),
    capabilities: {
      available: capabilityAvailable,
      provider: capabilityAvailable ? "offline-fixture" : null,
      reason: capabilityAvailable ? "available" : "configuration_missing",
      max_bytes: 5_242_880,
      max_pixels: 16_000_000,
      allowed_mime_types: ["image/jpeg", "image/png", "image/webp"],
    },
    publicGallery: structuredClone(storedState?.publicGallery ?? publicGallery),
    uploadedAssets: storedState?.uploadedAssets ?? [],
    uploadCalls: storedState?.uploadCalls ?? [],
    liveGallery: null,
    calls: [],
    requests: [],
    rejected: [],
    lastSave: storedState?.lastSave ?? null,
    lastRebase: null,
    rebaseAttempts: [],
    delayedSave: null,
    forceConflict: false,
    rebaseFailuresRemaining: 0,
    uploadFailureAt: 0,
    nextConflictLiveGallery: null,
    nextConflictRevisionGallery: null,
    pauseNextUpload: false,
    releasePendingUpload: null,
    pauseNextLogout: false,
    logoutRequested: false,
    releasePendingLogout: null,
  };

  const persist = () => {
    try {
      sessionStorage.setItem(storageKey, JSON.stringify({
        revisions: state.revisions,
        publicGallery: state.publicGallery,
        uploadedAssets: state.uploadedAssets,
        uploadCalls: state.uploadCalls,
        lastSave: state.lastSave,
      }));
    } catch {
    }
  };

  const storeRevision = (nextRevision) => {
    state.revision = nextRevision;
    state.revisions[nextRevision.id] = nextRevision;
    if (window.__galleryMock) {
      window.__galleryMock.revisions[nextRevision.id] = nextRevision;
    }
    persist();
  };

  const json = (payload, status = 200) =>
    new Response(JSON.stringify(payload), {
      status,
      headers: { "Content-Type": "application/json" },
    });

  const galleryReadFromWrite = (write) => ({
    photos: write.photos.map((photo) => {
      const existing = [
        ...(state.revision.gallery?.photos ?? []),
        ...(state.revision.baseline_gallery?.photos ?? []),
        ...(state.liveGallery?.photos ?? []),
      ].find((candidate) => candidate.id === photo.id);
      const uploaded = state.uploadedAssets.find((asset) => asset.id === photo.asset_id);
      if (existing && (existing.asset?.id ?? null) === photo.asset_id) {
        return { ...existing, alt_text: photo.alt_text };
      }
      if (!uploaded || photo.id !== `asset:${uploaded.id}`) {
        throw new Error("The offline gallery fixture only accepts its seeded assets.");
      }
      return {
        id: photo.id,
        asset: uploaded,
        image_link: null,
        alt_text: photo.alt_text,
      };
    }),
    cover_id: write.cover_id,
  });

  window.__galleryMock = {
    revisions: state.revisions,
    lastSave: state.lastSave,
    lastRebase: null,
    rebaseAttempts: state.rebaseAttempts,
    publicGallery: state.publicGallery,
    requests: state.requests,
    rejected: state.rejected,
    uploadCalls: state.uploadCalls,
    setCapabilities(available) {
      state.capabilities = {
        ...state.capabilities,
        available,
        provider: available ? "offline-fixture" : null,
        reason: available ? "available" : "configuration_missing",
      };
    },
    resolveDelayed() {
      state.delayedSave?.();
    },
    setConflictMode(enabled) {
      state.forceConflict = Boolean(enabled);
    },
    setNextConflictLiveGallery(gallery) {
      state.nextConflictLiveGallery = structuredClone(gallery);
    },
    setNextConflictRevisionGallery({ gallery, baselineGallery }) {
      state.nextConflictRevisionGallery = {
        gallery: structuredClone(gallery),
        baselineGallery: structuredClone(baselineGallery),
      };
    },
    setUploadFailureAt(callNumber) {
      state.uploadFailureAt = Number.isSafeInteger(callNumber) ? callNumber : 0;
    },
    pauseNextUpload() {
      state.pauseNextUpload = true;
    },
    uploadPaused() {
      return state.releasePendingUpload !== null;
    },
    releaseUpload() {
      state.releasePendingUpload?.();
    },
    pauseNextLogout() {
      state.pauseNextLogout = true;
    },
    logoutRequested() {
      return state.logoutRequested;
    },
    releaseLogout() {
      state.releasePendingLogout?.();
    },
    failNextRebase() {
      state.rebaseFailuresRemaining += 1;
    },
    addRevision(nextRevision) {
      state.revisions[nextRevision.id] = structuredClone(nextRevision);
      persist();
    },
  };

  window.fetch = async (request, options = {}) => {
    const url = new URL(typeof request === "string" ? request : request.url);
    const method = String(options.method ?? "GET").toUpperCase();
    if (url.origin !== apiBaseUrl) {
      state.rejected.push(`${method} ${url.origin}${url.pathname}`);
      throw new Error(`Blocked non-memory fetch to ${url.origin}`);
    }
    const requestBody = options.body;
    const body = typeof requestBody === "string" ? JSON.parse(requestBody) : null;
    const file = typeof File !== "undefined" && requestBody instanceof File
      ? { name: requestBody.name, type: requestBody.type, size: requestBody.size }
      : null;
    const call = { path: url.pathname, method, search: url.search, body, file };
    state.calls.push(call);
    state.requests.push(call);

    if (url.pathname === "/api/v1/auth/session" && method === "GET") {
      return json({
        user: { id: userId, first_name: "Taller", last_name: "Fixture", role: userRole },
        csrf_token: "admin-gallery-offline-csrf",
      });
    }
    if (url.pathname === "/api/v1/auth/session" && method === "DELETE") {
      state.logoutRequested = true;
      if (state.pauseNextLogout) {
        state.pauseNextLogout = false;
        return new Promise((resolve) => {
          state.releasePendingLogout = () => {
            state.releasePendingLogout = null;
            resolve(json({}));
          };
        });
      }
      return json({});
    }
    if (url.pathname === "/api/v1/wishlist" && method === "GET") {
      return json({ items: [], page: 1, page_size: 100, total: 0 });
    }
    if (url.pathname === "/api/v1/admin/catalog/media/capabilities" && method === "GET") {
      return json(state.capabilities);
    }
    const revisionPath = `/api/v1/admin/catalog/revisions/${revisionId}`;
    if (url.pathname === revisionPath && method === "GET") {
      return json(state.revision);
    }
    if (url.pathname === `${revisionPath}/image` && method === "POST") {
      const uploadCallNumber = state.uploadCalls.length + 1;
      state.uploadCalls.push({
        number: uploadCallNumber,
        ...file,
        expectedVersion: Number(url.searchParams.get("expected_version")),
      });
      if (state.uploadFailureAt === uploadCallNumber) {
        return json({ error: { code: "catalog_gallery_upload_failed", message: "Synthetic upload failure" } }, 503);
      }
      const asset = {
        id: `00000000-0000-4000-8000-${String(200 + uploadCallNumber).padStart(12, "0")}`,
        revision_id: revisionId,
        mime_type: "image/png",
        byte_size: 2048,
        width: 640,
        height: 480,
        preview_path: `/api/v1/admin/catalog/media/00000000-0000-4000-8000-${String(200 + uploadCallNumber).padStart(12, "0")}`,
      };
      if (state.pauseNextUpload) {
        state.pauseNextUpload = false;
        return new Promise((resolve) => {
          state.releasePendingUpload = () => {
            state.releasePendingUpload = null;
            state.uploadedAssets.push(asset);
            persist();
            resolve(json(asset));
          };
        });
      }
      state.uploadedAssets.push(asset);
      persist();
      return json(asset);
    }
    if (url.pathname === revisionPath && method === "PATCH") {
      if (state.forceConflict || body.expected_version !== state.revision.version) {
        state.forceConflict = false;
        const nextConflictRevisionGallery = state.nextConflictRevisionGallery;
        state.nextConflictRevisionGallery = null;
        if (nextConflictRevisionGallery) {
          state.revision = {
            ...state.revision,
            gallery: nextConflictRevisionGallery.gallery,
            baseline_gallery: nextConflictRevisionGallery.baselineGallery,
          };
        }
        if (body.expected_version === state.revision.version) {
          storeRevision({ ...state.revision, version: state.revision.version + 1 });
        }
        const currentLiveGallery = state.nextConflictLiveGallery;
        state.nextConflictLiveGallery = null;
        state.liveGallery = structuredClone(currentLiveGallery ?? state.revision.gallery);
        if (!currentLiveGallery && state.liveGallery?.photos?.length > 1) {
          state.liveGallery.cover_id = state.liveGallery.photos[1].id;
        }
        return json({ error: { code: "catalog_revision_stale", message: "Revision changed" } }, 409);
      }
      state.lastSave = { gallery: body.gallery ?? null, expectedVersion: body.expected_version, body };
      storeRevision({
        ...state.revision,
        data: body.data ? { ...state.revision.data, ...body.data } : state.revision.data,
        gallery: body.gallery ? galleryReadFromWrite(body.gallery) : state.revision.gallery,
        version: state.revision.version + 1,
        updated_at: "2026-10-10T00:01:00Z",
      });
      window.__galleryMock.lastSave = state.lastSave;
      persist();
      return json(state.revision);
    }
    if (url.pathname === `${revisionPath}/rebase` && method === "POST") {
      state.rebaseAttempts.push(body);
      if (state.rebaseFailuresRemaining > 0) {
        state.rebaseFailuresRemaining -= 1;
        storeRevision({ ...state.revision, version: state.revision.version + 1 });
        return json({ error: { code: "catalog_revision_stale", message: "Live catalog changed again" } }, 409);
      }
      state.lastRebase = body;
      window.__galleryMock.lastRebase = body;
      storeRevision({
        ...state.revision,
        data: body.resolved_data
          ? { ...state.revision.data, ...body.resolved_data }
          : state.revision.data,
        gallery: body.gallery ? galleryReadFromWrite(body.gallery) : state.revision.gallery,
        baseline_data: state.revision.baseline_data,
        baseline_gallery: state.revision.gallery_available === true
          ? state.liveGallery ?? state.revision.baseline_gallery
          : state.revision.baseline_gallery,
        version: state.revision.version + 1,
        updated_at: "2026-10-10T00:02:00Z",
      });
      return json(state.revision);
    }
    if (url.pathname === `/api/v1/admin/catalog/inventory/guitar/${code}` && method === "GET") {
      return json({
        resource_kind: "guitar",
        code,
        live_data: state.liveData,
        open_revision: state.revision,
        current_live_token: `admin-gallery-offline-live-token-v${state.revision.version}`,
        gallery_available: state.revision.gallery_available === true,
        live_gallery: state.revision.gallery_available === true
          ? state.liveGallery ?? state.revision.baseline_gallery
          : null,
      });
    }
    if (url.pathname === `/api/v1/catalog/guitars/${code}` && method === "GET") {
      return json({ gallery: state.publicGallery });
    }

    state.rejected.push(`${method} ${url.pathname}${url.search}`);
    throw new Error(`No memory route for ${method} ${url.pathname}`);
  };
};

const htmlFor = ({ script, styles }) => `<!doctype html>
<html lang="es-CL">
  <head><meta charset="UTF-8"><meta name="viewport" content="width=device-width, initial-scale=1.0"><link rel="icon" href="data:,"><title>Fixture: admin gallery</title><style>${styles}</style></head>
  <body><div id="root"></div><script src="/admin-gallery-app.js"></script></body>
</html>`;

const openEditor = async (t, {
  revision = guitarRevision(),
  capabilityAvailable = false,
  userId = 701,
  userRole = "admin",
  pixelLimitFileName = "",
  waitForEditor = true,
} = {}) => {
  const { chromium } = require(PLAYWRIGHT_MODULE);
  const assets = await buildBrowserBundle();
  const html = htmlFor(assets);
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
  const context = await browser.newContext({ serviceWorkers: "block" });
  const blockedRequests = [];
  const privatePreviewRequests = [];
  const webPrivatePreviewRequests = [];
  await context.route("**/*", async (route) => {
    const request = route.request();
    const url = new URL(request.url());
    if (
      url.origin === OFFLINE_ORIGIN &&
      url.pathname === "/admin-gallery-app.js" &&
      request.method() === "GET"
    ) {
      await route.fulfill({ status: 200, contentType: "text/javascript", body: assets.script });
      return;
    }
    const imageMatch = /^\/api\/v1\/admin\/catalog\/media\/(00000000-0000-4000-8000-\d{12})$/u.exec(url.pathname);
    const photoNumber = imageMatch ? Number(imageMatch[1].slice(-12)) : 0;
    if (
      imageMatch &&
      (photoNumber === 1 || photoNumber === 2 || photoNumber === 3 || (photoNumber >= 201 && photoNumber <= 260)) &&
      request.method() === "GET"
    ) {
      if (url.origin === API_BASE_URL) {
        privatePreviewRequests.push(`${request.method()} ${url.origin}${url.pathname}`);
      } else if (url.origin === OFFLINE_ORIGIN) {
        webPrivatePreviewRequests.push(`${request.method()} ${url.origin}${url.pathname}`);
        blockedRequests.push(`${request.method()} ${url.origin}${url.pathname}`);
        await route.abort();
        return;
      } else {
        blockedRequests.push(`${request.method()} ${url.origin}${url.pathname}`);
        await route.abort();
        return;
      }
      await route.fulfill({
        status: 200,
        contentType: "image/svg+xml",
        body: syntheticGalleryImage(photoNumber === 1 ? 1 : 2),
      });
      return;
    }
    if (url.origin === OFFLINE_ORIGIN && request.isNavigationRequest()) {
      await route.fulfill({ status: 200, contentType: "text/html", body: html });
      return;
    }
    blockedRequests.push(`${request.method()} ${url.origin}${url.pathname}`);
    await route.abort();
  });

  const page = await context.newPage();
  const runtimeErrors = [];
  page.on("pageerror", (error) => runtimeErrors.push(error.message));
  await page.setViewportSize({ width: 1360, height: 960 });
  await page.addInitScript(installGalleryApi, {
    apiBaseUrl: API_BASE_URL,
    revisionId: revision.id,
    code: revision.code,
    revision,
    publicGallery: publicGalleryDto(),
    capabilityAvailable,
    userId,
    userRole,
    pixelLimitFileName,
  });
  await page.goto(`${OFFLINE_ORIGIN}/admin/guitars/drafts/${revision.id}`, {
    waitUntil: "domcontentloaded",
  });
  if (waitForEditor) await page.locator("#catalog-editor-title").waitFor();
  t.after(async () => {
    await context.close();
    await browser.close();
  });
  return { page, context, blockedRequests, privatePreviewRequests, webPrivatePreviewRequests, runtimeErrors };
};

const createPngFile = async (page, name) => {
  const base64 = await page.evaluate(() => {
    const canvas = document.createElement("canvas");
    canvas.width = 640;
    canvas.height = 480;
    const context = canvas.getContext("2d");
    context.fillStyle = "#eee8de";
    context.fillRect(0, 0, canvas.width, canvas.height);
    context.fillStyle = "#9d4d22";
    context.fillRect(310, 110, 24, 190);
    context.beginPath();
    context.ellipse(322, 320, 70, 88, 0, 0, Math.PI * 2);
    context.fill();
    context.fillStyle = "#faf8f3";
    context.fillRect(30, 410, 580, 38);
    return canvas.toDataURL("image/png").split(",")[1];
  });
  return { name, mimeType: "image/png", buffer: Buffer.from(base64, "base64") };
};

const enterGallery = async (page) => {
  await page.getByRole("button", { name: /Galería/u }).click();
  await page.getByRole("heading", { name: "Galería de la guitarra" }).waitFor();
};

const decodePrivatePreviews = async (scope) => scope.locator("img[src*='/api/v1/admin/catalog/media/']").evaluateAll(
  async (images) => Promise.all(images.map(async (image) => {
    image.loading = "eager";
    const decoded = await image.decode().then(() => true, () => false);
    return { src: image.src, naturalWidth: image.naturalWidth, decoded };
  }))
);

test(
  "administra la galería real de una guitarra, guarda la portada y el orden sin publicar",
  { skip: !PLAYWRIGHT_MODULE || !EDGE_PATH, timeout: 120000 },
  async (t) => {
    const { page, blockedRequests, privatePreviewRequests, webPrivatePreviewRequests, runtimeErrors } = await openEditor(t);
    await enterGallery(page);
    await page.evaluate(async () => {
      const images = Array.from(document.querySelectorAll("img[loading='lazy']"));
      images.forEach((image) => { image.loading = "eager"; });
      await Promise.all(images.map((image) => image.decode().catch(() => undefined)));
    });
    const privatePreviewImages = await decodePrivatePreviews(page);
    assert.ok(privatePreviewImages.length >= 2, "the gallery step renders its private photos");
    assert.ok(
      privatePreviewImages.every((image) => image.src.startsWith(`${API_BASE_URL}/api/v1/admin/catalog/media/`) && image.decoded && image.naturalWidth > 0),
      `private gallery previews must decode from the configured API origin: ${JSON.stringify(privatePreviewImages)}`
    );
    assert.ok(privatePreviewRequests.length >= 2, "private preview bytes are served by the configured API origin");
    assert.deepEqual(webPrivatePreviewRequests, [], "private preview requests must never use the web origin");
    await mkdir(CAPTURE_DIR, { recursive: true });
    for (const width of [1920, 1360, 768, 390, 320]) {
      await page.setViewportSize({ width, height: 960 });
      const galleryLayout = await page.getByRole("heading", { name: "Galería de la guitarra" })
        .locator("xpath=ancestor::section[1]")
        .evaluate((element) => ({ width: element.clientWidth, scrollWidth: element.scrollWidth }));
      assert.ok(
        galleryLayout.scrollWidth <= galleryLayout.width + 1,
        `gallery content must not overflow at ${width}px (scroll ${galleryLayout.scrollWidth}, client ${galleryLayout.width})`
      );
      await page.screenshot({
        path: path.join(CAPTURE_DIR, `admin-gallery-${width}.png`),
        fullPage: true,
        animations: "disabled",
      });
    }
    await page.setViewportSize({ width: 1360, height: 960 });
    await page.getByRole("button", { name: "Usar foto 2 como portada" }).click();
    await page.getByRole("button", { name: "Mover foto 2 antes" }).click();
    await page.getByRole("button", { name: "Guardar borrador", exact: true }).click();
    await page.waitForFunction(() => window.__galleryMock.lastSave !== null);

    const saved = await page.evaluate(() => ({
      revision: window.__galleryMock.lastSave,
      publicGallery: window.__galleryMock.publicGallery,
    }));
    assert.equal(saved.revision.expectedVersion, 3);
    assert.equal(saved.revision.gallery.photos[0].id, saved.revision.gallery.cover_id);
    assert.equal(saved.revision.gallery.photos[0].id, `asset:${assetId(2)}`);
    assert.equal(saved.publicGallery.photos.length, 2);
    assert.equal(saved.publicGallery.cover_id, `asset:${assetId(1)}`);

    assert.ok(saved.revision.body.gallery.photos.length === 2);
    await page.reload({ waitUntil: "domcontentloaded" });
    try {
      await page.locator("#catalog-editor-title").waitFor({ timeout: 5000 });
    } catch (error) {
      const diagnostics = await page.evaluate(() => ({
        url: location.href,
        title: document.title,
        text: document.body.innerText,
        mock: window.__galleryMock ? {
          revision: window.__galleryMock.revisions["00000000-0000-4000-8000-000000000101"],
          rejected: window.__galleryMock.rejected,
          requests: window.__galleryMock.requests,
        } : null,
      }));
      throw new Error(`Editor did not reopen after reload: ${JSON.stringify({ diagnostics, runtimeErrors }, null, 2)}\n${error.message}`);
    }
    await enterGallery(page);
    await page.getByText("2 de 8", { exact: true }).waitFor();
    assert.equal(await page.getByRole("button", { name: "Usar foto 1 como portada" }).count(), 0);
    assert.equal(await page.getByLabel("Descripción de foto 1").inputValue(), "Detalle del puente");

    await page.getByRole("button", { name: /Revisión/u }).click();
    await page.getByRole("heading", { name: "Valores propuestos" }).waitFor();
    const summary = page.locator("#catalog-gallery-summary-title").locator("xpath=ancestor::section[1]");
    const summaryPreviewImages = await decodePrivatePreviews(summary);
    assert.ok(summaryPreviewImages.length >= 2, "the saved review summary renders private gallery photos");
    assert.ok(summaryPreviewImages.every((image) => (
      image.src.startsWith(`${API_BASE_URL}/api/v1/admin/catalog/media/`) && image.decoded && image.naturalWidth > 0
    )), `summary previews must decode from the configured API origin: ${JSON.stringify(summaryPreviewImages)}`);
    assert.ok(await page.getByText("Galería guardada en el borrador; pendiente de publicar.").isVisible());
    assert.ok(await page.getByRole("button", { name: "Editar galería" }).isVisible());
    for (const width of [1360, 390, 320]) {
      await page.setViewportSize({ width, height: 960 });
      await page.screenshot({
        path: path.join(CAPTURE_DIR, `admin-gallery-review-${width}.png`),
        fullPage: true,
        animations: "disabled",
      });
    }
    await page.setViewportSize({ width: 1360, height: 960 });

    const mock = await page.evaluate(() => ({ requests: window.__galleryMock.requests, rejected: window.__galleryMock.rejected }));
    const isExpectedIconifyBlock = (entry) => {
      if (!entry.startsWith("GET ")) return false;
      const blockedUrl = new URL(entry.slice(4));
      return (
        ["api.iconify.design", "api.unisvg.com", "api.simplesvg.com"].includes(blockedUrl.hostname) &&
        ["/mdi.json", "/material-symbols.json", "/mynaui.json"].includes(blockedUrl.pathname)
      );
    };
    const unexpectedRejectedRequests = mock.rejected.filter((entry) => !isExpectedIconifyBlock(entry));
    assert.deepEqual(unexpectedRejectedRequests, []);
    const unexpectedBlockedRequests = blockedRequests.filter(
      (entry) => {
        return !isExpectedIconifyBlock(entry);
      }
    );
    assert.deepEqual(unexpectedBlockedRequests, []);
  }
);

test(
  "mantiene la selección local sin subirla ni permitir guardado cuando el proveedor está desactivado",
  { skip: !PLAYWRIGHT_MODULE || !EDGE_PATH, timeout: 120000 },
  async (t) => {
    const { page } = await openEditor(t);
    await enterGallery(page);
    await page.getByText("La subida no está configurada.", { exact: false }).waitFor();
    await page.getByLabel("Añadir fotos").setInputFiles(await createPngFile(page, "local-preview.png"));
    await page.getByText("3 de 8", { exact: true }).waitFor();
    assert.equal(await page.getByRole("button", { name: "Subir fotos" }).isDisabled(), true);
    assert.equal(await page.getByRole("button", { name: "Guardar borrador", exact: true }).isDisabled(), true);
    assert.equal(await page.getByRole("button", { name: "Publicar", exact: true }).isDisabled(), true);
    await page.getByRole("button", { name: "Quitar fotos locales" }).click();
    await page.getByText("2 de 8", { exact: true }).waitFor();
    assert.deepEqual(await page.evaluate(() => window.__galleryMock.uploadCalls), []);
  }
);

test(
  "revoca la vista local al cerrar sesión y descarta la respuesta tardía de una subida",
  { skip: !PLAYWRIGHT_MODULE || !EDGE_PATH, timeout: 120000 },
  async (t) => {
    const { page } = await openEditor(t, { capabilityAvailable: true });
    await enterGallery(page);
    await page.evaluate(() => {
      window.__galleryMock.pauseNextUpload();
      window.__galleryMock.pauseNextLogout();
    });
    await page.getByLabel("Añadir fotos").setInputFiles(await createPngFile(page, "actor-transition.png"));
    await page.getByText("3 de 8", { exact: true }).waitFor();
    const objectUrlsBefore = await page.evaluate(() => window.__galleryObjectUrls);
    assert.ok(objectUrlsBefore.created.length >= 1, "the selected local preview has a browser object URL");
    const localPreviewUrl = objectUrlsBefore.created.at(-1);
    assert.match(localPreviewUrl, /^blob:/u);
    assert.equal(objectUrlsBefore.revoked.includes(localPreviewUrl), false);
    const localPreviewImage = page.locator("img[src^='blob:']").first();
    const localPreviewDimensions = await localPreviewImage.evaluate(async (image) => {
      await image.decode();
      return { src: image.src, naturalWidth: image.naturalWidth };
    });
    assert.equal(localPreviewDimensions.src, localPreviewUrl);
    assert.ok(localPreviewDimensions.naturalWidth > 0, "local blob previews decode without becoming API URLs");
    assert.equal(await page.getByText("Vista previa local · no subida", { exact: true }).count(), 1);

    await page.getByRole("button", { name: "Subir fotos" }).click();
    await page.waitForFunction(() => window.__galleryMock.uploadPaused());
    await page.getByRole("button", { name: "Cuenta de Taller" }).click();
    await page.getByRole("menuitem", { name: "Cerrar sesión" }).click();
    await page.waitForFunction(() => window.__galleryMock.logoutRequested());
    await page.waitForFunction(
      (previewUrl) => window.__galleryObjectUrls.revoked.filter((url) => url === previewUrl).length === 1,
      localPreviewUrl
    );
    assert.equal(await page.getByText("Vista previa local · no subida", { exact: true }).count(), 0);
    assert.equal(
      await page.evaluate((previewUrl) => window.__galleryObjectUrls.revoked.filter((url) => url === previewUrl).length, localPreviewUrl),
      1,
      "the local preview URL is revoked exactly once when the authenticated account scope changes"
    );
    assert.equal(await page.evaluate(() => window.__galleryMock.uploadPaused()), true);

    await page.evaluate(() => window.__galleryMock.releaseLogout());
    await page.waitForURL((url) => url.pathname === "/login");
    await page.evaluate(() => window.__galleryMock.releaseUpload());
    await page.waitForFunction(() => window.__galleryMock.uploadCalls.length === 1);
    await page.evaluate(async () => {
      await new Promise((resolve) => setTimeout(resolve, 0));
      await new Promise(requestAnimationFrame);
    });

    const outcome = await page.evaluate(() => ({
      requests: window.__galleryMock.requests,
      uploads: window.__galleryMock.uploadCalls,
      revision: window.__galleryMock.revisions["00000000-0000-4000-8000-000000000101"],
      lastSave: window.__galleryMock.lastSave,
    }));
    assert.equal(outcome.requests.filter((request) => request.path === "/api/v1/auth/session" && request.method === "DELETE").length, 1);
    assert.equal(outcome.requests.filter((request) => request.method === "PATCH").length, 0);
    assert.equal(outcome.uploads.length, 1);
    assert.equal(outcome.revision.gallery.photos.some((photo) => photo.id === `asset:${assetId(201)}`), false);
    assert.equal(outcome.lastSave, null);
  }
);

test(
  "rechaza cantidad, tipo, tamaño y dimensiones antes de aceptar fotos locales",
  { skip: !PLAYWRIGHT_MODULE || !EDGE_PATH, timeout: 120000 },
  async (t) => {
    const { page } = await openEditor(t, { pixelLimitFileName: "too-many-pixels.png" });
    await enterGallery(page);
    const fileInput = page.getByLabel("Añadir fotos");

    const seventh = await Promise.all(
      Array.from({ length: 7 }, (_, index) => createPngFile(page, `ninth-${index}.png`))
    );
    await fileInput.setInputFiles(seventh);
    await page.getByRole("alert").filter({ hasText: "La galería admite hasta 8 fotos." }).waitFor();
    assert.ok(await page.getByText("2 de 8", { exact: true }).isVisible());

    await fileInput.setInputFiles({ name: "notes.txt", mimeType: "text/plain", buffer: Buffer.from("not an image") });
    await page.getByRole("alert").filter({ hasText: "Elige imágenes JPEG, PNG o WebP" }).waitFor();
    assert.ok(await page.getByText("2 de 8", { exact: true }).isVisible());

    await fileInput.setInputFiles({
      name: "over-5-mib.png",
      mimeType: "image/png",
      buffer: Buffer.alloc(5_242_881, 0),
    });
    await page.getByRole("alert").filter({ hasText: "Elige imágenes JPEG, PNG o WebP" }).waitFor();
    assert.ok(await page.getByText("2 de 8", { exact: true }).isVisible());

    await fileInput.setInputFiles(await createPngFile(page, "too-many-pixels.png"));
    await page.getByRole("alert").filter({ hasText: "La imagen excede las dimensiones" }).waitFor();
    assert.ok(await page.getByText("2 de 8", { exact: true }).isVisible());
    assert.deepEqual(await page.evaluate(() => window.__galleryMock.uploadCalls), []);
  }
);

test(
  "reintenta solo la cola pendiente y conserva activos subidos sin duplicarlos",
  { skip: !PLAYWRIGHT_MODULE || !EDGE_PATH, timeout: 120000 },
  async (t) => {
    const { page } = await openEditor(t, { capabilityAvailable: true });
    await enterGallery(page);
    const files = await Promise.all([
      createPngFile(page, "upload-a.png"),
      createPngFile(page, "upload-b.png"),
      createPngFile(page, "upload-c.png"),
    ]);
    await page.evaluate(() => {
      window.__galleryMock.setUploadFailureAt(2);
      window.__galleryMock.pauseNextUpload();
    });
    await page.getByLabel("Añadir fotos").setInputFiles(files);
    await page.getByText("5 de 8", { exact: true }).waitFor();
    await page.getByRole("button", { name: "Subir fotos" }).click();
    await page.waitForFunction(() => window.__galleryMock.uploadPaused());
    assert.equal(await page.getByRole("button", { name: /Guardar borrador|Guardando/u }).isDisabled(), true);
    assert.equal(await page.getByRole("button", { name: "Publicar", exact: true }).isDisabled(), true);
    assert.equal(await page.getByRole("button", { name: "Descartar borrador" }).isDisabled(), true);
    assert.deepEqual(await page.evaluate(() => window.__galleryMock.requests.filter((request) => request.method === "PATCH")), []);
    await page.evaluate(() => window.__galleryMock.releaseUpload());
    await page.getByText(/Se cargó parte de la galería/u).waitFor();
    let uploadState = await page.evaluate(() => ({
      calls: window.__galleryMock.uploadCalls,
    }));
    assert.equal(uploadState.calls.length, 2, JSON.stringify(await page.evaluate(() => ({
      uploadCalls: window.__galleryMock.uploadCalls,
      requests: window.__galleryMock.requests,
      rejected: window.__galleryMock.rejected,
      bodyText: document.body.innerText,
      revision: window.__galleryMock.revisions["00000000-0000-4000-8000-000000000101"],
    })), null, 2));
    assert.deepEqual(uploadState.calls.map((call) => call.name), ["upload-a.png", "upload-b.png"]);
    assert.equal(await page.getByText("Subida al borrador · cambios sin guardar", { exact: true }).count(), 1);
    assert.equal(await page.getByText("Vista previa local · no subida", { exact: true }).count(), 2);

    await page.evaluate(() => window.__galleryMock.setUploadFailureAt(0));
    await page.getByRole("button", { name: "Subir fotos" }).click();
    await page.getByText("5 de 8", { exact: true }).waitFor();
    await page.getByRole("button", { name: "Guardar borrador", exact: true }).click();
    await page.waitForFunction(() => window.__galleryMock.lastSave !== null);
    uploadState = await page.evaluate(() => ({
      calls: window.__galleryMock.uploadCalls,
      save: window.__galleryMock.lastSave,
    }));
    assert.equal(uploadState.calls.length, 4);
    assert.deepEqual(uploadState.calls.map((call) => call.name), [
      "upload-a.png",
      "upload-b.png",
      "upload-b.png",
      "upload-c.png",
    ]);
    assert.equal(new Set(uploadState.save.gallery.photos.map((photo) => photo.id)).size, 5);
    assert.equal(uploadState.save.gallery.photos.filter((photo) => photo.id.endsWith("000000000201")).length, 1);
    assert.equal(uploadState.save.expectedVersion, 3);
  }
);

test(
  "retira la portada con reemplazo automático y permite guardar una galería vacía",
  { skip: !PLAYWRIGHT_MODULE || !EDGE_PATH, timeout: 120000 },
  async (t) => {
    const { page } = await openEditor(t);
    await enterGallery(page);
    await page.getByRole("button", { name: "Quitar foto 1" }).click();
    await page.getByText("1 de 8", { exact: true }).waitFor();
    assert.equal(await page.getByRole("button", { name: "Usar foto 1 como portada" }).count(), 0);
    await page.getByRole("button", { name: "Quitar foto 1" }).click();
    await page.getByText("Todavía no hay fotos en esta galería.").waitFor();
    await page.getByRole("button", { name: "Guardar borrador", exact: true }).click();
    await page.waitForFunction(() => window.__galleryMock.lastSave !== null);
    const saved = await page.evaluate(() => ({
      gallery: window.__galleryMock.lastSave.gallery,
      publicGallery: window.__galleryMock.publicGallery,
    }));
    assert.deepEqual(saved.gallery, { photos: [], cover_id: null });
    assert.equal(saved.publicGallery.photos.length, 2);
  }
);

test(
  "rebasa la galería publicada actual aunque su activo válido pertenezca a una revisión histórica",
  { skip: !PLAYWRIGHT_MODULE || !EDGE_PATH, timeout: 120000 },
  async (t) => {
    const { page } = await openEditor(t);
    await enterGallery(page);
    await page.evaluate((gallery) => window.__galleryMock.setNextConflictLiveGallery(gallery), historicalPublishedGalleryDto());
    await page.getByLabel("Descripción de foto 1").fill("Frente propuesta durante el conflicto");
    await page.evaluate(() => window.__galleryMock.setConflictMode(true));
    await page.getByRole("button", { name: "Guardar borrador", exact: true }).click();

    const dialog = page.locator("#catalog-conflict-dialog");
    await dialog.waitFor();
    await page.getByRole("button", { name: "Revisar conflicto" }).click();
    await dialog.getByRole("heading", { name: "Galería", exact: true }).waitFor();
    await dialog.getByRole("radio", { name: "Publicado actual", exact: true }).check();
    await dialog.getByRole("button", { name: "Rebasar valores y galería revisados" }).click();

    const reachedRebase = await page
      .waitForFunction(() => window.__galleryMock.rebaseAttempts.length === 1, null, { timeout: 5000 })
      .then(() => true, () => false);
    const outcome = await page.evaluate(() => ({
      attempts: window.__galleryMock.rebaseAttempts,
      alerts: Array.from(document.querySelectorAll('[role="alert"]'), (node) => node.textContent.trim()),
      currentVersion: window.__galleryMock.revisions["00000000-0000-4000-8000-000000000101"]?.version,
    }));
    assert.equal(
      reachedRebase,
      true,
      `the exact authoritative historical live gallery should reach rebase; observed ${JSON.stringify(outcome)}`
    );
    assert.deepEqual(outcome.attempts[0].gallery, {
      photos: [{
        id: `asset:${assetId(3)}`,
        asset_id: assetId(3),
        alt_text: "Foto histórica publicada",
      }],
      cover_id: `asset:${assetId(3)}`,
    });
    assert.equal(outcome.attempts[0].expected_version, 4);
    assert.equal(outcome.attempts[0].reviewed_live_token, "admin-gallery-offline-live-token-v4");
    await dialog.waitFor({ state: "detached" });
  }
);

test(
  "rechaza una propuesta histórica cuando el nuevo live y la baseline ya no acreditan su origen",
  { skip: !PLAYWRIGHT_MODULE || !EDGE_PATH, timeout: 120000 },
  async (t) => {
    const staleGallery = historicalPublishedGalleryDto();
    const currentGallery = adminGalleryDto(1, REVISION_ID);
    const staleRevision = guitarRevision();
    staleRevision.gallery = staleGallery;
    staleRevision.baseline_gallery = staleGallery;
    const { page } = await openEditor(t, { revision: staleRevision });
    await enterGallery(page);
    await page.getByLabel("Descripción de foto 1").fill("Propuesta histórica no vigente");
    await page.evaluate(({ gallery }) => {
      window.__galleryMock.setNextConflictLiveGallery(gallery);
      window.__galleryMock.setNextConflictRevisionGallery({
        gallery,
        baselineGallery: gallery,
      });
    }, { gallery: currentGallery });
    await page.evaluate(() => window.__galleryMock.setConflictMode(true));
    await page.getByRole("button", { name: "Guardar borrador", exact: true }).click();

    const dialog = page.locator("#catalog-conflict-dialog");
    await dialog.waitFor();
    await page.getByRole("button", { name: "Revisar conflicto" }).click();
    await dialog.getByRole("heading", { name: "Galería", exact: true }).waitFor();
    await dialog.getByRole("region", { name: "Mi propuesta" }).getByText("Propuesta histórica no vigente").waitFor();
    await dialog.getByRole("radio", { name: "Mi propuesta", exact: true }).check();
    await dialog.getByRole("button", { name: "Rebasar valores y galería revisados" }).click();
    await page.getByRole("alert")
      .filter({ hasText: "No se pudo completar la operación del catálogo." })
      .waitFor();

    const rejected = await page.evaluate(() => ({
      attempts: window.__galleryMock.rebaseAttempts,
      revision: window.__galleryMock.revisions["00000000-0000-4000-8000-000000000101"],
      alerts: Array.from(document.querySelectorAll('[role="alert"]'), (node) => node.textContent.trim()),
    }));
    assert.equal(rejected.attempts.length, 0);
    assert.equal(rejected.revision.gallery.photos[0].id, `asset:${assetId(1)}`);
    assert.equal(rejected.revision.baseline_gallery.photos[0].id, `asset:${assetId(1)}`);
    assert.ok(rejected.alerts.some((message) => message === "No se pudo completar la operación del catálogo."));
    assert.equal(await dialog.isVisible(), true);
  }
);

test(
  "revisa y rebasa el conflicto de galería completo, conserva la propuesta ante un segundo 409 y exige la nueva elección",
  { skip: !PLAYWRIGHT_MODULE || !EDGE_PATH, timeout: 120000 },
  async (t) => {
    const { page, privatePreviewRequests, webPrivatePreviewRequests } = await openEditor(t);
    await enterGallery(page);
    await page.getByRole("button", { name: "Usar foto 2 como portada" }).click();
    await page.evaluate(() => window.__galleryMock.setConflictMode(true));
    await page.getByRole("button", { name: "Guardar borrador", exact: true }).click();
    const dialog = page.locator("#catalog-conflict-dialog");
    await dialog.waitFor();
    await page.getByRole("button", { name: "Revisar conflicto" }).click();
    await page.getByRole("heading", { name: "Galería", exact: true }).waitFor();
    const rebaseButton = page.getByRole("button", { name: "Rebasar valores y galería revisados" });
    assert.equal(await rebaseButton.isDisabled(), true);

    const conflictPreviewImages = await decodePrivatePreviews(page.locator("#catalog-conflict-dialog"));
    assert.ok(conflictPreviewImages.length >= 8, "all conflict gallery projections render their private photos");
    assert.ok(conflictPreviewImages.every((image) => (
      image.src.startsWith(`${API_BASE_URL}/api/v1/admin/catalog/media/`) && image.decoded && image.naturalWidth > 0
    )), `conflict previews must decode from the configured API origin: ${JSON.stringify(conflictPreviewImages)}`);
    assert.ok(privatePreviewRequests.length >= 2, "conflict private preview bytes are served by the configured API origin");
    assert.deepEqual(webPrivatePreviewRequests, [], "conflict private previews must never use the web origin");
    await mkdir(CAPTURE_DIR, { recursive: true });
    for (const width of [1360, 390, 320]) {
      await page.setViewportSize({ width, height: 960 });
      if (width === 320) {
        await dialog.evaluate((element) => {
          element.scrollTop = Math.min(420, element.scrollHeight - element.clientHeight);
        });
      }
      await page.screenshot({
        path: path.join(CAPTURE_DIR, `admin-gallery-conflict-${width}.png`),
        fullPage: false,
        animations: "disabled",
      });
    }
    await page.setViewportSize({ width: 320, height: 960 });
    await dialog.evaluate(async (element) => {
      element.scrollTop = element.scrollHeight - element.clientHeight;
      await new Promise(requestAnimationFrame);
    });
    await page.screenshot({
      path: path.join(CAPTURE_DIR, "admin-gallery-conflict-320-lower.png"),
      fullPage: false,
      animations: "disabled",
    });
    const dialogLayout = await dialog.evaluate((element) => ({
      width: element.getBoundingClientRect().width,
      clientHeight: element.clientHeight,
      scrollHeight: element.scrollHeight,
      overflowY: getComputedStyle(element).overflowY,
    }));
    assert.ok(dialogLayout.width <= 320, `dialog width ${dialogLayout.width} exceeds viewport 320px`);
    assert.equal(dialogLayout.overflowY, "auto");
    assert.ok(dialogLayout.scrollHeight > dialogLayout.clientHeight, "conflict dialog should scroll internally on mobile");

    await page.evaluate(() => window.__galleryMock.failNextRebase());
    await page.getByRole("radio", { name: "Mi propuesta" }).check();
    await page.getByRole("button", { name: "Rebasar valores y galería revisados" }).click();
    await page.waitForFunction(() => window.__galleryMock.rebaseAttempts.length === 1);
    await page.getByText("v5", { exact: false }).waitFor();
    const refreshedChoice = page.getByRole("radio", { name: "Mi propuesta" });
    assert.equal(await refreshedChoice.isChecked(), false);
    assert.equal(await page.getByRole("button", { name: "Rebasar valores y galería revisados" }).count(), 0);
    await page.getByRole("button", { name: "Revisar conflicto" }).click();
    const retryButton = page.getByRole("button", { name: "Rebasar valores y galería revisados" });
    assert.equal(await retryButton.count(), 1, JSON.stringify(await page.evaluate(() => ({
      body: document.body.innerText,
      attempts: window.__galleryMock.rebaseAttempts,
      lastRebase: window.__galleryMock.lastRebase,
      revision: window.__galleryMock.revisions["00000000-0000-4000-8000-000000000101"],
    })), null, 2));
    assert.equal(await retryButton.isDisabled(), true);
    const firstAttempt = await page.evaluate(() => window.__galleryMock.rebaseAttempts[0]);
    assert.equal(firstAttempt.expected_version, 4);
    assert.equal(firstAttempt.reviewed_live_token, "admin-gallery-offline-live-token-v4");
    assert.equal(firstAttempt.gallery.cover_id, `asset:${assetId(2)}`);

    await refreshedChoice.check();
    await page.getByRole("button", { name: "Rebasar valores y galería revisados" }).click();
    await page.waitForFunction(() => window.__galleryMock.lastRebase !== null);
    const rebased = await page.evaluate(() => ({
      attempts: window.__galleryMock.rebaseAttempts,
      lastRebase: window.__galleryMock.lastRebase,
      revision: window.__galleryMock.revisions["00000000-0000-4000-8000-000000000101"],
      publicGallery: window.__galleryMock.publicGallery,
    }));
    assert.equal(rebased.attempts.length, 2);
    assert.equal(rebased.attempts[1].expected_version, 5);
    assert.equal(rebased.attempts[1].reviewed_live_token, "admin-gallery-offline-live-token-v5");
    assert.equal(rebased.lastRebase.gallery.cover_id, `asset:${assetId(2)}`);
    assert.equal(rebased.revision.gallery.cover_id, `asset:${assetId(2)}`);
    assert.equal(rebased.publicGallery.cover_id, `asset:${assetId(1)}`);
    await dialog.waitFor({ state: "detached" });
  }
);

test(
  "mantiene lectura pública solo de lectura y permite guardar metadatos con un servidor legado sin galería",
  { skip: !PLAYWRIGHT_MODULE || !EDGE_PATH, timeout: 120000 },
  async (t) => {
    const published = await openEditor(t, { revision: guitarRevision({ status: "published", version: 4 }) });
    await enterGallery(published.page);
    assert.equal(await published.page.getByLabel("Añadir fotos").count(), 0);
    assert.equal(await published.page.getByRole("button", { name: "Usar foto 2 como portada" }).isDisabled(), true);
    assert.equal(await published.page.getByRole("button", { name: "Guardar borrador", exact: true }).count(), 0);
    assert.ok(await published.page.getByText(
      "Esta revisión es de solo lectura. Las fotos públicas actuales no se modificarán.",
      { exact: true }
    ).isVisible());
    await published.page.close();

    const legacy = await openEditor(t, { revision: guitarRevision({ legacyGallerySchema: true }) });
    await enterGallery(legacy.page);
    assert.ok(await legacy.page.getByText("La galería no está disponible con la versión del servidor.").isVisible());
    assert.equal(await legacy.page.getByLabel("Añadir fotos").count(), 0);
    await legacy.page.getByRole("button", { name: /Datos básicos/u }).click();
    await legacy.page.getByLabel("Modelo").fill("Gallery Aurora metadata edit");
    await legacy.page.getByRole("button", { name: "Guardar borrador", exact: true }).click();
    await legacy.page.waitForFunction(() => window.__galleryMock.lastSave !== null);
    const legacySave = await legacy.page.evaluate(() => window.__galleryMock.lastSave);
    assert.equal(legacySave.gallery, null);
    assert.equal(legacySave.body.data.model, "Gallery Aurora metadata edit");

    const restricted = await openEditor(t, { userRole: "user", waitForEditor: false });
    await restricted.page.getByRole("heading", { name: "Acceso restringido" }).waitFor();
    assert.ok(await restricted.page.getByText("No tienes permisos para consultar esta sección.").isVisible());
    const adminRequests = await restricted.page.evaluate(() =>
      window.__galleryMock.requests.filter((request) => request.path.startsWith("/api/v1/admin/catalog/"))
    );
    assert.deepEqual(adminRequests, []);
  }
);
