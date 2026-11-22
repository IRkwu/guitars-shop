import assert from "node:assert/strict";
import { test } from "node:test";
import {
  formatChileanMobile,
  fromMobileDigits,
  normalizeChileanMobile,
  toMobileDigits,
  validateEmail,
  validatePersonName,
  validatePhone,
} from "../src/shared/validation/userFieldRules.js";

test("person names", () => {
  for (const value of ["Ana", "María José", "O'Higgins", "Núñez-Ñandú"]) {
    assert.equal(validatePersonName(value), null);
  }
  for (const value of ["A", "A".repeat(51), "Ana3", "<b>", "   "]) {
    assert.match(validatePersonName(value), /letras/u);
  }
});

test("emails", () => {
  assert.equal(validateEmail("ana@dominio.cl"), null);
  for (const value of ["ana", "ana@", "ana@dominio", "@dominio.cl", "a b@x.cl", `${"a".repeat(250)}@x.cl`]) {
    assert.match(validateEmail(value), /correo válido|254/u);
  }
});

test("chilean mobiles", () => {
  for (const value of ["912345678", "+56912345678", "+56 9 1234 5678", "56912345678"]) {
    assert.equal(validatePhone(value), null);
    assert.equal(normalizeChileanMobile(value), "912345678");
  }
  for (const value of ["812345678", "9123", "abc912345678", "9-1234-5678"]) {
    assert.match(validatePhone(value), /celular chileno/u);
    assert.equal(normalizeChileanMobile(value), null);
  }
  assert.equal(formatChileanMobile("912345678"), "+56 9 1234 5678");
  assert.equal(formatChileanMobile("221234567"), "221234567");
});

test("mobile digits with fixed +56 9 prefix", () => {
  assert.equal(toMobileDigits("912345678"), "12345678");
  for (const value of ["221234567", "+56912345678", "9123", "", null, undefined]) {
    assert.equal(toMobileDigits(value), "");
  }
  assert.equal(fromMobileDigits("12345678"), "912345678");
  assert.equal(fromMobileDigits("1a2-3 4"), "91234");
  assert.equal(fromMobileDigits("123456789"), "912345678");
  assert.equal(fromMobileDigits("abc"), "");
  assert.equal(fromMobileDigits("+56 9 1234 5678"), "912345678");
  assert.equal(fromMobileDigits("56912345678"), "912345678");
  assert.equal(fromMobileDigits("912345678"), "912345678");
  assert.equal(fromMobileDigits("1234 5678"), "912345678");
  assert.equal(fromMobileDigits("912345678", "91234567"), "991234567");
  assert.equal(fromMobileDigits("123456789", "12345678"), "912345678");
  assert.equal(fromMobileDigits("+56 9 1234 5678", ""), "912345678");
  assert.equal(fromMobileDigits(""), "");
  assert.equal(validatePhone(fromMobileDigits("12345678")), null);
  assert.match(validatePhone(fromMobileDigits("1234")), /celular chileno/u);
});
