import test from "node:test";
import assert from "node:assert/strict";
import { createRequire } from "node:module";
import path from "node:path";
import { fileURLToPath } from "node:url";
import react from "@vitejs/plugin-react-swc";
import { build } from "vite";

const ROOT = fileURLToPath(new URL("../", import.meta.url));
const API_BASE_URL = "http://api.admin-role.invalid";
const OFFLINE_ORIGIN = "https://admin-role.offline.test";
const PLAYWRIGHT_MODULE = process.env.PLAYWRIGHT_MODULE_PATH;
const EDGE_PATH = process.env.EDGE_PATH;
const require = createRequire(import.meta.url);

let browserBundlePromise;

const buildBrowserBundle = async () => {
  if (!browserBundlePromise) {
    const previousApiBaseUrl = process.env.VITE_API_BASE_URL;
    process.env.VITE_API_BASE_URL = API_BASE_URL;

    browserBundlePromise = build({
      configFile: false,
      root: ROOT,
      cacheDir: path.join(process.env.TEMP ?? process.env.TMP ?? ".", "admin-role-vite-cache"),
      logLevel: "error",
      define: {
        "process.env.NODE_ENV": JSON.stringify("production"),
        "import.meta.env.VITE_API_BASE_URL": JSON.stringify(API_BASE_URL),
      },
      plugins: [
        react(),
        {
          name: "admin-role-browser-test-context",
          enforce: "pre",
          transform(code, id) {
            const normalizedId = id.replaceAll("\\", "/");
            if (normalizedId === `${ROOT.replaceAll("\\", "/")}src/app/AppProviders.jsx`) {
              const instrumented = code
                .replace(
                  "<AuthProvider>",
                  "<AuthProvider>\n        <AuthProbe />",
                )
                .replace(
                  "<RouterProvider router={router} fallbackElement={<LoadingScreen />} />",
                  "{window.__adminRoleAuthTestMode ? <AdminUsersPage /> : <RouterProvider router={router} fallbackElement={<LoadingScreen />} />}",
                );

              assert.notEqual(instrumented, code, "AppProviders test harness hooks must match");
              return `import { useAuth as adminRoleUseAuth } from "../features/auth/hooks/useAuth.js";
import AdminUsersPage from "../features/admin/pages/AdminUsersPage.jsx";
${instrumented}

function AuthProbe() {
  const { login, status, user } = adminRoleUseAuth();
  window.__adminRoleAuth = Object.freeze({ login, status, user });
  return null;
}`;
            }

            if (normalizedId !== `${ROOT.replaceAll("\\", "/")}src/main.jsx`) return null;

            return `${code}
import { apiRequest as adminRoleApiRequest } from "./shared/api/apiClient.js";
import { getAuthEpoch as adminRoleGetAuthEpoch } from "./shared/api/unauthorized.js";
import { router as adminRoleRouter } from "./app/router.jsx";
window.__adminRole = Object.freeze({
  apiRequest: adminRoleApiRequest,
  getAuthEpoch: adminRoleGetAuthEpoch,
  router: adminRoleRouter,
});`;
          },
        },
      ],
      build: {
        write: false,
        emptyOutDir: false,
        minify: false,
        cssCodeSplit: false,
        lib: {
          entry: path.join(ROOT, "src/main.jsx"),
          name: "AdminRoleFixture",
          formats: ["iife"],
          fileName: () => "admin-role-app.js",
        },
        rollupOptions: {
          output: { inlineDynamicImports: true },
        },
      },
    }).then((result) => {
      const outputs = Array.isArray(result) ? result : [result];
      const files = outputs.flatMap((output) => output.output);
      const script = files.find((file) => file.type === "chunk" && file.isEntry);
      const styles = files.find(
        (file) => file.type === "asset" && file.fileName.endsWith(".css")
      );

      assert.ok(script, "Vite must produce the application bundle");
      return {
        script: script.code,
        styles: styles ? String(styles.source) : "",
      };
    }).finally(() => {
      if (previousApiBaseUrl === undefined) delete process.env.VITE_API_BASE_URL;
      else process.env.VITE_API_BASE_URL = previousApiBaseUrl;
    });
  }

  return browserBundlePromise;
};

const installMemoryApi = ({
  apiBaseUrl,
  role,
  initialAnonymous = false,
  initialUsers = null,
  authHarness = false,
  sessionUser = null,
  initialSavedImage = false,
}) => {
  const validGuitarData = {
    code: "mock-guitar",
    sale_price: 100000,
    stock: 2,
    is_active: true,
    image_link: null,
    model: "Mock Strat",
    brand: "Mock",
    description: "Draft guitar for the offline role test.",
    purchase_price: 50000,
    liquidation_price: null,
    purchase_date: null,
    wood_type: "Maple",
    color: "Natural",
    fret_count: 22,
    is_custom: false,
  };
  const validComponentData = {
    code: "mock-part",
    sale_price: 10000,
    stock: 1,
    is_active: true,
    image_link: null,
    name: "Mock pickup",
    type: "pickup",
    subtype: null,
    purchase_price: 5000,
    description: null,
    purchase_date: null,
    brand: "Mock",
    material: null,
    compatible_body_codes: [],
  };
  const makeRevision = (resourceKind, code, data) => ({
    id:
      resourceKind === "component"
        ? "00000000-0000-4000-8000-000000000002"
        : "00000000-0000-4000-8000-000000000001",
    resource_kind: resourceKind,
    code,
    status: "open",
    version: 1,
    data,
    baseline_data: data,
    baseline_stock: data.stock,
    primary_asset: null,
    publication_result: null,
    created_at: "2026-10-09T00:00:00Z",
    updated_at: "2026-10-09T00:00:00Z",
  });
  const revisions = {
    guitar: makeRevision("guitar", "mock-guitar", validGuitarData),
    component: makeRevision("component", "mock-part", validComponentData),
  };
  if (initialSavedImage) {
    revisions.guitar.data.image_link = "/mock-image.png";
    revisions.guitar.baseline_data.image_link = "/mock-image.png";
  }
  const revisionStore = new Map(
    Object.values(revisions).map((revision) => [revision.id, revision])
  );
  const privateUser = {
    id: 99,
    first_name: "SENTINEL_PRIVATE",
    last_name: "Lovelace",
    email: "private-only@example.test",
    phone: "",
    birth_date: "1990-01-02",
    rut: "",
    role: "user",
    is_admin: false,
    is_active: true,
  };

  const state = {
    role,
    initialAnonymous,
    sessionUserExplicit: sessionUser !== null,
    sessionUser: sessionUser ?? {
      id: 7,
      first_name: "Ada",
      last_name: "Lovelace",
      role,
    },
    actorUsers: null,
    denyAdmin: false,
    denyAdminProbeOnly: false,
    unauthorizedAdmin: false,
    failSessionReads: 0,
    failSessionStatus: 503,
    deferUsers: false,
    nextUserListError: null,
    deferUserPatches: false,
    nextUserPatchError: null,
    nextUserPatchResponse: null,
    nextRevisionPatchError: null,
    userItems: Array.isArray(initialUsers)
      ? initialUsers.map((item) => ({ ...item }))
      : [privateUser],
    sessionReads: 0,
    calls: [],
    pendingUsers: [],
    pendingUserPatches: [],
    pendingLogin: null,
    pendingLogout: null,
    createdRevisions: [],
    updatedRevisions: [],
    revisions: revisionStore,
    resolvePendingUsers: async () => {
      const pending = state.pendingUsers.splice(0);
      for (const request of pending) request.finish();
      await Promise.all(pending.map((request) => request.promise));
      await new Promise((resolve) => setTimeout(resolve, 0));
    },
    resolvePendingUsersForActor: async (actorId) => {
      const index = state.pendingUsers.findIndex(
        (request) => String(request.actorId) === String(actorId),
      );
      if (index < 0) throw new Error(`No deferred user list for actor ${actorId}`);
      const [request] = state.pendingUsers.splice(index, 1);
      request.finish();
      await request.promise;
      await new Promise((resolve) => setTimeout(resolve, 0));
    },
    resolvePendingUserPatches: async () => {
      const pending = state.pendingUserPatches.splice(0);
      for (const request of pending) request.finish();
      await Promise.all(pending.map((request) => request.promise));
      await new Promise((resolve) => setTimeout(resolve, 0));
    },
    resolveLogin: async () => {
      const pending = state.pendingLogin;
      pending?.finish();
      if (pending) await pending.promise;
      await new Promise((resolve) => setTimeout(resolve, 0));
    },
    resolveLogout: async () => {
      const pending = state.pendingLogout;
      pending?.finish();
      if (pending) await pending.promise;
      await new Promise((resolve) => setTimeout(resolve, 0));
    },
  };
  window.__adminRoleMock = state;
  window.__adminRoleAuthTestMode = authHarness;

  const currentSessionUser = () => ({
    ...state.sessionUser,
    role: state.sessionUserExplicit ? state.sessionUser.role : state.role,
  });

  const json = (payload, status = 200) =>
    new Response(JSON.stringify(payload), {
      status,
      headers: { "Content-Type": "application/json" },
    });
  const adminUserPage = (items) => ({ items, page: 1, limit: 24, total: items.length });
  const filteredUsers = (url) => {
    const query = (url.searchParams.get("search") ?? "").trim().toLowerCase();
    const source = state.actorUsers?.[String(state.sessionUser.id)] ?? state.userItems;
    if (!query) return source;
    return source.filter((item) =>
      `${item.first_name} ${item.last_name} ${item.email}`
        .toLowerCase()
        .includes(query)
    );
  };

  const applyUserPatch = (id, patch) => {
    const current = state.userItems.find((item) => item.id === id);
    if (!current) {
      return json({ error: { code: "user_not_found", message: "Missing memory user" } }, 404);
    }
    const updated = { ...current, ...patch };
    if (Object.prototype.hasOwnProperty.call(patch, "role")) {
      updated.is_admin = patch.role === "admin";
    }
    state.userItems = state.userItems.map((item) =>
      item.id === id ? updated : item,
    );
    return json(updated);
  };

  window.fetch = async (request, options = {}) => {
    const url = new URL(typeof request === "string" ? request : request.url);
    if (url.origin !== apiBaseUrl) {
      throw new Error(`Blocked non-memory fetch to ${url.origin}`);
    }

    const method = String(options.method ?? "GET").toUpperCase();
    const body =
      typeof options.body === "string" ? JSON.parse(options.body) : null;
    state.calls.push({ path: url.pathname, method, body });

    if (url.pathname === "/api/v1/auth/session" && method === "GET") {
      state.sessionReads += 1;
      if (state.initialAnonymous) {
        state.initialAnonymous = false;
        return json({ error: { code: "unauthorized", message: "No active session" } }, 401);
      }
      if (state.failSessionReads > 0) {
        state.failSessionReads -= 1;
        return json(
          { error: { code: "session_unavailable", message: "Session check unavailable" } },
          state.failSessionStatus
        );
      }
      return json({
        user: currentSessionUser(),
        csrf_token: "offline-memory-csrf",
      });
    }

    if (url.pathname === "/api/v1/auth/session" && method === "POST") {
      const session = () =>
        json({
          user: currentSessionUser(),
          csrf_token: "offline-memory-csrf",
        });
      if (state.deferLogin) {
        let finish;
        const promise = new Promise((resolve) => {
          finish = () => resolve(session());
        });
        state.pendingLogin = { finish, promise };
        return promise;
      }
      return session();
    }

    if (url.pathname === "/api/v1/auth/session" && method === "DELETE") {
      if (state.deferLogout) {
        let finish;
        const promise = new Promise((resolve) => {
          finish = () => resolve(new Response(null, { status: 204 }));
        });
        state.pendingLogout = { finish, promise };
        return promise;
      }
      return new Response(null, { status: 204 });
    }

    const deniedAdminRequest =
      url.pathname.startsWith("/api/v1/admin/") &&
      state.denyAdmin &&
      (!state.denyAdminProbeOnly || url.searchParams.has("probe"));
    if (url.pathname.startsWith("/api/v1/admin/") && state.unauthorizedAdmin) {
      return json({ error: { code: "unauthorized", message: "Memory fixture unauthorized" } }, 401);
    }
    if (deniedAdminRequest) {
      return json({ error: { code: "forbidden", message: "Memory fixture denied" } }, 403);
    }

    if (url.pathname === "/api/v1/admin/users" && method === "GET") {
      const failure = state.nextUserListError;
      state.nextUserListError = null;
      if (state.deferUsers) {
        const actorId = state.sessionUser.id;
        const responseItems = filteredUsers(url).map((item) => ({ ...item }));
        let finish;
        const promise = new Promise((resolve) => {
          finish = () =>
            resolve(
              failure
                ? json({ error: failure.error }, failure.status)
                : json(adminUserPage(responseItems)),
            );
        });
        const requestState = { actorId, finish, promise };
        state.pendingUsers.push(requestState);
        return promise;
      }
      if (failure) return json({ error: failure.error }, failure.status);
      return json(adminUserPage(filteredUsers(url)));
    }

    const userPatchMatch = url.pathname.match(/^\/api\/v1\/admin\/users\/(\d+)$/u);
    if (userPatchMatch && method === "PATCH") {
      if (state.nextUserPatchError) {
        const failure = state.nextUserPatchError;
        state.nextUserPatchError = null;
        if (failure.network) throw new TypeError("Failed to fetch");
        return json({ error: failure.error }, failure.status);
      }
      if (state.nextUserPatchResponse) {
        const response = state.nextUserPatchResponse;
        state.nextUserPatchResponse = null;
        return json(response);
      }
      if (state.deferUserPatches) {
        let finish;
        const promise = new Promise((resolve) => {
          finish = () => resolve(applyUserPatch(Number(userPatchMatch[1]), body));
        });
        const requestState = { finish, promise };
        state.pendingUserPatches.push(requestState);
        return promise;
      }
      return applyUserPatch(Number(userPatchMatch[1]), body);
    }

    const userDeleteMatch = url.pathname.match(/^\/api\/v1\/admin\/users\/(\d+)$/u);
    if (userDeleteMatch && method === "DELETE") {
      const current = state.userItems.find(
        (item) => item.id === Number(userDeleteMatch[1]),
      );
      if (!current) {
        return json({ error: { code: "user_not_found", message: "Missing memory user" } }, 404);
      }
      state.userItems = state.userItems.map((item) =>
        item.id === current.id ? { ...item, is_active: false } : item,
      );
      return new Response(null, { status: 204 });
    }

    if (url.pathname === "/api/v1/admin/orders" && method === "GET") {
      return json({ items: [], page: 1, page_size: 24, total: 0 });
    }

    if (url.pathname === "/api/v1/admin/catalog/inventory" && method === "GET") {
      return json({ items: [], page: 1, page_size: 20, total: 0 });
    }

    if (url.pathname === "/api/v1/admin/catalog/media/capabilities" && method === "GET") {
      return json({
        available: false,
        provider: null,
        reason: "disabled",
        max_bytes: 5242880,
        max_pixels: 16000000,
        allowed_mime_types: ["image/jpeg", "image/png", "image/webp"],
      });
    }

    if (url.pathname === "/api/v1/admin/catalog/revisions" && method === "POST") {
      const created = {
        id: body.revision_id,
        resource_kind: body.resource_kind,
        code: body.data.code,
        status: "open",
        version: 1,
        data: body.data,
        baseline_data: null,
        baseline_stock: null,
        primary_asset: null,
        publication_result: null,
        created_at: "2026-10-09T00:00:00Z",
        updated_at: "2026-10-09T00:00:00Z",
      };
      revisionStore.set(created.id, created);
      state.createdRevisions.push({ request: body, response: created });
      return json(created, 201);
    }

    const revisionMatch = url.pathname.match(
      /^\/api\/v1\/admin\/catalog\/revisions\/([^/]+)$/u
    );
    if (revisionMatch && method === "GET") {
      const revision = revisionStore.get(revisionMatch[1]);
      return revision
        ? json(revision)
        : json({ error: { code: "not_found", message: "Memory revision missing" } }, 404);
    }
    if (revisionMatch && method === "PATCH") {
      const current = revisionStore.get(revisionMatch[1]);
      if (!current) {
        return json({ error: { code: "not_found", message: "Memory revision missing" } }, 404);
      }
      if (state.nextRevisionPatchError) {
        const failure = state.nextRevisionPatchError;
        state.nextRevisionPatchError = null;
        return json({ error: failure.error }, failure.status);
      }
      if (body.expected_version !== current.version) {
        return json({ error: { code: "revision_conflict", message: "Memory version mismatch" } }, 409);
      }
      const updated = {
        ...current,
        version: current.version + 1,
        data: { ...current.data, ...body.data },
        updated_at: "2026-10-09T00:00:01Z",
      };
      revisionStore.set(updated.id, updated);
      state.updatedRevisions.push({ request: body, response: updated });
      return json(updated);
    }

    const resourceDetailMatch = url.pathname.match(
      /^\/api\/v1\/admin\/catalog\/inventory\/(guitar|component)\/([^/]+)$/u
    );
    if (resourceDetailMatch && method === "GET") {
      const resourceKind = resourceDetailMatch[1];
      const code = decodeURIComponent(resourceDetailMatch[2]);
      const revision = Object.values(revisions).find(
        (candidate) =>
          candidate.resource_kind === resourceKind && candidate.code === code
      );
      return revision
        ? json({
            resource_kind: resourceKind,
            code,
            live_data: revision.baseline_data ?? revision.data,
            open_revision: revisionStore.get(revision.id),
            current_live_token: "offline-memory-live-token",
          })
        : json({ error: { code: "not_found", message: "Memory catalog item missing" } }, 404);
    }

    const openRevisionMatch = url.pathname.match(
      /^\/api\/v1\/admin\/catalog\/inventory\/(guitar|component)\/([^/]+)\/revision$/u
    );
    if (openRevisionMatch && method === "POST") {
      const revision = Object.values(revisions).find(
        (candidate) =>
          candidate.resource_kind === openRevisionMatch[1] &&
          candidate.code === decodeURIComponent(openRevisionMatch[2])
      );
      return revision
        ? json(revision)
        : json({ error: { code: "not_found", message: "Memory catalog item missing" } }, 404);
    }

    if (url.pathname === "/api/v1/admin/catalog/body-options" && method === "GET") {
      return json({ items: [], page: 1, page_size: 20, total: 0 });
    }

    return json({ error: { code: "not_found", message: "Memory fixture has no route" } }, 404);
  };
};

const htmlFor = ({ script, styles }) => `<!doctype html>
<html lang="es-CL">
  <head><meta charset="UTF-8"><meta name="viewport" content="width=device-width, initial-scale=1.0"><title>Fixture: memory fixture</title><style>${styles}</style></head>
  <body><div id="root"></div><script src="/admin-role-app.js"></script></body>
</html>`;

test(
  "browser role guards, menus, media capability and session revocation stay offline",
  { skip: !PLAYWRIGHT_MODULE || !EDGE_PATH, timeout: 120000 },
  async (t) => {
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
    t.after(async () => browser.close());

    const context = await browser.newContext({ serviceWorkers: "block" });
    const blockedExternalRequests = [];
    await context.route("**/*", async (route) => {
      const requestUrl = new URL(route.request().url());
      if (requestUrl.origin !== OFFLINE_ORIGIN) {
        blockedExternalRequests.push(requestUrl.origin);
        await route.abort();
        return;
      }
      if (requestUrl.pathname === "/admin-role-app.js") {
        await route.fulfill({
          status: 200,
          contentType: "text/javascript",
          body: assets.script,
        });
        return;
      }
      if (route.request().isNavigationRequest()) {
        await route.fulfill({ status: 200, contentType: "text/html", body: html });
        return;
      }
      await route.fulfill({ status: 204, body: "" });
    });

    const openRolePage = async (
      role,
      routePath,
      viewport = { width: 1280, height: 900 },
      fixture = {}
    ) => {
      const page = await context.newPage();
      await page.setViewportSize(viewport);
      page.on("pageerror", (error) => console.error("[admin-role browser pageerror]", error.stack ?? error));
      page.on("console", (message) => {
        if (message.type() === "error") console.error("[admin-role browser console]", message.text());
      });
      await page.addInitScript(installMemoryApi, { apiBaseUrl: API_BASE_URL, role, ...fixture });
      await page.goto(`${OFFLINE_ORIGIN}${routePath}`, { waitUntil: "domcontentloaded" });
      await page.waitForFunction(() => Boolean(window.__adminRole?.router));
      return page;
    };

    const navigate = async (page, routePath, marker) => {
      await page.evaluate((target) => window.__admin-role.router.navigate(target), routePath);
      if (marker) await page.locator(marker).waitFor();
    };

    const routeMatrix = [
      { path: "/admin", permission: "canAccessAdmin", heading: "#admin-users-title" },
      { path: "/admin/users", permission: "canManageUsers", heading: "#admin-users-title" },
      { path: "/admin/orders", permission: "canManageCommerce", heading: "#admin-orders-title" },
      {
        path: "/admin/orders_guitarcustom",
        permission: "canManageCommerce",
        heading: "#admin-orders-title",
        redirectTo: "/admin/orders",
      },
      {
        path: "/admin/shipments",
        permission: "canManageCommerce",
        heading: "#admin-unavailable-title",
      },
      { path: "/admin/guitars", permission: "canManageCatalog", heading: "#catalog-admin-title" },
      { path: "/admin/components", permission: "canManageCatalog", heading: "#catalog-admin-title" },
      {
        path: "/admin/guitars/new",
        permission: "canManageCatalog",
        heading: "#catalog-editor-title",
        title: "Nueva guitarra",
      },
      {
        path: "/admin/components/new",
        permission: "canManageCatalog",
        heading: "#catalog-editor-title",
        title: "Nuevo componente",
      },
      {
        path: "/admin/guitars/mock-guitar/edit",
        permission: "canManageCatalog",
        heading: "#catalog-editor-title",
        title: "Editar Mock Strat",
      },
      {
        path: "/admin/components/component/mock-part/edit",
        permission: "canManageCatalog",
        heading: "#catalog-editor-title",
        title: "Editar Mock pickup",
      },
    ];
    const roleCapabilities = {
      admin: {
        canAccessAdmin: true,
        canManageUsers: true,
        canManageCommerce: true,
        canManageCatalog: true,
      },
      catalog_manager: {
        canAccessAdmin: true,
        canManageUsers: false,
        canManageCommerce: false,
        canManageCatalog: true,
      },
      user: {
        canAccessAdmin: false,
        canManageUsers: false,
        canManageCommerce: false,
        canManageCatalog: false,
      },
    };
    const workspaceMenuTargets = {
      admin: [
        { label: "Usuarios", path: "/admin/users", heading: "#admin-users-title" },
        { label: "Pedidos", path: "/admin/orders", heading: "#admin-orders-title" },
        { label: "Guitarras", path: "/admin/guitars", heading: "#catalog-admin-title" },
        { label: "Componentes", path: "/admin/components", heading: "#catalog-admin-title" },
        { label: "Envíos", path: "/admin/shipments", heading: "#admin-unavailable-title" },
      ],
      catalog_manager: [
        { label: "Guitarras", path: "/admin/guitars", heading: "#catalog-admin-title" },
        { label: "Componentes", path: "/admin/components", heading: "#catalog-admin-title" },
      ],
      user: [],
    };
    const roleViewportMatrix = [
      { role: "admin", name: "desktop", viewport: { width: 1280, height: 900 } },
      { role: "admin", name: "phone", viewport: { width: 390, height: 844 } },
      { role: "catalog_manager", name: "desktop", viewport: { width: 1280, height: 900 } },
      { role: "catalog_manager", name: "phone", viewport: { width: 390, height: 844 } },
      { role: "user", name: "desktop", viewport: { width: 1280, height: 900 } },
      { role: "user", name: "phone", viewport: { width: 390, height: 844 } },
    ];
    const deniedPageHeadings = [
      "#admin-users-title",
      "#admin-orders-title",
      "#admin-unavailable-title",
      "#catalog-admin-title",
      "#catalog-editor-title",
    ];

    for (const { role, name: viewportName, viewport } of roleViewportMatrix) {
      const page = await openRolePage(role, "/", viewport);
      await page.locator("#account-menu-trigger").waitFor();

      if (viewportName === "desktop") {
        await page.getByRole("button", { name: "Cuenta de Ada" }).click();
        const accountAdminLink = page.getByRole("menuitem", {
          name: "Administración",
          exact: true,
        });
        assert.equal(
          await accountAdminLink.count(),
          roleCapabilities[role].canAccessAdmin ? 1 : 0,
          `${role}/${viewportName} account menu must match canAccessAdmin`
        );
        if (roleCapabilities[role].canAccessAdmin) {
          assert.equal(await accountAdminLink.isVisible(), true);
          await accountAdminLink.click();
          const expectedPath = role === "admin" ? "/admin/users" : "/admin/guitars";
          const expectedHeading = role === "admin" ? "#admin-users-title" : "#catalog-admin-title";
          await page.waitForURL((url) => url.pathname === expectedPath);
          await page.locator(expectedHeading).waitFor();
        } else {
          await page.keyboard.press("Escape");
        }
      } else {
        await page.getByRole("button", { name: "Abrir menú" }).click();
        const mobileDrawer = page.getByRole("dialog", { name: "Menú principal" });
        const accountAdminLink = mobileDrawer.getByRole("link", {
          name: "Administración",
          exact: true,
        });
        assert.equal(
          await accountAdminLink.count(),
          roleCapabilities[role].canAccessAdmin ? 1 : 0,
          `${role}/${viewportName} phone menu must match canAccessAdmin`
        );
        if (roleCapabilities[role].canAccessAdmin) {
          assert.equal(await accountAdminLink.isVisible(), true);
          await accountAdminLink.click();
          const expectedPath = role === "admin" ? "/admin/users" : "/admin/guitars";
          const expectedHeading = role === "admin" ? "#admin-users-title" : "#catalog-admin-title";
          await page.waitForURL((url) => url.pathname === expectedPath);
          await page.locator(expectedHeading).waitFor();
        } else {
          await mobileDrawer.getByRole("button", { name: "Cerrar menú" }).click();
        }
      }

      const adminNavigation = page.getByRole("navigation", {
        name: "Secciones de administración",
      });
      for (const { label, path: targetPath, heading: targetHeading } of workspaceMenuTargets[role]) {
        const link = adminNavigation.getByRole("link", { name: label, exact: true });
        assert.equal(await link.count(), 1, `${role}/${viewportName} workspace must expose ${label}`);
        assert.equal(await link.getAttribute("href"), targetPath);
        await link.click();
        await page.waitForURL((url) => url.pathname === targetPath);
        await page.locator(targetHeading).waitFor();
      }

      for (const routeCase of routeMatrix) {
        const allowed = roleCapabilities[role][routeCase.permission];
        const expectedHeading = allowed
          ? routeCase.path === "/admin" && role === "catalog_manager"
            ? "#catalog-admin-title"
            : routeCase.heading
          : "#admin-access-title";
        await page.goto(`${OFFLINE_ORIGIN}${routeCase.path}`, { waitUntil: "domcontentloaded" });
        await page.waitForFunction(() => Boolean(window.__adminRole?.router));
        if (allowed && routeCase.path === "/admin") {
          const expectedPath = role === "admin" ? "/admin/users" : "/admin/guitars";
          await page.waitForURL((url) => url.pathname === expectedPath);
        } else if (allowed && routeCase.redirectTo) {
          await page.waitForURL((url) => url.pathname === routeCase.redirectTo);
        }
        const heading = page.locator(expectedHeading);
        await heading.waitFor({ timeout: 10000 }).catch(async (error) => {
          const visibleText = (await page.locator("body").innerText()).slice(0, 500);
          const calls = await page.evaluate(() => window.__adminRoleMock.calls);
          throw new Error(
            `${role}/${viewportName} direct ${routeCase.path} expected ${expectedHeading} at ${page.url()}; body=${visibleText}; calls=${JSON.stringify(calls)}; ${error.message}`
          );
        });
        if (allowed && routeCase.title) {
          assert.equal(
            (await heading.innerText()).trim(),
            routeCase.title,
            `${role}/${viewportName} ${routeCase.path} must render its expected private heading`
          );
        }
        if (!allowed) {
          for (const selector of deniedPageHeadings) {
            assert.equal(
              await page.locator(selector).count(),
              0,
              `${role}/${viewportName} ${routeCase.path} must not render ${selector}`
            );
          }
        }

        const adminNavigation = page.getByRole("navigation", {
          name: "Secciones de administración",
        });
        assert.equal(
          await adminNavigation.count(),
          role === "user" ? 0 : 1,
          `${role}/${viewportName} ${routeCase.path} must expose the appropriate admin workspace shell`
        );
        for (const label of ["Usuarios", "Pedidos", "Guitarras", "Componentes", "Envíos"]) {
          const item = adminNavigation.getByRole("link", { name: label, exact: true });
          const shouldShow = workspaceMenuTargets[role].some((target) => target.label === label);
          assert.equal(
            await item.count(),
            shouldShow ? 1 : 0,
            `${role}/${viewportName} ${routeCase.path} navigation must match capability for ${label}`
          );
          if (shouldShow) assert.equal(await item.isVisible(), true);
        }

        if (!roleCapabilities[role].canManageUsers) {
          assert.equal(
            await page.evaluate(() =>
              window.__adminRoleMock.calls.some((call) => call.path === "/api/v1/admin/users")
            ),
            false,
            `${role}/${viewportName} ${routeCase.path} must not fetch private user data`
          );
        }
        if (!roleCapabilities[role].canManageCommerce) {
          assert.equal(
            await page.evaluate(() =>
              window.__adminRoleMock.calls.some((call) =>
                ["/api/v1/admin/orders", "/api/v1/admin/shipments"].includes(call.path)
              )
            ),
            false,
            `${role}/${viewportName} ${routeCase.path} must not fetch private commerce data`
          );
        }
      }

      await page.close();
    }

    const assertImageProviderDisabled = async (
      page,
      message = /Subida de imágenes no configurada/u
    ) => {
      await page.getByRole("button", { name: /Paso 3: Imagen/u }).click();
      await page.getByText(message).waitFor();
      const imageInput = page.locator('input[type="file"]');
      await imageInput.setInputFiles({
        name: "admin-role-local-preview.png",
        mimeType: "image/png",
        buffer: Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]),
      });
      const uploadButton = page.getByRole("button", { name: "Subir imagen al borrador" });
      await uploadButton.waitFor();
      assert.equal(await uploadButton.isDisabled(), true);
      assert.equal(
        await page.evaluate(() =>
          window.__adminRoleMock.calls.some((call) => call.path.endsWith("/image"))
        ),
        false,
        "the disabled memory media provider must not receive an upload"
      );
      await page.getByRole("button", { name: "Descartar vista previa local" }).click();
      await page.getByRole("button", { name: /Paso 1: Datos básicos/u }).click();
    };

    const assertCreatePayload = async (page, resourceKind, expectedCode, expectedValue) => {
      const created = await page.evaluate(() => window.__adminRoleMock.createdRevisions[0] ?? null);
      assert.ok(created, `${resourceKind} form must issue its creation POST`);
      const { request, response } = created;
      assert.deepEqual(Object.keys(request).sort(), ["data", "resource_kind", "revision_id"]);
      assert.match(request.revision_id, /^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/u);
      assert.equal(request.resource_kind, resourceKind);
      assert.equal(request.data.code, expectedCode);
      assert.equal(request.data[resourceKind === "guitar" ? "model" : "name"], expectedValue);
      assert.equal(Object.hasOwn(request.data, "salePrice"), false);
      assert.equal(Object.hasOwn(request.data, "purchasePrice"), false);
      assert.equal(Object.hasOwn(request.data, "isActive"), false);
      assert.equal(Object.hasOwn(request.data, "imageLink"), false);
      assert.deepEqual(Object.keys(request.data).sort(),
        resourceKind === "guitar"
          ? ["brand", "code", "color", "description", "fret_count", "image_link", "is_active", "is_custom", "liquidation_price", "model", "purchase_date", "purchase_price", "sale_price", "stock", "wood_type"]
          : ["brand", "code", "compatible_body_codes", "description", "image_link", "is_active", "material", "name", "purchase_date", "purchase_price", "sale_price", "stock", "subtype", "type"]
      );
      assert.equal(response.id, request.revision_id);
      assert.equal(response.resource_kind, resourceKind);
      assert.equal(response.status, "open");
      assert.equal(response.version, 1);
      assert.equal(response.baseline_data, null);
      assert.deepEqual(response.data, request.data);
      await page.waitForFunction(
        (id) =>
          window.__adminRoleMock.calls.some(
            (call) => call.method === "GET" && call.path === `/api/v1/admin/catalog/revisions/${id}`
          ),
        request.revision_id,
        { timeout: 10000 }
      );
      assert.equal(
        await page.evaluate((id) =>
          window.__adminRoleMock.calls.some(
            (call) => call.method === "GET" && call.path === `/api/v1/admin/catalog/revisions/${id}`
          ),
        request.revision_id),
        true,
        "successful creation must reread and validate the returned revision"
      );
      return request.revision_id;
    };

    const assertEditPayload = async (page, expectedKind, expectedField, expectedValue) => {
      const updated = await page.evaluate(() => window.__adminRoleMock.updatedRevisions[0] ?? null);
      assert.ok(updated, `${expectedKind} editor must issue its save PATCH`);
      assert.deepEqual(Object.keys(updated.request).sort(), ["data", "expected_version"]);
      assert.equal(updated.request.expected_version, 1);
      assert.deepEqual(
        updated.request.data,
        expectedKind === "guitar"
          ? { [expectedField]: expectedValue, is_custom: false }
          : { [expectedField]: expectedValue }
      );
      assert.equal(Object.hasOwn(updated.request, "resource_kind"), false);
      assert.equal(Object.hasOwn(updated.request, "revision_id"), false);
      assert.equal(updated.response.resource_kind, expectedKind);
      assert.equal(updated.response.version, 2, "validated PATCH response must advance revision version");
      assert.equal(updated.response.data[expectedField], expectedValue);
      const saveToast = page.locator(".Toastify__toast").filter({ hasText: "Borrador guardado." });
      await saveToast.waitFor();
      assert.equal(await saveToast.count(), 1, "a successful save emits one event-owned toast");
      assert.equal(
        await page.locator(".catalog-editor-result").count(),
        0,
        "a completed save must not leave a duplicate persistent result banner"
      );
    };

    const newGuitar = await openRolePage(
      "catalog_manager",
      "/admin/guitars/new",
      { width: 1280, height: 900 }
    );
    await newGuitar.locator("#catalog-editor-title").waitFor();
    await newGuitar.getByLabel("Código").fill("admin-role-new-guitar");
    await newGuitar.getByLabel("Modelo").fill("Test New Guitar");
    await newGuitar.getByLabel("Marca").fill("Offline");
    await newGuitar.getByRole("button", { name: "Guardar borrador", exact: true }).click();
    const createdGuitarId = await assertCreatePayload(
      newGuitar,
      "guitar",
      "admin-role-new-guitar",
      "Test New Guitar"
    );
    await newGuitar.waitForURL(
      (url) => url.pathname === `/admin/guitars/drafts/${createdGuitarId}`
    );
    await newGuitar.locator("#catalog-editor-title").waitFor();
    assert.equal(await newGuitar.getByLabel("Código").inputValue(), "admin-role-new-guitar");
    assert.equal(await newGuitar.getByLabel("Modelo").inputValue(), "Test New Guitar");
    await assertImageProviderDisabled(newGuitar);
    await newGuitar.close();

    const newComponent = await openRolePage(
      "catalog_manager",
      "/admin/components/new",
      { width: 1280, height: 900 }
    );
    await newComponent.locator("#catalog-editor-title").waitFor();
    await newComponent.getByRole("radio", { name: "Pastilla", exact: true }).check();
    await newComponent.getByRole("button", { name: "Continuar", exact: true }).click();
    await newComponent.getByLabel("Código").fill("admin-role-new-pickup");
    await newComponent.getByLabel("Nombre").fill("Test New Pickup");
    await newComponent.getByLabel("Marca").fill("Offline");
    await newComponent.getByRole("button", { name: "Guardar borrador", exact: true }).click();
    const createdComponentId = await assertCreatePayload(
      newComponent,
      "component",
      "admin-role-new-pickup",
      "Test New Pickup"
    );
    await newComponent.waitForURL(
      (url) => url.pathname === `/admin/components/drafts/${createdComponentId}`
    );
    await newComponent.locator("#catalog-editor-title").waitFor();
    assert.equal(await newComponent.getByLabel("Código").inputValue(), "admin-role-new-pickup");
    assert.equal(await newComponent.getByLabel("Nombre").inputValue(), "Test New Pickup");
    assert.equal(
      await newComponent.getByLabel("Tipo de componente").inputValue(),
      "Pastilla"
    );
    await assertImageProviderDisabled(newComponent, /Subida no disponible/u);
    await newComponent.close();

    const editGuitar = await openRolePage(
      "catalog_manager",
      "/admin/guitars/mock-guitar/edit",
      { width: 1280, height: 900 }
    );
    await editGuitar.locator("#catalog-editor-title").waitFor();
    await editGuitar.getByLabel("Modelo").fill("Test Edited Strat");
    await editGuitar.getByRole("button", { name: "Guardar borrador", exact: true }).click();
    await assertEditPayload(editGuitar, "guitar", "model", "Test Edited Strat");
    await editGuitar.locator("#catalog-editor-title").getByText("Editar Test Edited Strat").waitFor();
    await editGuitar.getByLabel("Modelo").fill("Test Pending Publish Strat");
    await editGuitar.getByRole("button", { name: "Publicar", exact: true }).click();
    const saveBeforePublishToast = editGuitar
      .locator(".Toastify__toast")
      .filter({ hasText: "Guarda el borrador antes de publicar." });
    await saveBeforePublishToast.waitFor();
    assert.equal(
      await saveBeforePublishToast.count(),
      1,
      "publishing a dirty draft informs the user once without publishing it"
    );
    assert.equal(await editGuitar.locator(".catalog-editor-result").count(), 0);
    assert.equal(
      await editGuitar.getByRole("button", { name: "Guardar borrador", exact: true }).evaluate(
        (button) => button === document.activeElement,
      ),
      true,
      "the draft can still be saved after the informational publish notice"
    );
    await assertImageProviderDisabled(editGuitar);
    await editGuitar.close();

    const editComponent = await openRolePage(
      "catalog_manager",
      "/admin/components/component/mock-part/edit",
      { width: 1280, height: 900 }
    );
    await editComponent.locator("#catalog-editor-title").waitFor();
    await editComponent.getByLabel("Nombre").fill("Test Edited Pickup");
    await editComponent.getByRole("button", { name: "Guardar borrador", exact: true }).click();
    await assertEditPayload(editComponent, "component", "name", "Test Edited Pickup");
    await editComponent.locator("#catalog-editor-title").getByText("Editar Test Edited Pickup").waitFor();
    await assertImageProviderDisabled(editComponent, /Subida no disponible/u);
    await editComponent.close();

    const admin = await openRolePage("admin", "/admin");
    await admin.locator("#admin-users-title").waitFor();
    assert.match(admin.url(), /\/admin\/users$/u, "admin index must route to users");
    assert.equal(await admin.getByRole("link", { name: "Usuarios", exact: true }).count(), 1);
    assert.equal(await admin.getByRole("link", { name: "Pedidos", exact: true }).count(), 1);
    assert.equal(await admin.getByRole("link", { name: "Guitarras", exact: true }).count(), 1);
    await navigate(admin, "/admin/orders", "#admin-orders-title");
    await navigate(admin, "/admin/shipments", "#admin-unavailable-title");
    await navigate(admin, "/admin/orders_guitarcustom", "#admin-orders-title");

    const manager = await openRolePage("catalog_manager", "/admin");
    await manager.locator("#catalog-admin-title").waitFor();
    assert.match(manager.url(), /\/admin\/guitars$/u, "catalog manager index must route to catalog");
    assert.equal(await manager.getByRole("link", { name: "Usuarios", exact: true }).count(), 0);
    assert.equal(await manager.getByRole("link", { name: "Pedidos", exact: true }).count(), 0);
    assert.equal(await manager.getByRole("link", { name: "Guitarras", exact: true }).count(), 1);
    assert.equal(await manager.getByRole("link", { name: "Componentes", exact: true }).count(), 1);

    await manager.getByRole("button", { name: "Cuenta de Ada" }).click();
    await manager.getByRole("menuitem", { name: "Administración" }).waitFor();
    await manager.keyboard.press("Escape");
    await manager.setViewportSize({ width: 390, height: 844 });
    await manager.getByRole("button", { name: "Abrir menú" }).click();
    const mobileNavigation = manager.getByRole("dialog", { name: "Menú principal" });
    await mobileNavigation.getByRole("link", { name: "Administración" }).waitFor();
    await mobileNavigation.getByRole("button", { name: "Cerrar menú" }).click();
    await manager.setViewportSize({ width: 1280, height: 900 });

    await navigate(manager, "/admin/users", "#admin-access-title");
    await navigate(manager, "/admin/orders", "#admin-access-title");
    await navigate(manager, "/admin/shipments", "#admin-access-title");
    await navigate(manager, "/admin/orders_guitarcustom", "#admin-access-title");
    await navigate(manager, "/admin/components", "#catalog-admin-title");
    await navigate(manager, "/admin/components/new", "#catalog-editor-title");
    await navigate(manager, "/admin/guitars/new", "#catalog-editor-title");
    await manager.getByRole("button", { name: "Paso 3: Imagen, pendiente" }).click();
    await manager.getByLabel("Elegir archivo de imagen").waitFor();
    assert.equal(await manager.getByLabel("Elegir archivo de imagen").isDisabled(), true);

    await navigate(manager, "/admin/guitars/mock-guitar/edit", "#catalog-editor-title");
    await manager.getByRole("button", { name: "Paso 3: Imagen, pendiente" }).click();
    await manager.getByText(/Subida de imágenes no configurada/u).waitFor();
    const imageInput = manager.getByLabel("Elegir archivo de imagen");
    await imageInput.setInputFiles({
      name: "offline-fixture.png",
      mimeType: "image/png",
      buffer: Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]),
    });
    const uploadButton = manager.getByRole("button", { name: "Subir imagen al borrador" });
    await uploadButton.waitFor();
    assert.equal(await uploadButton.isDisabled(), true);
    assert.equal(
      await manager.evaluate(() =>
        window.__adminRoleMock.calls.some((call) => call.path.endsWith("/image"))
      ),
      false,
      "disabled media provider must never issue an upload request"
    );
    await manager.getByRole("button", { name: "Descartar vista previa local" }).click();

    await manager.setViewportSize({ width: 390, height: 844 });
    await navigate(manager, "/admin/guitars", "#catalog-admin-title");
    await manager.getByRole("button", { name: "Abrir menú" }).click();
    await manager.getByRole("dialog", { name: "Menú principal" })
      .getByRole("link", { name: "Administración" })
      .click();
    await manager.locator("#catalog-admin-title").waitFor();
    assert.equal(await manager.evaluate(() => window.innerWidth), 390);

    const user = await openRolePage("user", "/admin/users", { width: 390, height: 844 });
    await user.locator("#admin-access-title").waitFor();
    assert.equal(await user.getByRole("heading", { name: "Usuarios" }).count(), 0);
    await navigate(user, "/", "#home-title");
    await user.locator("#account-menu-trigger").waitFor();
    await user.getByRole("button", { name: "Cuenta de Ada" }).click();
    assert.equal(await user.getByRole("menuitem", { name: "Administración" }).count(), 0);
    await user.keyboard.press("Escape");
    await navigate(user, "/admin/guitars", "#admin-access-title");
    await navigate(user, "/admin/orders", "#admin-access-title");

    const revocation = await openRolePage("admin", "/admin/users");
    await revocation.locator("#admin-users-title").waitFor();
    await navigate(revocation, "/admin/orders", "#admin-orders-title");
    await revocation.evaluate(() => {
      window.__adminRoleMock.deferUsers = true;
    });
    await navigate(revocation, "/admin/users", "#admin-users-title");
    await revocation.waitForFunction(() => window.__adminRoleMock.pendingUsers.length === 1);
    const epochBeforeRoleLoss = await revocation.evaluate(() => window.__admin-role.getAuthEpoch());
    await revocation.evaluate(() => {
      window.__adminRoleMock.role = "catalog_manager";
      window.__adminRoleMock.denyAdmin = true;
    });
    const deniedResults = await revocation.evaluate(async () =>
      Promise.allSettled([
        window.__admin-role.apiRequest("/api/v1/admin/users?probe=one", { method: "PATCH", body: { role: "user" } }),
        window.__admin-role.apiRequest("/api/v1/admin/orders?probe=two", { method: "PATCH", body: { status: "cancelled" } }),
      ])
    );
    assert.deepEqual(deniedResults.map((result) => result.status), ["rejected", "rejected"]);
    await revocation.locator("#admin-access-title").waitFor();
    await revocation.waitForFunction(() => window.__adminRoleMock.sessionReads === 2);
    assert.ok(
      (await revocation.evaluate(() => window.__admin-role.getAuthEpoch())) > epochBeforeRoleLoss,
      "same-id role change must advance the auth epoch"
    );
    assert.equal(
      await revocation.evaluate(() =>
        window.__adminRoleMock.calls.filter((call) => call.method === "PATCH").length
      ),
      2,
      "403 handling must not replay either mutation"
    );
    await revocation.evaluate(() => window.__adminRoleMock.resolvePendingUsers());
    await revocation.waitForTimeout(50);
    assert.equal(await revocation.getByText("SENTINEL_PRIVATE").count(), 0);
    assert.equal(await revocation.getByRole("link", { name: "Guitarras", exact: true }).count(), 1);
    assert.equal(await revocation.getByRole("link", { name: "Usuarios", exact: true }).count(), 0);

    const csrfRecovery = await openRolePage("admin", "/admin/users");
    await csrfRecovery.locator("#admin-users-title").waitFor();
    await csrfRecovery.getByRole("cell", { name: "SENTINEL_PRIVATE Lovelace", exact: true }).waitFor();
    const epochBeforeCsrfRefresh = await csrfRecovery.evaluate(() => window.__admin-role.getAuthEpoch());
    await csrfRecovery.evaluate(() => {
      window.__adminRoleMock.denyAdmin = true;
      window.__adminRoleMock.denyAdminProbeOnly = true;
    });
    const csrfDenied = await csrfRecovery.evaluate(async () => {
      const results = await Promise.allSettled([
        window.__admin-role.apiRequest("/api/v1/admin/users?probe=csrf-users", {
          method: "PATCH",
          body: { role: "user" },
        }),
        window.__admin-role.apiRequest("/api/v1/admin/orders?probe=csrf-orders", {
          method: "PATCH",
          body: { status: "cancelled" },
        }),
      ]);
      return results.map((result) =>
        result.status === "rejected"
          ? {
              status: result.reason.status,
              code: result.reason.code,
              message: result.reason.message,
            }
          : { status: "fulfilled" }
      );
    });
    assert.deepEqual(
      csrfDenied,
      [
        { status: 403, code: "forbidden", message: "Memory fixture denied" },
        { status: 403, code: "forbidden", message: "Memory fixture denied" },
      ],
      "same-role CSRF-like denials must preserve each original 403 error"
    );
    await csrfRecovery.waitForFunction(() => window.__adminRoleMock.sessionReads === 2);
    await csrfRecovery.locator("#admin-users-title").waitFor();
    await csrfRecovery.getByRole("cell", { name: "SENTINEL_PRIVATE Lovelace", exact: true }).waitFor();
    assert.equal(
      await csrfRecovery.evaluate(() => window.__adminRoleMock.role),
      "admin",
      "successful authorization refresh must retain the same admin role"
    );
    assert.equal(
      await csrfRecovery.evaluate(() => window.__admin-role.getAuthEpoch()),
      epochBeforeCsrfRefresh,
      "successful same-user verification must retain the current auth epoch"
    );
    assert.equal(await csrfRecovery.getByRole("link", { name: "Usuarios", exact: true }).count(), 1);
    assert.equal(await csrfRecovery.getByRole("link", { name: "Pedidos", exact: true }).count(), 1);
    assert.deepEqual(
      await csrfRecovery.evaluate(() =>
        window.__adminRoleMock.calls.filter((call) => call.method === "PATCH").map((call) => call.path)
      ),
      ["/api/v1/admin/users", "/api/v1/admin/orders"],
      "the two failed mutations must not be replayed"
    );
    await csrfRecovery.close();

    for (const failureStatus of [503, 422]) {
      const failedRefresh = await openRolePage("admin", "/admin/users");
      await failedRefresh.locator("#admin-users-title").waitFor();
      await failedRefresh.getByRole("cell", { name: "SENTINEL_PRIVATE Lovelace", exact: true }).waitFor();
      await failedRefresh.evaluate((status) => {
        window.__adminRoleMock.failSessionReads = 1;
        window.__adminRoleMock.failSessionStatus = status;
        window.__adminRoleMock.denyAdmin = true;
      }, failureStatus);
      const originalDenied = await failedRefresh.evaluate(async () => {
        try {
          await window.__admin-role.apiRequest("/api/v1/admin/users?probe=refresh-failure");
          return null;
        } catch (error) {
          return { status: error.status, message: error.message };
        }
      });
      assert.equal(originalDenied.status, 403, "the original forbidden response remains visible");
      await failedRefresh.locator("#service-unavailable-title").waitFor();
      assert.equal(await failedRefresh.locator("#admin-users-title").count(), 0);
      assert.equal(await failedRefresh.getByText("SENTINEL_PRIVATE").count(), 0);
      assert.equal(await failedRefresh.getByRole("button", { name: "Reintentar" }).isEnabled(), true);
      await failedRefresh.evaluate(() => {
        window.__adminRoleMock.denyAdmin = false;
      });
      await failedRefresh.getByRole("button", { name: "Reintentar" }).click();
      await failedRefresh.locator("#admin-users-title").waitFor();
      await failedRefresh.getByRole("cell", { name: "SENTINEL_PRIVATE Lovelace", exact: true }).waitFor();
      assert.equal(
        await failedRefresh.evaluate(() => window.__adminRoleMock.sessionReads),
        3,
        `status ${failureStatus} must require an explicit retry after refresh verification fails`
      );
      await failedRefresh.close();
    }

    const unauthorized = await openRolePage("admin", "/admin/users");
    await unauthorized.locator("#admin-users-title").waitFor();
    await unauthorized.getByRole("cell", { name: "SENTINEL_PRIVATE Lovelace", exact: true }).waitFor();
    await unauthorized.evaluate(() => {
      window.__adminRoleMock.unauthorizedAdmin = true;
    });
    const originalUnauthorized = await unauthorized.evaluate(async () => {
      try {
        await window.__admin-role.apiRequest("/api/v1/admin/users?probe=401");
        return null;
      } catch (error) {
        return { status: error.status, message: error.message };
      }
    });
    assert.equal(originalUnauthorized.status, 401);
    await unauthorized.waitForURL((url) => url.pathname === "/login");
    assert.equal(await unauthorized.getByText("SENTINEL_PRIVATE").count(), 0);
    assert.equal(
      await unauthorized.evaluate(() => window.__adminRoleMock.sessionReads),
      1,
      "401 must retain existing invalidation behavior without the authorization-refresh path"
    );

    const loginOperation = await openRolePage(
      "user",
      "/login",
      { width: 1280, height: 900 },
      { initialAnonymous: true }
    );
    await loginOperation.getByLabel("Correo").waitFor();
    await loginOperation.evaluate(() => {
      window.__adminRoleMock.deferLogin = true;
      window.__adminRoleMock.denyAdmin = true;
    });
    await loginOperation.getByLabel("Correo").fill("ada@example.test");
    await loginOperation.getByRole("textbox", { name: "Contraseña" }).fill("offline-test-password");
    await loginOperation.getByRole("button", { name: "Iniciar sesión" }).click();
    await loginOperation.waitForFunction(() => window.__adminRoleMock.pendingLogin !== null);
    const deniedDuringLogin = await loginOperation.evaluate(async () => {
      try {
        await window.__admin-role.apiRequest("/api/v1/admin/users?probe=during-login", {
          method: "PATCH",
          body: { role: "user" },
        });
        return null;
      } catch (error) {
        return error.status;
      }
    });
    assert.equal(deniedDuringLogin, 403);
    assert.equal(
      await loginOperation.evaluate(() => window.__adminRoleMock.sessionReads),
      1,
      "403 handling must not start a refresh that interrupts an active login"
    );
    await loginOperation.evaluate(() => {
      window.__adminRoleMock.role = "admin";
      window.__adminRoleMock.denyAdmin = false;
    });
    await loginOperation.evaluate(() => window.__adminRoleMock.resolveLogin());
    await loginOperation.locator("#admin-users-title").waitFor();
    assert.equal(await loginOperation.evaluate(() => window.__adminRoleMock.sessionReads), 1);

    const logoutOperation = await openRolePage("admin", "/admin/users");
    await logoutOperation.locator("#admin-users-title").waitFor();
    await logoutOperation.evaluate(() => {
      window.__adminRoleMock.deferLogout = true;
      window.__adminRoleMock.denyAdmin = true;
    });
    await logoutOperation.getByRole("button", { name: "Cuenta de Ada" }).click();
    await logoutOperation.getByRole("menuitem", { name: "Cerrar sesión" }).click();
    await logoutOperation.waitForFunction(() =>
      window.__adminRoleMock.calls.some(
        (call) => call.path === "/api/v1/auth/session" && call.method === "DELETE"
      )
    );
    const deniedDuringLogout = await logoutOperation.evaluate(async () => {
      try {
        await window.__admin-role.apiRequest("/api/v1/admin/users?probe=during-logout");
        return null;
      } catch (error) {
        return error.status;
      }
    });
    assert.equal(deniedDuringLogout, 403);
    assert.equal(
      await logoutOperation.evaluate(() => window.__adminRoleMock.sessionReads),
      1,
      "403 handling must not start a refresh that interrupts an active logout"
    );
    await logoutOperation.evaluate(() => window.__adminRoleMock.resolveLogout());
    await logoutOperation.waitForURL((url) => url.pathname === "/login");
    assert.equal(await logoutOperation.evaluate(() => window.__adminRoleMock.sessionReads), 1);

    assert.deepEqual(blockedExternalRequests, [], "the memory fixture must block every external request");
    await context.close();
  }
);

test(
  "admin user access changes require confirmation and ignore stale responses",
  { skip: !PLAYWRIGHT_MODULE || !EDGE_PATH, timeout: 120000 },
  async (t) => {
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
    t.after(async () => browser.close());

    const users = [
      {
        id: 7,
        first_name: "Ada",
        last_name: "Lovelace",
        email: "ada@example.test",
        phone: "",
        birth_date: "1990-01-02",
        rut: "",
        role: "admin",
        is_admin: true,
        is_active: true,
      },
      {
        id: 8,
        first_name: "Bruno",
        last_name: "Vega",
        email: "bruno@example.test",
        phone: "",
        birth_date: "1990-01-02",
        rut: "",
        role: "catalog_manager",
        is_admin: false,
        is_active: false,
      },
      {
        id: 9,
        first_name: "Camila",
        last_name: "Soto",
        email: "camila@example.test",
        phone: "",
        birth_date: "1990-01-02",
        rut: "",
        role: "user",
        is_admin: false,
        is_active: true,
      },
      {
        id: 10,
        first_name: "Diego",
        last_name: "Ríos",
        email: "diego@example.test",
        phone: "",
        birth_date: "1990-01-02",
        rut: "",
        role: "admin",
        is_admin: true,
        is_active: true,
      },
    ];
    const context = await browser.newContext({ serviceWorkers: "block" });
    const blockedExternalRequests = [];
    await context.route("**/*", async (route) => {
      const requestUrl = new URL(route.request().url());
      if (requestUrl.origin !== OFFLINE_ORIGIN) {
        blockedExternalRequests.push(requestUrl.origin);
        await route.abort();
        return;
      }
      if (requestUrl.pathname === "/admin-role-app.js") {
        await route.fulfill({
          status: 200,
          contentType: "text/javascript",
          body: assets.script,
        });
        return;
      }
      if (route.request().isNavigationRequest()) {
        await route.fulfill({ status: 200, contentType: "text/html", body: html });
        return;
      }
      await route.fulfill({ status: 204, body: "" });
    });

    const page = await context.newPage();
    page.on("pageerror", (error) => console.error("[admin-role browser pageerror]", error.stack ?? error));
    page.on("console", (message) => {
      if (message.type() === "error") console.error("[admin-role browser console]", message.text());
    });
    await page.setViewportSize({ width: 320, height: 844 });
    await page.addInitScript(installMemoryApi, {
      apiBaseUrl: API_BASE_URL,
      role: "admin",
      initialUsers: users,
    });
    await page.goto(`${OFFLINE_ORIGIN}/admin/users`, { waitUntil: "domcontentloaded" });
    await page.locator("#admin-users-title").waitFor();
    const usersRegion = () =>
      page.locator('[id^="responsive-data-list-"] [role="region"]:visible').first();
    const roleControl = (name) => usersRegion().getByLabel(`Rol de ${name}`);
    const notification = (message) =>
      page.locator(".Toastify__toast").filter({ hasText: message });
    const accessButton = (name, action) =>
      usersRegion().getByRole("button", { name: `${action} a ${name}`, exact: true });
    await roleControl("Bruno Vega").waitFor();
    const mobileControlMetrics = await page.evaluate(() => {
      const measure = (selector) =>
        Array.from(document.querySelectorAll(selector))
          .filter((element) => element.getClientRects().length > 0)
          .map((element) => ({
            height: element.getBoundingClientRect().height,
            fontSize: Number.parseFloat(getComputedStyle(element).fontSize),
          }));
      return {
        roleSelects: measure(".admin-users__role-label select"),
        accessButtons: measure(".admin-users__actions .admin-button"),
        searchButton: measure(".admin-search .admin-button"),
        searchInput: measure(".admin-search input[type='search']"),
      };
    });
    for (const control of [
      ...mobileControlMetrics.roleSelects,
      ...mobileControlMetrics.accessButtons,
      ...mobileControlMetrics.searchButton,
      ...mobileControlMetrics.searchInput,
    ]) {
      assert.ok(control.height >= 44, `mobile control is at least 44px high: ${JSON.stringify(mobileControlMetrics)}`);
    }
    assert.ok(
      mobileControlMetrics.searchInput.length > 0 &&
        mobileControlMetrics.searchInput.every((input) => input.fontSize >= 16),
      `mobile search input resolves to at least 16px: ${JSON.stringify(mobileControlMetrics)}`,
    );
    console.log("[admin-role computed controls 320]", JSON.stringify(mobileControlMetrics));
    await page.evaluate(() => window.scrollTo(0, 0));
    await page.waitForFunction(() => window.scrollY === 0);
    await page.screenshot({
      path: path.join(ROOT, "test-results/admin-role/ui-320-list.png"),
      fullPage: true,
    });

    const dialog = page.getByRole("dialog", { name: /Confirmar cambio de rol|Activar usuario|Desactivar usuario/u });
    const patchCalls = async () =>
      page.evaluate(() =>
        window.__adminRoleMock.calls.filter(
          (call) => call.path.startsWith("/api/v1/admin/users/") && call.method === "PATCH",
        ),
      );
    const confirmButton = () =>
      page.getByRole("button", {
        name: /^(Confirmar cambio de rol|Activar usuario|Desactivar usuario)$/u,
      });
    const cancelButton = () => page.getByRole("button", { name: "Cancelar", exact: true });
    const busyButton = () => page.getByRole("button", { name: "Guardando…", exact: true });
    const closeDialogWithEscape = async () => {
      await page.keyboard.press("Escape");
      await dialog.waitFor({ state: "detached" });
    };

    const selfRole = usersRegion().getByLabel(/Rol de Ada Lovelace/u);
    const selfAction = usersRegion().getByRole("button", {
      name: /Desactivar a Ada Lovelace/u,
    });
    assert.equal(await selfRole.isDisabled(), true, "own role selector is disabled");
    assert.equal(await selfAction.isDisabled(), true, "own access action is disabled");
    assert.equal(
      await usersRegion().getByText("Tu cuenta: no puedes cambiar tu rol ni tu acceso.", { exact: true }).count(),
      1,
      "own-account restriction is visibly explained",
    );
    assert.equal((await patchCalls()).length, 0, "self restrictions issue no patch");

    const activateBruno = accessButton("Bruno Vega", "Activar");
    await activateBruno.click();
    await dialog.waitFor();
    assert.equal(await cancelButton().evaluate((element) => element === document.activeElement), true);
    assert.match(await dialog.innerText(), /Bruno Vega/u);
    assert.match(await dialog.innerText(), /bruno@example\.test/u);
    assert.match(await dialog.innerText(), /Gestor de catálogo se conservará/u);
    await closeDialogWithEscape();
    await page.waitForFunction(() => document.activeElement?.getAttribute("aria-label") === "Activar a Bruno Vega");
    assert.equal((await patchCalls()).length, 0, "cancel/Escape never mutates the user");

    const camilaRole = roleControl("Camila Soto");
    await camilaRole.selectOption("catalog_manager");
    await dialog.waitFor();
    assert.match(await dialog.innerText(), /Rol actual\s+Usuario/iu);
    assert.match(await dialog.innerText(), /Nuevo rol\s+Gestor de catálogo/iu);
    await cancelButton().click();
    await dialog.waitFor({ state: "detached" });
    assert.equal(await camilaRole.inputValue(), "user", "cancel restores the last server-confirmed role");
    assert.equal((await patchCalls()).length, 0, "role selection alone never mutates the user");
    assert.equal(await notification("Camila Soto ahora tiene el rol Gestor de catálogo.").count(), 0);

    await page.evaluate(() => {
      window.__adminRoleMock.nextUserPatchResponse = {
        id: 9,
        first_name: "Camila",
        last_name: "Soto",
        email: "camila@example.test",
        phone: "",
        birth_date: "1990-01-02",
        rut: "",
        role: "user",
        is_admin: false,
        is_active: true,
      };
    });
    await camilaRole.selectOption("catalog_manager");
    await dialog.waitFor();
    await confirmButton().click();
    const invalidResponseAlert = dialog.getByRole("alert");
    await invalidResponseAlert.waitFor();
    assert.match(await invalidResponseAlert.innerText(), /El servicio devolvió una respuesta no válida/u);
    assert.equal(await camilaRole.inputValue(), "user", "an unexpected response cannot update the confirmed row");
    assert.equal(await notification("Camila Soto ahora tiene el rol Gestor de catálogo.").count(), 0);
    await cancelButton().click();
    await dialog.waitFor({ state: "detached" });

    await page.setViewportSize({ width: 1360, height: 900 });
    await page.evaluate(() => window.scrollTo(0, 0));
    await page.waitForFunction(() => window.scrollY === 0);
    const row = usersRegion().locator("tbody tr").filter({ hasText: "Camila Soto" });
    const roleCell = row.locator('td[data-label="Rol"]');
    assert.equal(await roleCell.getByLabel("Rol de Camila Soto").count(), 1);
    assert.equal(await row.locator(".admin-users__actions select").count(), 0);
    const searchAndListPositions = () =>
      page.evaluate(() =>
        [".admin-search", ".admin-users-list"].map((selector) => {
          const element = document.querySelector(selector);
          return { selector, top: element?.getBoundingClientRect().top ?? null };
        }),
      );
    const positionsBeforeRoleChange = await searchAndListPositions();
    await page.screenshot({
      path: path.join(ROOT, "test-results/admin-role/ui-1360-list.png"),
      fullPage: true,
    });
    await camilaRole.selectOption("catalog_manager");
    await dialog.waitFor();
    await dialog.getByRole("heading", { name: "Confirmar cambio de rol" }).waitFor();
    assert.match(await dialog.innerText(), /Nuevo rol\s+Gestor de catálogo/iu);
    await page.waitForFunction(() => {
      const overlay = document.querySelector('[data-dialog-overlay="true"]');
      return overlay && Number(getComputedStyle(overlay).opacity) >= 0.99;
    });
    await page.screenshot({
      path: path.join(ROOT, "test-results/admin-role/ui-1360-dialog.png"),
      fullPage: false,
      animations: "disabled",
    });
    assert.equal(await cancelButton().isEnabled(), true);
    assert.equal(await confirmButton().isEnabled(), true);
    await confirmButton().click();
    await dialog.waitFor({ state: "detached" });
    const roleSuccessToast = notification("Camila Soto ahora tiene el rol Gestor de catálogo.");
    await roleSuccessToast.waitFor();
    assert.equal(await roleSuccessToast.count(), 1, "the role event owns one success notification");
    assert.equal(await page.locator(".admin-action-status").count(), 0, "success is not duplicated in a persistent banner");
    assert.deepEqual((await patchCalls()).at(-1).body, { role: "catalog_manager" });
    assert.deepEqual(
      await searchAndListPositions(),
      positionsBeforeRoleChange,
      "the event notification must not shift search or list position",
    );
    const roleFocus = await page.evaluate(() => ({
      isRoleControl: document.activeElement?.matches(".admin-users__role-label select") ?? false,
      labels: Array.from(document.activeElement?.labels ?? []).map((label) => label.textContent),
      active: document.activeElement?.outerHTML?.slice(0, 250),
      candidates: Array.from(document.querySelectorAll("[data-admin-user-focus-target]"))
        .filter((element) => element.getAttribute("data-admin-user-focus-target") === "9:role")
        .map((element) => ({
          html: element.outerHTML.slice(0, 180),
          display: getComputedStyle(element).display,
          visibility: getComputedStyle(element).visibility,
          rects: element.getClientRects().length,
        })),
    }));
    assert.equal(roleFocus.isRoleControl, true, `success returns focus to the row action: ${JSON.stringify(roleFocus)}`);
    assert.match(roleFocus.labels.join(" "), /Rol de Camila Soto/u);
    assert.equal(await camilaRole.inputValue(), "catalog_manager", "validated response updates the row");

    await page.setViewportSize({ width: 320, height: 844 });
    await page.evaluate(() => window.scrollTo(0, 0));
    await page.waitForFunction(() => window.scrollY === 0);
    await accessButton("Bruno Vega", "Activar").click();
    await dialog.waitFor();
    await dialog.getByRole("heading", { name: "¿Activar usuario?" }).waitFor();
    assert.match(await dialog.innerText(), /bruno@example\.test/u);
    await page.waitForFunction(() => {
      const overlay = document.querySelector('[data-dialog-overlay="true"]');
      return overlay && Number(getComputedStyle(overlay).opacity) >= 0.99;
    });
    await page.screenshot({
      path: path.join(ROOT, "test-results/admin-role/ui-320-dialog.png"),
      fullPage: false,
      animations: "disabled",
    });
    await confirmButton().click();
    await dialog.waitFor({ state: "detached" });
    const activation = (await patchCalls()).at(-1);
    assert.deepEqual(activation.body, { is_active: true }, "activation changes only is_active");
    const activationToast = notification("Bruno Vega volvió a tener acceso.");
    await activationToast.waitFor();
    assert.equal(await activationToast.count(), 1, "activation emits one event-owned success notification");
    assert.equal("role" in activation.body, false);
    assert.equal("password" in activation.body, false);
    assert.equal(await usersRegion().getByText("Activo", { exact: true }).count(), 4);
    assert.equal(await roleControl("Bruno Vega").inputValue(), "catalog_manager");
    await accessButton("Bruno Vega", "Desactivar").click();
    await dialog.waitFor();
    assert.match(await dialog.innerText(), /Su rol de Gestor de catálogo se conservará/u);
    await confirmButton().click();
    await dialog.waitFor({ state: "detached" });
    const deactivationToast = notification("Bruno Vega ahora está inactivo.");
    await deactivationToast.waitFor();
    assert.equal(await deactivationToast.count(), 1, "deactivation emits one event-owned success notification");
    assert.equal(await page.locator(".admin-action-status").count(), 0, "success is not duplicated in a persistent banner");
    assert.equal(
      await page.evaluate(() =>
        window.__adminRoleMock.calls.some(
          (call) => call.path === "/api/v1/admin/users/8" && call.method === "DELETE",
        ),
      ),
      true,
      "deactivation retains the guarded DELETE operation",
    );
    await accessButton("Bruno Vega", "Activar").waitFor();

    await page.evaluate(() => {
      window.__adminRoleMock.nextUserPatchError = { network: true };
    });
    await roleControl("Camila Soto").selectOption("admin");
    await dialog.waitFor();
    await confirmButton().click();
    const errorMessage = dialog.getByRole("alert");
    await errorMessage.waitFor();
    assert.match(await errorMessage.innerText(), /No pudimos conectar con el servicio/u);
    assert.equal(await cancelButton().isEnabled(), true, "cancel is restored after a failed request");
    assert.equal(await confirmButton().isEnabled(), true, "retry is available after a failed request");
    assert.equal(await roleControl("Camila Soto").inputValue(), "catalog_manager");
    await confirmButton().click();
    await dialog.waitFor({ state: "detached" });
    const retrySuccessToast = notification("Camila Soto ahora tiene el rol Administrador.");
    await retrySuccessToast.waitFor();
    assert.equal(await retrySuccessToast.count(), 1, "a successful retry emits one notification after the error");
    assert.deepEqual((await patchCalls()).at(-1).body, { role: "admin" });

    await page.evaluate(() => {
      window.__adminRoleMock.nextUserPatchError = {
        status: 409,
        error: {
          code: "conflict",
          message: "Conflict",
          details: { field: "role", reason: "last_active_admin" },
        },
      };
    });
    await roleControl("Diego Ríos").selectOption("catalog_manager");
    await dialog.waitFor();
    await confirmButton().click();
    await dialog.getByRole("alert").waitFor();
    assert.match(
      await dialog.getByRole("alert").innerText(),
      /Debe permanecer al menos una cuenta con rol de administrador activo/u,
    );
    await cancelButton().click();
    await dialog.waitFor({ state: "detached" });

    await page.evaluate(() => {
      window.__adminRoleMock.nextUserPatchError = {
        status: 409,
        error: {
          code: "conflict",
          message: "Conflict",
          details: { field: "user_id", reason: "self_modification" },
        },
      };
    });
    await roleControl("Diego Ríos").selectOption("catalog_manager");
    await dialog.waitFor();
    await confirmButton().click();
    await dialog.getByRole("alert").waitFor();
    assert.match(
      await dialog.getByRole("alert").innerText(),
      /No puedes cambiar el rol ni el acceso de tu propia cuenta/u,
    );
    await cancelButton().click();
    await dialog.waitFor({ state: "detached" });

    await page.evaluate(() => {
      window.__adminRoleMock.nextUserPatchError = {
        status: 403,
        error: { code: "permission_denied", message: "Permission changed" },
      };
    });
    await roleControl("Diego Ríos").selectOption("catalog_manager");
    await dialog.waitFor();
    await confirmButton().click();
    await dialog.waitFor({ state: "detached" });
    await page.waitForFunction(() => window.__adminRoleMock.sessionReads === 2);
    await roleControl("Diego Ríos").waitFor();
    assert.equal(
      await notification("Diego Ríos ahora tiene el rol Gestor de catálogo.").count(),
      0,
      "authorization refresh retires the stale mutation without a success announcement",
    );

    await page.evaluate(() => {
      window.__adminRoleMock.deferUserPatches = true;
    });
    await roleControl("Camila Soto").selectOption("catalog_manager");
    await dialog.waitFor();
    await confirmButton().click();
    await page.waitForFunction(() => window.__adminRoleMock.pendingUserPatches.length === 1);
    assert.equal(await cancelButton().isDisabled(), true, "busy dialog disables cancel");
    assert.equal(await busyButton().isDisabled(), true, "busy dialog disables duplicate submit");
    await page.keyboard.press("Escape");
    assert.equal(await dialog.count(), 1, "Escape cannot dismiss while sending");
    assert.equal((await patchCalls()).length, 9, "busy confirmation sends exactly one patch");
    await page.evaluate(() => window.__adminRoleMock.resolvePendingUserPatches());
    await dialog.waitFor({ state: "detached" });

    await page.evaluate(() => {
      window.__adminRoleMock.deferUserPatches = true;
    });
    const lateRoleToast = notification("Camila Soto ahora tiene el rol Usuario.");
    const lateRoleToastCountBefore = await lateRoleToast.count();
    await roleControl("Camila Soto").selectOption("user");
    await dialog.waitFor();
    await confirmButton().click();
    await page.waitForFunction(() => window.__adminRoleMock.pendingUserPatches.length === 1);
    await page.getByLabel("Buscar usuarios").fill("Bruno");
    await dialog.waitFor({ state: "detached" });
    await page.waitForFunction(() => document.activeElement?.id === "admin-users-title");
    await accessButton("Bruno Vega", "Activar").waitFor();
    await page.waitForFunction(() => window.__adminRoleMock.pendingUserPatches.length === 1);
    await page.evaluate(() => window.__adminRoleMock.resolvePendingUserPatches());
    await page.waitForTimeout(20);
    assert.equal(
      await lateRoleToast.count(),
      lateRoleToastCountBefore,
      "stale completion cannot announce success",
    );
    assert.equal(await roleControl("Camila Soto").count(), 0, "search retires the old row context");
    assert.equal(await roleControl("Bruno Vega").count(), 1);

    const layoutWidths = [];
    for (const width of [320, 390, 768, 1360, 1920]) {
      await page.setViewportSize({ width, height: 900 });
      const dimensions = await page.evaluate(() => ({
        viewport: window.innerWidth,
        document: document.documentElement.scrollWidth,
      }));
      assert.ok(
        dimensions.document <= dimensions.viewport,
        `users page has no document-level horizontal overflow at ${width}px (got ${dimensions.document}px)`,
      );
      layoutWidths.push(dimensions);
    }

    assert.deepEqual(blockedExternalRequests, [], "the memory fixture blocks every external request");
    await page.close();
    await context.close();
    console.log("[admin-role layout widths]", JSON.stringify(layoutWidths));
  },
);

test(
  "admin user lists refresh across mounted auth actors without stale private rows",
  { skip: !PLAYWRIGHT_MODULE || !EDGE_PATH, timeout: 120000 },
  async (t) => {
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
    t.after(async () => browser.close());

    const context = await browser.newContext({ serviceWorkers: "block" });
    const blockedExternalRequests = [];
    await context.route("**/*", async (route) => {
      const requestUrl = new URL(route.request().url());
      if (requestUrl.origin !== OFFLINE_ORIGIN) {
        blockedExternalRequests.push(requestUrl.origin);
        await route.abort();
        return;
      }
      if (requestUrl.pathname === "/admin-role-app.js") {
        await route.fulfill({
          status: 200,
          contentType: "text/javascript",
          body: assets.script,
        });
        return;
      }
      if (route.request().isNavigationRequest()) {
        await route.fulfill({ status: 200, contentType: "text/html", body: html });
        return;
      }
      await route.fulfill({ status: 204, body: "" });
    });

    const actorA = {
      id: 7,
      first_name: "Ada",
      last_name: "Lovelace",
      role: "admin",
    };
    const actorB = {
      id: 8,
      first_name: "Beatriz",
      last_name: "Admin B",
      role: "admin",
    };
    const usersA = [
      {
        id: 701,
        first_name: "Privado",
        last_name: "Admin A",
        email: "private-admin-a@example.test",
        phone: "",
        birth_date: "1990-01-02",
        rut: "",
        role: "catalog_manager",
        is_admin: false,
        is_active: true,
      },
    ];
    const usersB = [
      {
        id: 801,
        first_name: "Visible",
        last_name: "Admin B",
        email: "admin-b@example.test",
        phone: "",
        birth_date: "1990-01-02",
        rut: "",
        role: "user",
        is_admin: false,
        is_active: true,
      },
    ];
    const page = await context.newPage();
    page.on("pageerror", (error) => console.error("[admin-role actor pageerror]", error.stack ?? error));
    page.on("console", (message) => {
      if (message.type() === "error") console.error("[admin-role actor console]", message.text());
    });
    await page.setViewportSize({ width: 390, height: 844 });
    await page.addInitScript(installMemoryApi, {
      apiBaseUrl: API_BASE_URL,
      role: actorA.role,
      initialUsers: usersA,
      authHarness: true,
      sessionUser: actorA,
    });
    await page.goto(`${OFFLINE_ORIGIN}/admin/users`, { waitUntil: "domcontentloaded" });
    await page.locator("#admin-users-title").waitFor();
    await page.waitForFunction(() => typeof window.__adminRoleAuth?.login === "function");
    const usersRegion = () =>
      page.locator('[id^="responsive-data-list-"] [role="region"]:visible').first();
    const privateEmail = () =>
      usersRegion().getByText("private-admin-a@example.test", { exact: true });
    await privateEmail().waitFor();
    await page.evaluate(({ usersA, usersB }) => {
      window.__adminRoleMock.actorUsers = { 7: usersA, 8: usersB };
      window.__adminRoleMock.deferUsers = true;
      window.__adminRoleOriginalHeading = document.querySelector("#admin-users-title");
    }, { usersA, usersB });

    await page.getByLabel("Buscar usuarios").fill("private-admin-a");
    await page.waitForFunction(
      () => window.__adminRoleMock.pendingUsers.filter((request) => String(request.actorId) === "7").length === 1,
    );
    await page.evaluate(() => {
      window.__adminRoleMock.nextUserListError = {
        status: 503,
        error: { code: "temporary_unavailable", message: "Old actor list failed" },
      };
    });
    await page.getByLabel("Buscar usuarios").fill("private");
    await page.waitForFunction(
      () => window.__adminRoleMock.pendingUsers.filter((request) => String(request.actorId) === "7").length === 2,
    );
    await page.evaluate((nextActor) => {
      window.__adminRoleMock.sessionUser = nextActor;
      window.__adminRoleMock.deferLogin = true;
    }, actorB);
    await page.evaluate(() => {
      window.__adminRoleLoginPromise = window.__adminRoleAuth.login(
        "admin-b@example.test",
        "offline-test-password",
      );
    });
    await page.waitForFunction(() => window.__adminRoleMock.pendingLogin !== null);
    await page.waitForFunction(() => window.__adminRoleAuth.status === "checking");
    assert.equal(
      await privateEmail().count(),
      0,
      "old private rows are hidden during the pending AuthProvider actor switch",
    );
    assert.equal(
      await page.evaluate(() =>
        window.__adminRoleOriginalHeading === document.querySelector("#admin-users-title"),
      ),
      true,
      "the real AdminUsersPage remains mounted while the actor switch is pending",
    );
    await page.evaluate(async () => {
      await window.__adminRoleMock.resolveLogin();
      await window.__adminRoleLoginPromise;
    });
    await page.waitForFunction(
      () => window.__adminRoleMock.pendingUsers.some((request) => String(request.actorId) === "8"),
      null,
      { timeout: 5000 },
    );
    assert.equal(
      await privateEmail().count(),
      0,
      "private rows remain hidden after AuthProvider commits actor B",
    );
    assert.equal(
      await page.evaluate(() =>
        window.__adminRoleOriginalHeading === document.querySelector("#admin-users-title"),
      ),
      true,
      "the real AdminUsersPage heading stays mounted across AuthProvider login",
    );

    while (
      await page.evaluate(() =>
        window.__adminRoleMock.pendingUsers.some((request) => String(request.actorId) === "7"),
      )
    ) {
      await page.evaluate(() => window.__adminRoleMock.resolvePendingUsersForActor(7));
      assert.equal(
        await privateEmail().count(),
        0,
        "a delayed success or error from actor A cannot restore rows after actor B logs in",
      );
      assert.equal(
        await page.getByRole("alert").count(),
        0,
        "a delayed error from actor A cannot overwrite actor B's loading state",
      );
    }
    while (
      await page.evaluate(() =>
        window.__adminRoleMock.pendingUsers.some((request) => String(request.actorId) === "8"),
      )
    ) {
      await page.evaluate(() => window.__adminRoleMock.resolvePendingUsersForActor(8));
      assert.equal(
        await privateEmail().count(),
        0,
        "delayed list responses scoped to actor B never restore actor A rows",
      );
    }

    await page.evaluate(() => {
      window.__adminRoleMock.deferUsers = false;
    });
    await page.getByLabel("Buscar usuarios").fill("");
    await usersRegion().getByText("admin-b@example.test", { exact: true }).waitFor();
    assert.equal(
      await privateEmail().count(),
      0,
      "the newly authenticated admin recovers a fresh list for their own actor scope",
    );
    assert.deepEqual(blockedExternalRequests, [], "all auth and admin traffic stays in memory mocks");
    await page.close();
    await context.close();
  },
);

test(
  "catalog conflict reload and image removal clear stale action errors",
  { skip: !PLAYWRIGHT_MODULE || !EDGE_PATH, timeout: 120000 },
  async (t) => {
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
    t.after(async () => browser.close());

    const context = await browser.newContext({ serviceWorkers: "block" });
    const blockedExternalRequests = [];
    await context.route("**/*", async (route) => {
      const requestUrl = new URL(route.request().url());
      if (requestUrl.origin !== OFFLINE_ORIGIN) {
        blockedExternalRequests.push(requestUrl.origin);
        await route.abort();
        return;
      }
      if (requestUrl.pathname === "/admin-role-app.js") {
        await route.fulfill({
          status: 200,
          contentType: "text/javascript",
          body: assets.script,
        });
        return;
      }
      if (route.request().isNavigationRequest()) {
        await route.fulfill({ status: 200, contentType: "text/html", body: html });
        return;
      }
      await route.fulfill({ status: 204, body: "" });
    });

    const openEditor = async ({ initialSavedImage = false } = {}) => {
      const page = await context.newPage();
      await page.setViewportSize({ width: 1280, height: 900 });
      await page.addInitScript(installMemoryApi, {
        apiBaseUrl: API_BASE_URL,
        role: "catalog_manager",
        initialSavedImage,
      });
      await page.goto(`${OFFLINE_ORIGIN}/admin/guitars/mock-guitar/edit`, {
        waitUntil: "domcontentloaded",
      });
      await page.locator("#catalog-editor-title").waitFor();
      return page;
    };

    const conflictPage = await openEditor();
    await conflictPage.evaluate(() => {
      window.__adminRoleMock.nextRevisionPatchError = {
        status: 409,
        error: {
          code: "catalog_revision_stale",
          message: "Offline fixture stale revision",
        },
      };
    });
    await conflictPage.getByLabel("Modelo").fill("Unsaved local model");
    await conflictPage.getByRole("button", { name: "Guardar borrador", exact: true }).click();
    const conflictActionError = conflictPage.locator(".catalog-editor-actions [role=alert]");
    await conflictActionError.waitFor();
    const conflictDialog = conflictPage.getByRole("dialog", {
      name: "Revisar conflicto del borrador",
    });
    await conflictDialog.waitFor();
    assert.equal(await conflictActionError.count(), 1, "the 409 is exposed before reload");
    await conflictDialog.getByRole("button", { name: "Recargar borrador…" }).click();
    const reloadConfirmation = conflictPage.getByRole("dialog", {
      name: "Recargar el último borrador",
    });
    await reloadConfirmation.waitFor();
    await reloadConfirmation.getByRole("button", { name: "Confirmar y recargar" }).click();
    await conflictDialog.waitFor({ state: "detached" });
    const reloadToast = conflictPage
      .locator(".Toastify__toast")
      .filter({ hasText: "Se recargó el último borrador guardado." });
    await reloadToast.waitFor();
    assert.equal(await reloadToast.count(), 1, "reload emits exactly one success toast");
    const reloadActionErrorCount = await conflictPage
      .locator(".catalog-editor-actions [role=alert]")
      .count();
    assert.equal(await conflictPage.getByLabel("Modelo").inputValue(), "Mock Strat");
    await conflictPage.close();

    const imagePage = await openEditor({ initialSavedImage: true });
    await imagePage.evaluate(() => {
      window.__adminRoleMock.nextRevisionPatchError = {
        status: 409,
        error: {
          code: "catalog_identity_conflict",
          message: "Offline fixture identity conflict",
        },
      };
    });
    await imagePage.getByLabel("Modelo").fill("Unsaved model before image removal");
    await imagePage.getByRole("button", { name: "Guardar borrador", exact: true }).click();
    const imageActionError = imagePage.locator(".catalog-editor-actions [role=alert]");
    await imageActionError.waitFor();
    assert.equal(await imageActionError.count(), 1, "the failed save is exposed before removal");
    const codeField = imagePage.getByLabel("Código");
    assert.equal(
      await codeField.getAttribute("aria-invalid"),
      "true",
      "the identity conflict remains attached to its code field",
    );
    await imagePage.getByRole("button", { name: /Paso 3: Imagen/u }).click();
    const removeImage = imagePage.getByRole("button", {
      name: "Quitar imagen del borrador",
    });
    await removeImage.waitFor();
    await removeImage.click();
    const removeImageToast = imagePage
      .locator(".Toastify__toast")
      .filter({ hasText: "La imagen se quitará del catálogo cuando publiques este cambio." });
    await removeImageToast.waitFor();
    assert.equal(await removeImageToast.count(), 1, "image removal emits exactly one info toast");
    const removeImageActionErrorCount = await imagePage
      .locator(".catalog-editor-actions [role=alert]")
      .count();
    await imagePage.getByRole("button", { name: /Paso 1: Datos básicos/u }).click();
    assert.equal(
      await codeField.getAttribute("aria-invalid"),
      "true",
      "clearing the action error preserves the field-level identity conflict",
    );
    assert.deepEqual(
      { reload: reloadActionErrorCount, removeImage: removeImageActionErrorCount },
      { reload: 0, removeImage: 0 },
      "successful reload and image removal both clear the previous action error",
    );
    assert.deepEqual(blockedExternalRequests, [], "all browser traffic remains on offline mocks");
    await imagePage.close();
    await context.close();
  },
);
