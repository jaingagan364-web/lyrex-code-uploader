import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

import {
  getPaddleApiBaseUrl,
  resolvePaddlePortalUrl,
} from "../src/lib/paddle-customer-portal.ts";

const customerId = "ctm_0123456789abcdefghijklmnop";
const subscriptionId = "sub_0123456789abcdefghijklmnop";
const manageUrl = "https://customer-portal.paddle.com/session?action=view_subscription";
const cancelUrl = "https://customer-portal.paddle.com/session?action=cancel_subscription";

const customerPortalRoute = readFileSync(
  new URL("../src/routes/api/paddle/customer-portal.ts", import.meta.url),
  "utf8",
);

function payload(overrides = {}) {
  return {
    data: {
      customer_id: customerId,
      urls: {
        subscriptions: [
          {
            id: subscriptionId,
            view_subscription: manageUrl,
            cancel_subscription: cancelUrl,
          },
        ],
      },
      ...overrides,
    },
  };
}

test("Production only uses the Paddle live API with an explicit production setting", () => {
  assert.equal(getPaddleApiBaseUrl("production", "production"), "https://api.paddle.com");
  assert.equal(getPaddleApiBaseUrl("production", "sandbox"), null);
  assert.equal(getPaddleApiBaseUrl("production", undefined), null);
});

test("Netlify Preview uses Paddle Sandbox even without Vercel environment variables", () => {
  assert.equal(getPaddleApiBaseUrl(undefined, "sandbox", "preview", true), "https://sandbox-api.paddle.com");
  assert.equal(getPaddleApiBaseUrl(undefined, "production", "preview", true), null);
  assert.equal(getPaddleApiBaseUrl("production", "sandbox", "preview", true), "https://sandbox-api.paddle.com");
});

test("Netlify Preview uses the Paddle Sandbox API without Vercel environment variables", () => {
  assert.equal(getPaddleApiBaseUrl(undefined, "sandbox", "preview", true), "https://sandbox-api.paddle.com");
  assert.equal(getPaddleApiBaseUrl(undefined, "production", "preview", true), null);
  assert.equal(getPaddleApiBaseUrl("production", "sandbox", "preview", true), "https://sandbox-api.paddle.com");
});

test("Vercel's environment remains authoritative over a conflicting app fallback", () => {
  assert.equal(getPaddleApiBaseUrl("preview", "sandbox", "production"), "https://sandbox-api.paddle.com");
  assert.equal(getPaddleApiBaseUrl("preview", "production", "production"), null);
  assert.equal(getPaddleApiBaseUrl("production", "production", "preview"), "https://api.paddle.com");
});

test("Cloudflare Staging uses the Paddle Sandbox API", () => {
  assert.equal(getPaddleApiBaseUrl(undefined, "sandbox", "staging"), "https://sandbox-api.paddle.com");
  assert.equal(getPaddleApiBaseUrl(undefined, "production", "staging"), null);
});

test("Preview and development only use the Paddle sandbox API", () => {
  assert.equal(getPaddleApiBaseUrl("preview", "sandbox"), "https://sandbox-api.paddle.com");
  assert.equal(getPaddleApiBaseUrl("development", "sandbox"), "https://sandbox-api.paddle.com");
  assert.equal(getPaddleApiBaseUrl("preview", "production"), null);
  assert.equal(getPaddleApiBaseUrl("production", "sandbox"), null);
  assert.equal(getPaddleApiBaseUrl("other", "sandbox"), null);
});

test("returns the Paddle manage link only for the expected customer and subscription", () => {
  assert.equal(resolvePaddlePortalUrl(payload(), customerId, subscriptionId, "manage"), manageUrl);
  assert.equal(resolvePaddlePortalUrl(payload(), customerId, subscriptionId, "cancel"), cancelUrl);
  assert.equal(resolvePaddlePortalUrl(payload(), "ctm_wrong", subscriptionId, "manage"), null);
  assert.equal(resolvePaddlePortalUrl(payload(), customerId, "sub_wrong", "manage"), null);
});

test("rejects mismatched, missing, ambiguous, insecure, and non-Paddle links", () => {
  assert.equal(resolvePaddlePortalUrl(payload({ customer_id: "ctm_wrong" }), customerId, subscriptionId, "manage"), null);
  assert.equal(resolvePaddlePortalUrl({ data: { customer_id: customerId, urls: {} } }, customerId, subscriptionId, "manage"), null);
  assert.equal(
    resolvePaddlePortalUrl(
      { data: { customer_id: customerId, urls: { subscriptions: [
        { id: subscriptionId, view_subscription: manageUrl },
        { id: subscriptionId, view_subscription: manageUrl },
      ] } } },
      customerId,
      subscriptionId,
      "manage",
    ),
    null,
  );
  assert.equal(
    resolvePaddlePortalUrl(
      { data: { customer_id: customerId, urls: { subscriptions: [
        { id: subscriptionId, view_subscription: "http://customer-portal.paddle.com/session" },
      ] } } },
      customerId,
      subscriptionId,
      "manage",
    ),
    null,
  );
  assert.equal(
    resolvePaddlePortalUrl(
      { data: { customer_id: customerId, urls: { subscriptions: [
        { id: subscriptionId, view_subscription: "https://evil.example/session" },
      ] } } },
      customerId,
      subscriptionId,
      "manage",
    ),
    null,
  );
});

test("rejects Paddle-looking URLs with deceptive hostnames or URL credentials", () => {
  for (const unsafeUrl of [
    "https://paddle.com.evil.example/session",
    "https://customer-portal.paddle.com.evil.example/session",
    "https://user@customer-portal.paddle.com/session",
    "https://customer-portal.paddle.com:8443/session",
    "https://customer-portal.paddle.com/session#fragment",
  ]) {
    assert.equal(
      resolvePaddlePortalUrl(
        payload({
          urls: {
            subscriptions: [
              { id: subscriptionId, view_subscription: unsafeUrl },
            ],
          },
        }),
        customerId,
        subscriptionId,
        "manage",
      ),
      null,
      unsafeUrl,
    );
  }
});

test("preserves Paddle's temporary authenticated token in a valid HTTPS portal link", () => {
  const authenticatedUrl =
    "https://customer-portal.paddle.com/cpl_example?action=view_subscription&subscription_id=" +
    subscriptionId +
    "&token=temporary-token";

  assert.equal(
    resolvePaddlePortalUrl(
      {
        data: {
          customer_id: customerId,
          urls: {
            subscriptions: [
              { id: subscriptionId, view_subscription: authenticatedUrl },
            ],
          },
        },
      },
      customerId,
      subscriptionId,
      "manage",
    ),
    authenticatedUrl,
  );
});
test("customer portal rejects any different owner without a fixed row cap", () => {
  assert.match(
    customerPortalRoute,
    /\.from\("subscriptions"\)[\s\S]*?\.eq\("paddle_customer_id", customerId\)[\s\S]*?\.not\("user_id", "is", null\)[\s\S]*?\.neq\("user_id", user\.id\)[\s\S]*?\.limit\(1\)/,
  );
  assert.doesNotMatch(customerPortalRoute, /\.limit\(100\)/);
});

