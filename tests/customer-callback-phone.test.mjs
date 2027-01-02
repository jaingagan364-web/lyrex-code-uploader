import assert from "node:assert/strict";
import test from "node:test";

import { normalizeCustomerPhone } from "../src/lib/customer-callback-phone.ts";

test("normalizes US callback numbers to E.164", () => {
  assert.deepEqual(normalizeCustomerPhone("415-555-1212"), {
    ok: true,
    phone: "+14155551212",
  });
  assert.deepEqual(normalizeCustomerPhone("+1 (415) 555-1212"), {
    ok: true,
    phone: "+14155551212",
  });
});

test("accepts international E.164 numbers only with an explicit country calling code", () => {
  assert.deepEqual(normalizeCustomerPhone("+91 93402 86449"), {
    ok: true,
    phone: "+919340286449",
  });
  assert.deepEqual(normalizeCustomerPhone("+44 20 7946 0958"), {
    ok: true,
    phone: "+442079460958",
  });
  // Without an explicit +91, these digits are interpreted as a US number
  // for this US-serving business and must fail US/NANP validation.
  assert.deepEqual(normalizeCustomerPhone("93402 86449"), {
    ok: false,
    reason: "invalid",
  });
  // The same 10 digits without +91 are treated as a US number. The 028
  // exchange prefix is invalid under NANP; an explicit +91 makes the number
  // unambiguous and valid as an international E.164 callback number.
  assert.deepEqual(normalizeCustomerPhone("9340286449"), {
    ok: false,
    reason: "invalid",
  });
  assert.deepEqual(normalizeCustomerPhone("+919340286449"), {
    ok: true,
    phone: "+919340286449",
  });
});

test("rejects malformed international numbers and incomplete local numbers", () => {
  for (const value of ["+0 12345678", "+91 123", "+1234567", "934026649", "not a number"]) {
    assert.equal(normalizeCustomerPhone(value).ok, false, value);
  }
});

test("keeps the fictional staging callback fixture gated to its isolated test path", () => {
  assert.deepEqual(normalizeCustomerPhone("202-555-0143"), {
    ok: false,
    reason: "reserved_example",
  });
  assert.deepEqual(normalizeCustomerPhone("202-555-0143", true), {
    ok: true,
    phone: "+12025550143",
  });
});
