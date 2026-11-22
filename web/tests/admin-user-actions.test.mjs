import test from "node:test";
import assert from "node:assert/strict";
import { userAccessPatch } from "../src/features/admin/model/userAccessActions.js";

test("activar no sobrescribe rol ni contraseña", () => {
  assert.deepEqual(userAccessPatch({ type: "activate" }), { isActive: true });
  assert.deepEqual(userAccessPatch({ type: "role", nextRole: "catalog_manager" }), {
    role: "catalog_manager",
  });
  assert.throws(() => userAccessPatch({ type: "role", nextRole: "owner" }), TypeError);
  assert.deepEqual(userAccessPatch({ type: "deactivate" }), { isActive: false });
  assert.throws(() => userAccessPatch({ type: "unknown" }), TypeError);
});
