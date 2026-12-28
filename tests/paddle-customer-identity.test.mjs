import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

import {
  buildPaddleCustomerEmailHmac,
  buildPaddleCustomerLookupUrl,
  paddleCustomerSubscriptionRowsAreConsistent,
  paddleCustomersBelongToOwner,
  resolvePaddleCustomerLookup,
} from "../src/lib/paddle-customer-identity.ts";

const ownerId = "owner-a";
const otherOwnerId = "owner-b";
const customerId = "ctm_0123456789abcdefghijklmnop";
const email = "salon@example.com";
const apiBaseUrl = "https://sandbox-api.paddle.com";

function customerPayload(overrides = {}) {
  return {
    data: [{
      id: customerId,
      email,
      status: "active",
      ...overrides,
    }],
    meta: { pagination: { has_more: false } },
  };
}

const checkoutRoute = readFileSync(
  new URL("../src/routes/api/paddle/checkout-identity.ts", import.meta.url),
  "utf8",
);
const landingPage = readFileSync(
  new URL("../src/components/FebilyLandingPage.tsx", import.meta.url),
  "utf8",
);

test("builds an exact-email Paddle lookup including active and archived customers", () => {
  const value = buildPaddleCustomerLookupUrl(apiBaseUrl, email);
  assert.ok(value);
  const url = new URL(value);
  assert.equal(url.origin, apiBaseUrl);
  assert.equal(url.pathname, "/customers");
  assert.equal(url.searchParams.get("email"), email);
  assert.equal(url.searchParams.get("status"), "active,archived");
  assert.equal(url.searchParams.get("per_page"), "200");
  assert.equal(buildPaddleCustomerLookupUrl("http://evil.example", email), null);
});

test("resolves a complete exact-email result with an active customer", () => {
  assert.deepEqual(resolvePaddleCustomerLookup(customerPayload(), email), {
    ok: true,
    customerIds: [customerId],
  });
});

test("resolves archived customer records as well as active ones", () => {
  assert.deepEqual(
    resolvePaddleCustomerLookup(customerPayload({ status: "archived" }), email),
    { ok: true, customerIds: [customerId] },
  );
});

test("fails closed for wrong emails, malformed IDs, duplicate IDs, and incomplete pages", () => {
  assert.equal(resolvePaddleCustomerLookup(customerPayload({ email: "other@example.com" }), email).ok, false);
  assert.equal(resolvePaddleCustomerLookup(customerPayload({ id: "ctm_invalid" }), email).ok, false);
  assert.equal(resolvePaddleCustomerLookup(customerPayload({ status: "deleted" }), email).ok, false);
  assert.equal(resolvePaddleCustomerLookup({
    ...customerPayload(),
    data: [customerPayload().data[0], customerPayload().data[0]],
  }, email).ok, false);
  assert.equal(resolvePaddleCustomerLookup({
    ...customerPayload(),
    meta: { pagination: { has_more: true } },
  }, email).ok, false);
  assert.equal(resolvePaddleCustomerLookup({ data: [] }, email).ok, false);
});

test("creates a stable namespaced email HMAC without storing raw email", () => {
  const secret = "a-signing-secret-long-enough-to-be-safe-32-bytes";
  const first = buildPaddleCustomerEmailHmac(email, secret);
  const second = buildPaddleCustomerEmailHmac("  SALON@EXAMPLE.COM  ", secret);
  assert.equal(first, second);
  assert.match(first, /^[0-9a-f]{64}$/);
  assert.equal(buildPaddleCustomerEmailHmac(" ", secret), null);
  assert.equal(buildPaddleCustomerEmailHmac(email, "short"), null);
});

test("checks subscription history as a consistency signal without requiring a subscription for new customers", () => {
  assert.equal(paddleCustomerSubscriptionRowsAreConsistent([customerId], [], ownerId), true);
  assert.equal(paddleCustomerSubscriptionRowsAreConsistent(
    [customerId], [{ paddle_customer_id: customerId, user_id: ownerId }], ownerId,
  ), true);
  assert.equal(paddleCustomerSubscriptionRowsAreConsistent(
    [customerId], [{ paddle_customer_id: customerId, user_id: null }], ownerId,
  ), false);
  assert.equal(paddleCustomerSubscriptionRowsAreConsistent(
    [customerId], [{ paddle_customer_id: customerId, user_id: otherOwnerId }], ownerId,
  ), false);
});

test("allows reuse only when every existing Paddle customer maps exclusively to this Febily owner", () => {
  assert.equal(paddleCustomersBelongToOwner([], [], ownerId), true);
  assert.equal(paddleCustomersBelongToOwner(
    [customerId],
    [{ paddle_customer_id: customerId, user_id: ownerId }],
    ownerId,
  ), true);
  assert.equal(paddleCustomersBelongToOwner(
    [customerId],
    [{ paddle_customer_id: customerId, user_id: otherOwnerId }],
    ownerId,
  ), false);
  assert.equal(paddleCustomersBelongToOwner(
    [customerId],
    [{ paddle_customer_id: customerId, user_id: null }],
    ownerId,
  ), false);
  assert.equal(paddleCustomersBelongToOwner([customerId], [], ownerId), false);
  assert.equal(paddleCustomersBelongToOwner(
    [customerId],
    [
      { paddle_customer_id: customerId, user_id: ownerId },
      { paddle_customer_id: customerId, user_id: otherOwnerId },
    ],
    ownerId,
  ), false);
});

test("checkout identity fails closed unless the read-only Paddle customer lookup is configured", () => {
  assert.ok(checkoutRoute.includes('process.env["PADDLE_CUSTOMER_LOOKUP_API_KEY"]'));
  assert.ok(checkoutRoute.includes('from("paddle_customer_ownership")'));
  assert.ok(checkoutRoute.includes('from("paddle_checkout_identity_intents")'));
  assert.ok(checkoutRoute.includes("buildPaddleCustomerEmailHmac"));
  assert.ok(checkoutRoute.includes("resolvePaddleCustomerLookup"));
  assert.ok(checkoutRoute.includes("paddleCustomersBelongToOwner"));
  assert.ok(checkoutRoute.includes('"billing_customer_owner_conflict"'));
  const lookupExecution = checkoutRoute.indexOf("resolvePaddleCustomerLookup(customerLookupPayload");
  const signatureCreation = checkoutRoute.indexOf("const signature = createHmac");
  assert.ok(lookupExecution >= 0 && lookupExecution < signatureCreation);
});

test("Paddle Checkout cannot change the authenticated account email after preflight", () => {
  assert.ok(landingPage.includes("allowLogout: false"));
});

test("only an existing subscription redirects checkout to Dashboard; ownership conflicts remain on Pricing", () => {
  const conflictHandler = landingPage.slice(
    landingPage.indexOf("if (identityResponse.status === 409)"),
    landingPage.indexOf("if (!identityResponse.ok"),
  );
  assert.ok(conflictHandler.includes('identity.code === "subscription_already_exists"'));
  assert.equal((conflictHandler.match(/window\\.location\\.assign\\("\\/dashboard"\\)/g) ?? []).length, 1);
  assert.equal((conflictHandler.match(/window\\.location\\.assign\\("\\/setup"\\)/g) ?? []).length, 0);
  assert.match(conflictHandler, /setCheckoutError\(identity\.error/);
  assert.match(conflictHandler, /billing-identity failures must/);
  assert.ok(landingPage.includes('role="alert"'));
  assert.ok(landingPage.includes("Checkout paused for billing verification"));
  assert.ok(landingPage.includes("mailto:febilysupport@gmail.com"));
});
