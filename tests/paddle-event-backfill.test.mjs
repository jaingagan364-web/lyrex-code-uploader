import assert from "node:assert/strict";
import { createHmac } from "node:crypto";
import test from "node:test";

import {
  BACKFILL_EVENT_TYPES,
  createPaddleSignature,
  listPaddleEvents,
  requirePaddleEventsReadApiKey,
  runBackfill,
  validateBackfillWindow,
} from "../scripts/local/backfill-paddle-events.mjs";

const nowMilliseconds = Date.parse("2026-12-25T12:00:00.000Z");
const from = "2026-12-25T09:00:00.000Z";
const to = "2026-12-25T10:00:00.000Z";
const apiKey = "synthetic-paddle-api-key";
const webhookSecret = "synthetic-paddle-endpoint-secret";

function event(eventType, idCharacter, occurredAt) {
  return {
    event_id: "evt_" + idCharacter.repeat(26),
    event_type: eventType,
    occurred_at: occurredAt,
    data: {
      id: "sub_febily_test",
      status: "active",
      custom_data: { marker: "synthetic-only" },
    },
  };
}

function response(payload, status = 200) {
  return new Response(JSON.stringify(payload), {
    status,
    headers: { "content-type": "application/json" },
  });
}

function eventPage(events, hasMore = false, next = undefined) {
  return {
    data: events,
    meta: {
      pagination: {
        has_more: hasMore,
        next: next ?? "https://api.paddle.com/events?after=last",
      },
    },
  };
}

test("backfill time window requires ordered RFC3339 values within Paddle's retention window", () => {
  assert.doesNotThrow(() => validateBackfillWindow(from, to, nowMilliseconds));
  assert.throws(() => validateBackfillWindow(to, from, nowMilliseconds), /earlier than/);
  assert.throws(() => validateBackfillWindow("2026-12-25T09:00:00", to, nowMilliseconds), /explicit timezone/);
  assert.throws(() => validateBackfillWindow(from, "2026-12-25T13:00:00Z", nowMilliseconds), /future/);
  assert.throws(
    () => validateBackfillWindow("2026-08-01T00:00:00Z", "2026-08-01T01:00:00Z", nowMilliseconds),
    /90 days/,
  );
});

test("Paddle backfill signature uses the same timestamp-and-raw-body HMAC format as webhook ingress", () => {
  const rawBody = "{\"event_id\":\"evt_test\"}";
  const timestamp = 1_800_000_000;
  const signature = createPaddleSignature(webhookSecret, rawBody, timestamp);
  const expected = createHmac("sha256", webhookSecret)
    .update(String(timestamp) + ":" + rawBody)
    .digest("hex");

  assert.equal(signature, "ts=" + timestamp + ";h1=" + expected);
});

test("backfill requires a dedicated Paddle Events API read key, not the portal-session key", () => {
  assert.equal(
    requirePaddleEventsReadApiKey({ PADDLE_EVENTS_READ_API_KEY: apiKey }),
    apiKey,
  );
  assert.throws(
    () => requirePaddleEventsReadApiKey({ PADDLE_API_KEY: apiKey }),
    /PADDLE_EVENTS_READ_API_KEY.*notification\.read/,
  );
  assert.throws(
    () => requirePaddleEventsReadApiKey({ PADDLE_EVENTS_READ_API_KEY: "   " }),
    /PADDLE_EVENTS_READ_API_KEY.*notification\.read/,
  );
});

test("Paddle event listing paginates, filters to supported event types, deduplicates, and sorts by occurred_at", async () => {
  const first = event("subscription.created", "a", "2026-12-25T09:20:00Z");
  const second = event("transaction.paid", "b", "2026-12-25T09:10:00Z");
  const calls = [];

  const events = await listPaddleEvents({
    apiKey,
    from,
    to,
    fetchImpl: async (url, init) => {
      calls.push({ url: String(url), init });
      if (calls.length === 1) {
        return response(eventPage([first, second], true, "https://api.paddle.com/events?after=cursor-2"));
      }
      return response(eventPage([
        first,
        event("customer.updated", "c", "2026-12-25T09:30:00Z"),
      ]));
    },
  });

  assert.equal(calls.length, 2);
  const firstUrl = new URL(calls[0].url);
  assert.equal(firstUrl.searchParams.get("from"), from);
  assert.equal(firstUrl.searchParams.get("to"), to);
  assert.equal(firstUrl.searchParams.get("per_page"), "200");
  assert.equal(firstUrl.searchParams.get("order_by"), "id[ASC]");
  assert.deepEqual(
    firstUrl.searchParams.get("event_type")?.split(","),
    BACKFILL_EVENT_TYPES,
  );
  assert.equal(calls[0].init.headers.authorization, "Bearer " + apiKey);
  assert.deepEqual(events.map((item) => item.event_id), [second.event_id, first.event_id]);
});

test("Paddle event pagination refuses a next-page URL outside the Paddle API origin", async () => {
  await assert.rejects(
    listPaddleEvents({
      apiKey,
      from,
      to,
      fetchImpl: async () => response(eventPage([], true, "https://attacker.example/steal")),
    }),
    /unsafe pagination URL/,
  );
});

test("Paddle event pagination refuses a same-origin URL outside /events", async () => {
  await assert.rejects(
    listPaddleEvents({
      apiKey,
      from,
      to,
      fetchImpl: async () => response(eventPage([], true, "https://api.paddle.com/notification-settings")),
    }),
    /unsafe pagination URL/,
  );
});

test("backfill refuses an oversized event window before any Production POST", async () => {
  const events = Array.from({ length: 501 }, (_, index) => ({
    event_id: "evt_" + index.toString(36).padStart(26, "0"),
    event_type: "subscription.created",
    occurred_at: "2026-12-25T09:20:00Z",
    data: { id: "sub_febily_test", status: "active" },
  }));

  const calls = [];
  await assert.rejects(
    runBackfill({
      apiKey,
      webhookSecret,
      from,
      to,
      apply: true,
      nowMilliseconds,
      nowSeconds: () => 1_800_000_000,
      fetchImpl: async (url, init) => {
        calls.push({ url: String(url), init });
        return response(eventPage(events));
      },
    }),
    /more than 500 Febily events/,
  );
  assert.equal(calls.length, 1);
  assert.equal(calls[0].init.method, "GET");
});

test("dry-run reports event counts without POSTing to Production", async () => {
  const calls = [];
  const events = [
    event("subscription.created", "a", "2026-12-25T09:20:00Z"),
    event("transaction.paid", "b", "2026-12-25T09:10:00Z"),
  ];

  const result = await runBackfill({
    apiKey,
    webhookSecret,
    from,
    to,
    nowMilliseconds,
    fetchImpl: async (url, init) => {
      calls.push({ url: String(url), init });
      return response(eventPage(events));
    },
  });

  assert.equal(calls.length, 1);
  assert.equal(calls[0].init.method, "GET");
  assert.equal(result.fetched, 2);
  assert.equal(result.acknowledged, 0);
  assert.equal(result.dry_run, true);
  assert.equal(result.event_types["subscription.created"], 1);
  assert.equal(result.event_types["transaction.paid"], 1);
});

test("apply re-submits events in occurred_at order with a fresh signed timestamp per event", async () => {
  const calls = [];
  const timestamps = [1_800_000_000, 1_800_000_004];
  const events = [
    event("subscription.created", "a", "2026-12-25T09:20:00Z"),
    event("transaction.paid", "b", "2026-12-25T09:10:00Z"),
  ];

  const result = await runBackfill({
    apiKey,
    webhookSecret,
    from,
    to,
    apply: true,
    nowMilliseconds,
    nowSeconds: () => timestamps.shift(),
    fetchImpl: async (url, init) => {
      const target = String(url);
      calls.push({ url: target, init });
      if (target.startsWith("https://api.paddle.com/")) return response(eventPage(events));

      const rawBody = init.body;
      const signature = init.headers["paddle-signature"];
      const [tsPart, h1Part] = signature.split(";");
      const timestamp = Number(tsPart.slice(3));
      const expected = createHmac("sha256", webhookSecret)
        .update(String(timestamp) + ":" + rawBody)
        .digest("hex");
      assert.equal(h1Part, "h1=" + expected);
      return response({ received: true, queued: true });
    },
  });

  const posts = calls.filter((call) => call.init.method === "POST");
  assert.equal(posts.length, 2);
  assert.ok(posts[0].url.endsWith("/api/paddle/webhook"));
  assert.equal(JSON.parse(posts[0].init.body).event_type, "transaction.paid");
  assert.equal(JSON.parse(posts[1].init.body).event_type, "subscription.created");
  assert.equal(result.acknowledged, 2);
  assert.equal(result.duplicates, 0);
  assert.equal(result.dry_run, false);
});

test("apply stops immediately when the Production webhook does not confirm durable enqueue", async () => {
  let postCount = 0;
  await assert.rejects(
    runBackfill({
      apiKey,
      webhookSecret,
      from,
      to,
      apply: true,
      nowMilliseconds,
      nowSeconds: () => 1_800_000_000,
      fetchImpl: async (url, init) => {
        if (String(url).startsWith("https://api.paddle.com/")) {
          return response(eventPage([event("subscription.created", "a", "2026-12-25T09:20:00Z")]));
        }
        postCount += 1;
        return response({ received: true, queued: false, duplicate: false });
      },
    }),
    /did not confirm durable enqueue/,
  );
  assert.equal(postCount, 1);
});
