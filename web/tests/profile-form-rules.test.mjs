import assert from "node:assert/strict";
import { test } from "node:test";
import {
  readPasswordErrors,
  readProfileChanges,
  readProfileErrors,
} from "../src/features/profile/model/profileFormRules.js";

const profile = { firstName: "Ana", lastName: "Soto", email: "ana@x.cl", phone: "221234567", birthDate: "1995-06-15" };
const form = { ...profile, phone: "221234567", currentPassword: "" };

test("no changes is reported before asking for the password", () => {
  assert.deepEqual(readProfileErrors(form, profile), {});
  assert.deepEqual(readProfileChanges(form, profile), {});
});

test("any change requires the current password", () => {
  const edited = { ...form, firstName: "Ana María" };
  assert.match(readProfileErrors(edited, profile).currentPassword, /contraseña actual/u);
  const withPassword = { ...edited, currentPassword: "secret-1" };
  assert.deepEqual(readProfileErrors(withPassword, profile), {});
  assert.deepEqual(readProfileChanges(withPassword, profile), { firstName: "Ana María", currentPassword: "secret-1" });
});

test("rules apply to changed fields; legacy phone is only checked when changed", () => {
  const edited = { ...form, firstName: "Ana3", email: "ana@", phone: "abc", currentPassword: "x" };
  const errors = readProfileErrors(edited, profile);
  assert.ok(errors.firstName && errors.email && errors.phone);
  const nameOnly = { ...form, lastName: "Pérez", currentPassword: "x" };
  assert.deepEqual(readProfileErrors(nameOnly, profile), {});
});

test("birth date is never sent", () => {
  const edited = { ...form, birthDate: "2000-01-01", firstName: "Eva", currentPassword: "x" };
  assert.equal("birthDate" in readProfileChanges(edited, profile), false);
});

test("password dialog rules", () => {
  assert.deepEqual(
    Object.keys(readPasswordErrors({ currentPassword: "", password: "", passwordConfirmation: "" })).sort(),
    ["currentPassword", "password"],
  );
  assert.match(readPasswordErrors({ currentPassword: "a", password: "short", passwordConfirmation: "short" }).password, /8/u);
  assert.match(
    readPasswordErrors({ currentPassword: "a", password: "long-enough", passwordConfirmation: "different" }).passwordConfirmation,
    /no coinciden/u,
  );
  assert.deepEqual(readPasswordErrors({ currentPassword: "a", password: "long-enough", passwordConfirmation: "long-enough" }), {});
});
