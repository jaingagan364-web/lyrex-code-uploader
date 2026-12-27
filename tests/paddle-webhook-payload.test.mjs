import assert from "node:assert/strict";
import test from "node:test";

import { buildPaddleWebhookQueuePayload } from "../src/lib/paddle-webhook-payload.ts";

test("stores only the minimal verified Paddle fields needed by the worker", () => {
  const result = buildPaddleWebhookQueuePayload(
    {
      id: "sub_febily_123",
      customer_id: "ctm_febily_123",
      subscription_id: "sub_febily_123",
      transaction_id: "txn_febily_123",
      status: "active",
      custom_data: {
        user_id: "10000000-0000-4000-8000-000000000001",
        user_id_signature: "a".repeat(64),
      },
      current_billing_period: {
        starts_at: "2026-12-24T00:00:00Z",
        ends_at: "2027-01-24T00:00:00Z",
      },
      items: [{ status: "active", price: { id: "pri_starter" } }],
      customer: {
        email: "buyer@example.com",
        address: { postal_code: "10001" },
      },
    },
    "10000000-0000-4000-8000-000000000001",
    { ok: true, priceId: "pri_starter" },
  );

  assert.deepEqual(result, {
    version: 1,
    data: {
      id: "sub_febily_123",
      customer_id: "ctm_febily_123",
      subscription_id: "sub_febily_123",
      transaction_id: "txn_febily_123",
      status: "active",
      verified_user_id: "10000000-0000-4000-8000-000000000001",
      customer_email_hmac: null,
      price_id: "pri_starter",
      price_error: null,
      current_period_start: "2026-12-24T00:00:00.000Z",
      current_period_end: "2027-01-24T00:00:00.000Z",
    },
  });
  assert.equal(JSON.stringify(result).includes("buyer@example.com"), false);
  assert.equal(JSON.stringify(result).includes("user_id_signature"), false);
  assert.equal(JSON.stringify(result).includes("postal_code"), false);
  assert.equal(JSON.stringify(result).includes("items"), false);
});

test("preserves price-resolution failures for worker-side permanent quarantine", () => {
  const result = buildPaddleWebhookQueuePayload(
    { id: "sub_invalid", status: "active" },
    null,
    { ok: false, reason: "ambiguous_active_plan_prices" },
  );

  assert.equal(result.data.price_id, null);
  assert.equal(result.data.price_error, "ambiguous_active_plan_prices");
  assert.equal(result.data.verified_user_id, null);
  assert.equal(result.data.customer_email_hmac, null);
});

test("includes only an explicitly supplied keyed customer email digest", () => {
  const digest = "a".repeat(64);
  const result = buildPaddleWebhookQueuePayload(
    { id: "ctm_123" },
    null,
    null,
    digest,
  );

  assert.equal(result.data.customer_email_hmac, digest);
  assert.equal(JSON.stringify(result).includes("buyer@example.com"), false);
});

test("does not invent a plan price for events without subscription processing", () => {
  const result = buildPaddleWebhookQueuePayload(
    { id: "txn_123", status: "completed" },
    null,
    null,
  );

  assert.equal(result.data.price_id, null);
  assert.equal(result.data.price_error, null);
});
