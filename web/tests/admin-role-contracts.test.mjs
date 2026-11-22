import test from "node:test";
import assert from "node:assert/strict";
import {
  USER_ROLES,
  USER_ROLE_LABELS,
  isKnownUserRole,
  permissionsForRole,
} from "../src/features/auth/model/roles.js";
import { mapUserRead } from "../src/features/auth/model/userMappers.js";
import {
  mapAdminUser,
  toAdminUserPatchPayload,
} from "../src/features/admin/model/adminMappers.js";
import {
  notifyAuthorizationDenied,
  registerAuthorizationHandler,
} from "../src/shared/api/authorization.js";
import { advanceAuthEpoch, getAuthEpoch } from "../src/shared/api/unauthorized.js";
import { createServer } from "vite";
import { fileURLToPath } from "node:url";

const userPayload = (role, overrides = {}) => ({
  id: 7,
  first_name: "Ada",
  last_name: "Lovelace",
  email: "ada@example.test",
  phone: "+56912345678",
  birth_date: "1990-01-02",
  rut: "12.345.678-9",
  role,
  ...overrides,
});

const adminUserPayload = (role, isAdmin, overrides = {}) => ({
  ...userPayload(role),
  phone: "",
  rut: "",
  is_admin: isAdmin,
  is_active: true,
  ...overrides,
});

test("the closed role set derives the fixed capabilities", () => {
  assert.deepEqual(USER_ROLES, ["user", "catalog_manager", "admin"]);
  assert.deepEqual(USER_ROLE_LABELS, {
    user: "Usuario",
    catalog_manager: "Gestor de catálogo",
    admin: "Administrador",
  });
  assert.equal(isKnownUserRole("catalog_manager"), true);
  assert.equal(isKnownUserRole("owner"), false);
  assert.deepEqual(permissionsForRole("catalog_manager"), {
    canAccessAdmin: true,
    canManageCatalog: true,
    canManageUsers: false,
    canManageCommerce: false,
  });
  assert.deepEqual(permissionsForRole("admin"), {
    canAccessAdmin: true,
    canManageCatalog: true,
    canManageUsers: true,
    canManageCommerce: true,
  });
  assert.deepEqual(permissionsForRole("user"), {
    canAccessAdmin: false,
    canManageCatalog: false,
    canManageUsers: false,
    canManageCommerce: false,
  });
  assert.equal(permissionsForRole("owner").canAccessAdmin, false);
});

test("session and admin user mappers accept catalog managers and reject invalid roles", () => {
  assert.equal(mapUserRead(userPayload("catalog_manager")).role, "catalog_manager");
  assert.equal(
    mapAdminUser(adminUserPayload("catalog_manager", false)).role,
    "catalog_manager"
  );
  assert.throws(() => mapUserRead(userPayload("owner")), /role/i);
  assert.throws(() => mapAdminUser(adminUserPayload("owner", false)), /role/i);
  assert.throws(() => mapAdminUser(adminUserPayload("admin", false)), /role/i);
  assert.throws(() => mapAdminUser(adminUserPayload("user", true)), /role/i);
});

test("admin user PATCH preserves role as role instead of deriving is_admin", () => {
  assert.deepEqual(toAdminUserPatchPayload({ role: "catalog_manager" }), {
    role: "catalog_manager",
  });
});

test("authorization notifications ignore stale epochs and unregister cleanly", () => {
  let calls = 0;
  const unregister = registerAuthorizationHandler(() => {
    calls += 1;
  });
  const currentEpoch = getAuthEpoch();

  advanceAuthEpoch();
  assert.equal(notifyAuthorizationDenied(currentEpoch), false);
  assert.equal(calls, 0);
  assert.equal(notifyAuthorizationDenied(getAuthEpoch()), true);
  assert.equal(calls, 1);

  unregister();
  assert.equal(notifyAuthorizationDenied(getAuthEpoch()), true);
  assert.equal(calls, 1);
});

test("authorization handlers cannot replace request errors with sync or async failures", async () => {
  const unregisterSync = registerAuthorizationHandler(() => {
    throw new Error("sync refresh failure");
  });
  const unregisterAsync = registerAuthorizationHandler(async () => {
    throw new Error("async refresh failure");
  });

  assert.doesNotThrow(() => notifyAuthorizationDenied(getAuthEpoch()));
  await new Promise((resolve) => setImmediate(resolve));

  unregisterSync();
  unregisterAsync();
});

test("the API client notifies only current administrative 403s and preserves the request error", async () => {
  const previousApiBaseUrl = process.env.VITE_API_BASE_URL;
  process.env.VITE_API_BASE_URL = "http://api.test";
  const originalFetch = globalThis.fetch;
  let requestCount = 0;
  let refreshCount = 0;
  let staleNextResponse = false;
  let nextResponseStatus = 403;
  let server;

  try {
    server = await createServer({
      configFile: false,
      root: fileURLToPath(new URL("../", import.meta.url)),
      optimizeDeps: { include: [], noDiscovery: true },
      server: { middlewareMode: true, watch: null, hmr: false },
      appType: "custom",
    });
    const [{ apiRequest }, authorization, unauthorized] = await Promise.all([
      server.ssrLoadModule("/src/shared/api/apiClient.js"),
      server.ssrLoadModule("/src/shared/api/authorization.js"),
      server.ssrLoadModule("/src/shared/api/unauthorized.js"),
    ]);
    const unregister = authorization.registerAuthorizationHandler(async () => {
      refreshCount += 1;
      throw new Error("session refresh failed");
    });

    globalThis.fetch = async () => {
      requestCount += 1;
      if (staleNextResponse) {
        staleNextResponse = false;
        unauthorized.advanceAuthEpoch();
      }
      return new Response(
        JSON.stringify({
          error: {
            code: nextResponseStatus === 401 ? "unauthorized" : "csrf_rejected",
            message:
              nextResponseStatus === 401
                ? "Original unauthorized error"
                : "Original forbidden error",
          },
        }),
        { status: nextResponseStatus, headers: { "Content-Type": "application/json" } }
      );
    };

    await assert.rejects(
      apiRequest("/api/v1/admin/users", { method: "PATCH", body: { role: "user" } }),
      (error) => error.status === 403 && error.message === "Original forbidden error"
    );
    await new Promise((resolve) => setImmediate(resolve));
    assert.equal(refreshCount, 1);
    assert.equal(requestCount, 1, "the failed mutation must not be replayed");

    await assert.rejects(
      apiRequest("/api/v1/catalog/items", { method: "GET" }),
      (error) => error.status === 403 && error.message === "Original forbidden error"
    );
    assert.equal(refreshCount, 1, "a non-administrative 403 must not refresh the session");

    staleNextResponse = true;
    await assert.rejects(
      apiRequest("/api/v1/admin/users", { method: "GET" }),
      (error) => error.status === 403 && error.message === "Original forbidden error"
    );
    await new Promise((resolve) => setImmediate(resolve));
    assert.equal(refreshCount, 1, "a 403 from a stale auth epoch must not refresh the new session");

    nextResponseStatus = 401;
    await assert.rejects(
      apiRequest("/api/v1/admin/users", { method: "GET" }),
      (error) => error.status === 401 && error.message === "Original unauthorized error"
    );
    assert.equal(refreshCount, 1, "401 must remain on the existing unauthorized flow");
    assert.equal(requestCount, 4, "the API client must issue exactly one request per call");
    unregister();
  } finally {
    globalThis.fetch = originalFetch;
    if (server) await server.close();
    if (previousApiBaseUrl === undefined) delete process.env.VITE_API_BASE_URL;
    else process.env.VITE_API_BASE_URL = previousApiBaseUrl;
  }
});
