import assert from "node:assert/strict";
import test from "node:test";
import { isPaddleLiveCheckoutEnabled } from "../src/lib/paddle-live-checkout.ts";

test("Production Live checkout is disabled unless explicitly enabled", () => {
  assert.equal(isPaddleLiveCheckoutEnabled("production", "production", undefined), false);
  assert.equal(isPaddleLiveCheckoutEnabled("production", "production", "false"), false);
  assert.equal(isPaddleLiveCheckoutEnabled("production", "production", "true"), true);
});

test("Production fails closed if either production environment marker is missing or mismatched", () => {
  assert.equal(isPaddleLiveCheckoutEnabled("production", undefined, "true"), false);
  assert.equal(isPaddleLiveCheckoutEnabled(undefined, "production", "true"), false);
  assert.equal(isPaddleLiveCheckoutEnabled("production", "sandbox", "true"), false);
  assert.equal(isPaddleLiveCheckoutEnabled("staging", "production", "true"), false);
});

test("Sandbox and development checkout remain unaffected by the Production gate", () => {
  assert.equal(isPaddleLiveCheckoutEnabled("staging", "sandbox", undefined), true);
  assert.equal(isPaddleLiveCheckoutEnabled("development", "sandbox", "false"), true);
  assert.equal(isPaddleLiveCheckoutEnabled(undefined, "sandbox", undefined), true);
  assert.equal(isPaddleLiveCheckoutEnabled(undefined, undefined, undefined), true);
});
