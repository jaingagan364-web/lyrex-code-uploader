import assert from "node:assert/strict";
import { createHmac } from "node:crypto";
import test from "node:test";

import { createPaddleWebhookHandler } from "../src/lib/paddle-webhook-handler.ts";
import { buildPaddleCustomerEmailHmac } from "../src/lib/paddle-customer-identity.ts";

const nowMilliseconds = 1_800_000_000_000;
const nowSeconds = Math.floor(nowMilliseconds / 1000);
const webhookSecret = "synthetic-paddle-webhook-secret";
const identitySecret = "synthetic-checkout-identity-signing-secret-with-more-than-32-bytes";
const userId = "10000000-0000-4000-8000-000000000001";
const eventId = `evt_${"a".repeat(26)}`;
const priceId = "pri_febily_starter";

function hmac(secret, value) {
  return createHmac("sha256", secret).update(value).digest("hex");
}

function makeEvent(overrides = {}) {
  const userSignature = hmac(identitySecret, `febily:checkout-user:v1:${userId}`);
  return {
    event_id: eventId,
    event_type: "subscription.created",
    occurred_at: "2026-12-24T08:00:00.000Z",
    data: {
      id: "sub_febily_test_123",
      customer_id: "ctm_febily_test_123",
      transaction_id: "txn_febily_test_123",
      status: "active",
      custom_data: { user_id: userId, user_id_signature: userSignature },
      current_billing_period: {
        starts_at: "2026-12-24T00:00:00Z",
        ends_at: "2027-01-24T00:00:00Z",
      },
      items: [{ status: "active", price: { id: priceId } }],
      customer: {
        email: "buyer@example.com",
        address: { postal_code: "10001" },
      },
    },
    ...overrides,
  };
}

function makeRequest(event = makeEvent(), secret = webhookSecret) {
  const rawBody = typeof event === "string" ? event : JSON.stringify(event);
  const signature = hmac(secret, `${nowSeconds}:${rawBody}`);
  return new Request("https://febily.example/api/paddle/webhook", {
    method: "POST",
    headers: { "paddle-signature": `ts=${nowSeconds};h1=${signature}` },
    body: rawBody,
  });
}

function createDependencies(enqueueEvent, envOverrides = {}) {
  return {
    env: {
      PADDLE_WEBHOOK_SECRET: webhookSecret,
      PADDLE_IDENTITY_SIGNING_SECRET: identitySecret,
      PADDLE_PRICE_STARTER: priceId,
      ...envOverrides,
    },
    enqueueEvent,
    nowMilliseconds: () => nowMilliseconds,
  };
}

test("verifies, minimizes, and durably enqueues a Paddle subscription before returning HTTP 200", async () => {
  const calls = [];
  const handler = createPaddleWebhookHandler(createDependencies(async (args) => {
    calls.push(args);
    return { data: "queued", error: null };
  }));

  const response = await handler(makeRequest());
  assert.equal(response.status, 200);
  assert.deepEqual(await response.json(), { received: true, queued: true });
  assert.equal(calls.length, 1);
  assert.deepEqual(calls[0], {
    p_event_id: eventId,
    p_event_type: "subscription.created",
    p_occurred_at: "2026-12-24T08:00:00.000Z",
    p_payload: {
      version: 1,
      data: {
        id: "sub_febily_test_123",
        customer_id: "ctm_febily_test_123",
        subscription_id: null,
        transaction_id: "txn_febily_test_123",
        status: "active",
        verified_user_id: userId,
        customer_email_hmac: null,
        price_id: priceId,
        price_error: null,
        current_period_start: "2026-12-24T00:00:00.000Z",
        current_period_end: "2027-01-24T00:00:00.000Z",
      },
    },
  });
  assert.equal(JSON.stringify(calls[0]).includes("buyer@example.com"), false);
  assert.equal(JSON.stringify(calls[0]).includes("user_id_signature"), false);
  assert.equal(JSON.stringify(calls[0]).includes("postal_code"), false);
});

test("acknowledges duplicate and already-processed events without creating another ledger row", async () => {
  for (const result of ["duplicate", "processed"]) {
    let calls = 0;
    const handler = createPaddleWebhookHandler(createDependencies(async () => {
      calls += 1;
      return { data: result, error: null };
    }));
    const response = await handler(makeRequest());
    assert.equal(response.status, 200);
    assert.deepEqual(await response.json(), { received: true, duplicate: true });
    assert.equal(calls, 1);
  }
});

test("acknowledges unsupported Paddle event types without putting them in the billing queue", async () => {
  let calls = 0;
  const handler = createPaddleWebhookHandler(createDependencies(async () => {
    calls += 1;
    return { data: "queued", error: null };
  }));

  const response = await handler(makeRequest(makeEvent({ event_type: "business.created" })));
  assert.equal(response.status, 200);
  assert.deepEqual(await response.json(), { received: true, ignored: true });
  assert.equal(calls, 0);
});

test("queues customer.created with only a keyed email digest and no raw email", async () => {
  const customerId = `ctm_${"c".repeat(26)}`;
  const customerEmail = "Buyer@Example.com";
  let queuedPayload;
  const handler = createPaddleWebhookHandler(createDependencies(async (args) => {
    queuedPayload = args.p_payload;
    return { data: "queued", error: null };
  }));
  const event = makeEvent({
    event_type: "customer.created",
    data: { id: customerId, email: customerEmail, status: "active", custom_data: null },
  });
  const response = await handler(makeRequest(event));
  assert.equal(response.status, 200);
  assert.deepEqual(await response.json(), { received: true, queued: true });
  assert.equal(queuedPayload.data.id, customerId);
  assert.equal(queuedPayload.data.customer_id, null);
  assert.equal(queuedPayload.data.verified_user_id, null);
  assert.equal(queuedPayload.data.customer_email_hmac, buildPaddleCustomerEmailHmac(customerEmail, identitySecret));
  assert.equal(JSON.stringify(queuedPayload).includes(customerEmail), false);
});

test("queues transaction.ready only with its HMAC-verified Febily owner", async () => {
  const customerId = `ctm_${"c".repeat(26)}`;
  const transactionId = `txn_${"t".repeat(26)}`;
  let queuedPayload;
  const handler = createPaddleWebhookHandler(createDependencies(async (args) => {
    queuedPayload = args.p_payload;
    return { data: "queued", error: null };
  }));
  const event = makeEvent({
    event_type: "transaction.ready",
    data: {
      id: transactionId, customer_id: customerId, status: "ready",
      custom_data: {
        user_id: userId,
        user_id_signature: hmac(identitySecret, `febily:checkout-user:v1:${userId}`),
      },
    },
  });
  const response = await handler(makeRequest(event));
  assert.equal(response.status, 200);
  assert.deepEqual(await response.json(), { received: true, queued: true });
  assert.equal(queuedPayload.data.id, transactionId);
  assert.equal(queuedPayload.data.customer_id, customerId);
  assert.equal(queuedPayload.data.verified_user_id, userId);
  assert.equal(queuedPayload.data.customer_email_hmac, null);
});

test("rejects a malformed customer.created email instead of queuing an uncorrelatable event", async () => {
  let calls = 0;
  const handler = createPaddleWebhookHandler(createDependencies(async () => {
    calls += 1;
    return { data: "queued", error: null };
  }));
  const response = await handler(makeRequest(makeEvent({
    event_type: "customer.created",
    data: { id: `ctm_${"c".repeat(26)}`, email: "  " },
  })));
  assert.equal(response.status, 400);
  assert.equal(calls, 0);
});

test("does not trust a UUID-shaped checkout owner with an invalid identity HMAC", async () => {
  const event = makeEvent();
  event.data.custom_data.user_id_signature = "f".repeat(64);
  let queuedPayload;

  const handler = createPaddleWebhookHandler(createDependencies(async (args) => {
    queuedPayload = args.p_payload;
    return { data: "queued", error: null };
  }));

  const response = await handler(makeRequest(event));
  assert.equal(response.status, 200);
  assert.equal(queuedPayload.data.verified_user_id, null);
});

test("rejects oversized request bodies before invoking the durable enqueue operation", async () => {
  let calls = 0;
  const event = makeEvent();
  event.data.customer = { email: "buyer@example.com", description: "x".repeat(1024 * 1024) };
  const handler = createPaddleWebhookHandler(createDependencies(async () => {
    calls += 1;
    return { data: "queued", error: null };
  }));

  const response = await handler(makeRequest(event));
  assert.equal(response.status, 413);
  assert.equal(calls, 0);
});

test("rejects an invalid signature before invoking the durable enqueue operation", async () => {
  let calls = 0;
  const handler = createPaddleWebhookHandler(createDependencies(async () => {
    calls += 1;
    return { data: "queued", error: null };
  }));

  const response = await handler(makeRequest(makeEvent(), "wrong-secret"));
  assert.equal(response.status, 401);
  assert.equal(calls, 0);
});

test("returns 503 when the durable enqueue RPC fails or throws", async () => {
  for (const enqueueEvent of [
    async () => ({ data: null, error: { message: "database unavailable" } }),
    async () => { throw new Error("network unavailable"); },
  ]) {
    const handler = createPaddleWebhookHandler(createDependencies(enqueueEvent));
    const response = await handler(makeRequest());
    assert.equal(response.status, 503);
    assert.deepEqual(await response.json(), { error: "Webhook event could not be durably queued" });
  }
});

test("rejects malformed JSON and non-object Paddle event/data payloads", async () => {
  for (const event of [
    "not-json",
    "null",
    "[]",
    { ...makeEvent(), data: null },
    { ...makeEvent(), data: [] },
  ]) {
    let calls = 0;
    const handler = createPaddleWebhookHandler(createDependencies(async () => {
      calls += 1;
      return { data: "queued", error: null };
    }));
    const response = await handler(makeRequest(event));
    assert.equal(response.status, 400);
    assert.equal(calls, 0);
  }
});

test("rejects malformed event identifiers, types, and occurrence timestamps before enqueue", async () => {
  for (const event of [
    { ...makeEvent(), event_id: "evt_invalid" },
    { ...makeEvent(), event_type: 42 },
    { ...makeEvent(), event_type: "   " },
    { ...makeEvent(), occurred_at: "not-a-timestamp" },
  ]) {
    let calls = 0;
    const handler = createPaddleWebhookHandler(createDependencies(async () => {
      calls += 1;
      return { data: "queued", error: null };
    }));
    const response = await handler(makeRequest(event));
    assert.equal(response.status, 400);
    assert.equal(calls, 0);
  }
});

test("requires a separate opt-in for provider callbacks on a private Netlify runtime", async () => {
  const handler = createPaddleWebhookHandler(createDependencies(
    async () => ({ data: "queued", error: null }),
    { SITE_ID: "private-netlify-site" },
  ));
  const response = await handler(makeRequest());
  assert.equal(response.status, 503);
  assert.deepEqual(await response.json(), {
    error: "Paddle webhook delivery is not enabled for this Netlify deployment.",
  });
});

test("rejects missing identity-signing configuration instead of accepting unsigned owner data", async () => {
  const handler = createPaddleWebhookHandler(createDependencies(
    async () => ({ data: "queued", error: null }),
    { PADDLE_IDENTITY_SIGNING_SECRET: "" },
  ));
  const response = await handler(makeRequest());
  assert.equal(response.status, 500);
});
