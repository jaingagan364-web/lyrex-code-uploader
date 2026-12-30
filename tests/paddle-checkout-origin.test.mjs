import assert from "node:assert/strict";
import test from "node:test";
import { isPaddleCheckoutOriginAllowed } from "../src/lib/paddle-checkout-origin.ts";

const canonical = "https://www.febily.com";

test("Paddle Live checkout accepts only the configured canonical HTTPS origin", () => {
  assert.equal(
    isPaddleCheckoutOriginAllowed(canonical, canonical, "production"),
    true,
  );
  assert.equal(
    isPaddleCheckoutOriginAllowed("https://www.febily.com/", canonical, "production"),
    true,
  );
});

test("Paddle Live checkout rejects temporary Worker and other origins", () => {
  assert.equal(
    isPaddleCheckoutOriginAllowed(
      "https://febily-production.hmmshut.workers.dev",
      canonical,
      "production",
    ),
    false,
  );
  assert.equal(
    isPaddleCheckoutOriginAllowed("https://febily.com", canonical, "production"),
    false,
  );
  assert.equal(
    isPaddleCheckoutOriginAllowed("https://evil.example", canonical, "production"),
    false,
  );
});

test("Paddle Live checkout fails closed when origin or canonical URL is missing or invalid", () => {
  assert.equal(isPaddleCheckoutOriginAllowed(null, canonical, "production"), false);
  assert.equal(isPaddleCheckoutOriginAllowed(canonical, undefined, "production"), false);
  assert.equal(isPaddleCheckoutOriginAllowed("not-a-url", canonical, "production"), false);
  assert.equal(isPaddleCheckoutOriginAllowed("http://www.febily.com", canonical, "production"), false);
  assert.equal(isPaddleCheckoutOriginAllowed(canonical, "http://www.febily.com", "production"), false);
});

test("Paddle Sandbox checkout is not restricted to the Production canonical origin", () => {
  assert.equal(
    isPaddleCheckoutOriginAllowed(
      "https://febily-staging-preview.hmmshut.workers.dev",
      canonical,
      "sandbox",
    ),
    true,
  );
  assert.equal(isPaddleCheckoutOriginAllowed(null, undefined, "sandbox"), true);
});
