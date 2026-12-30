#!/usr/bin/env node

import { createHmac } from "node:crypto";
import { pathToFileURL } from "node:url";

const PADDLE_API_BASE = "https://api.paddle.com";
const PRODUCTION_WEBHOOK_URL = "https://www.febily.com/api/paddle/webhook";
const MAX_EVENT_WINDOW_MS = 90 * 24 * 60 * 60 * 1000;
const MAX_EVENTS_PER_RUN = 500;

export const BACKFILL_EVENT_TYPES = Object.freeze([
  "subscription.created",
  "subscription.trialing",
  "subscription.activated",
  "subscription.updated",
  "subscription.past_due",
  "subscription.paused",
  "subscription.resumed",
  "subscription.canceled",
  "transaction.completed",
  "transaction.paid",
  "transaction.payment_failed",
]);

function isObject(value) {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function parseIsoTimestamp(value, name) {
  if (typeof value !== "string" || !/(?:Z|[+-]\d{2}:\d{2})$/i.test(value)) {
    throw new Error(name + " must be an RFC 3339 timestamp with an explicit timezone.");
  }
  const milliseconds = Date.parse(value);
  if (!Number.isFinite(milliseconds)) throw new Error(name + " is not a valid timestamp.");
  return milliseconds;
}

export function validateBackfillWindow(from, to, nowMilliseconds = Date.now()) {
  const fromMilliseconds = parseIsoTimestamp(from, "--from");
  const toMilliseconds = parseIsoTimestamp(to, "--to");
  if (fromMilliseconds >= toMilliseconds) {
    throw new Error("--from must be earlier than --to.");
  }
  if (toMilliseconds > nowMilliseconds + 60_000) {
    throw new Error("--to cannot be more than one minute in the future.");
  }
  if (nowMilliseconds - fromMilliseconds > MAX_EVENT_WINDOW_MS) {
    throw new Error("Paddle retains events for 90 days; --from must be within that window.");
  }
  return { fromMilliseconds, toMilliseconds };
}

export function createPaddleSignature(secret, rawBody, timestampSeconds) {
  if (typeof secret !== "string" || secret.length === 0) {
    throw new Error("PADDLE_WEBHOOK_SECRET is required.");
  }
  const digest = createHmac("sha256", secret)
    .update(String(timestampSeconds) + ":" + rawBody)
    .digest("hex");
  return "ts=" + timestampSeconds + ";h1=" + digest;
}

function validateEvent(value) {
  if (!isObject(value)) return null;
  if (typeof value.event_id !== "string" || !/^evt_[a-z0-9]{26}$/i.test(value.event_id)) return null;
  if (typeof value.event_type !== "string" || !BACKFILL_EVENT_TYPES.includes(value.event_type)) return null;
  if (typeof value.occurred_at !== "string" || !Number.isFinite(Date.parse(value.occurred_at))) return null;
  if (!isObject(value.data)) return null;

  return {
    event_id: value.event_id,
    event_type: value.event_type,
    occurred_at: new Date(value.occurred_at).toISOString(),
    data: value.data,
  };
}

async function readJsonResponse(response, label) {
  if (!response.ok) throw new Error(label + " returned HTTP " + response.status + ".");
  try {
    return await response.json();
  } catch {
    throw new Error(label + " returned invalid JSON.");
  }
}

export function requirePaddleEventsReadApiKey(environment = process.env) {
  const apiKey = environment["PADDLE_EVENTS_READ_API_KEY"]?.trim();
  if (!apiKey) {
    throw new Error("PADDLE_EVENTS_READ_API_KEY is required and must have notification.read permission.");
  }
  return apiKey;
}

export async function listPaddleEvents({ apiKey, from, to, fetchImpl = fetch }) {
  if (typeof apiKey !== "string" || apiKey.trim().length === 0) {
    throw new Error("PADDLE_EVENTS_READ_API_KEY is required and must have notification.read permission.");
  }

  const firstUrl = new URL(PADDLE_API_BASE + "/events");
  firstUrl.searchParams.set("from", from);
  firstUrl.searchParams.set("to", to);
  firstUrl.searchParams.set("per_page", "200");
  firstUrl.searchParams.set("order_by", "id[ASC]");
  firstUrl.searchParams.set("event_type", BACKFILL_EVENT_TYPES.join(","));

  const visited = new Set();
  const uniqueEvents = new Map();
  let nextUrl = firstUrl;

  while (nextUrl) {
    const urlString = nextUrl.toString();
    if (visited.has(urlString)) throw new Error("Paddle events pagination repeated a page URL.");
    visited.add(urlString);

    const response = await fetchImpl(urlString, {
      method: "GET",
      headers: {
        authorization: "Bearer " + apiKey,
        accept: "application/json",
      },
      signal: AbortSignal.timeout(15_000),
    });
    const payload = await readJsonResponse(response, "Paddle Events API");
    if (!isObject(payload) || !Array.isArray(payload.data) || !isObject(payload.meta?.pagination)) {
      throw new Error("Paddle Events API response did not match the expected event-list shape.");
    }

    for (const rawEvent of payload.data) {
      const event = validateEvent(rawEvent);
      if (event) uniqueEvents.set(event.event_id, event);
      if (uniqueEvents.size > MAX_EVENTS_PER_RUN) {
        throw new Error(
          "Backfill window contains more than " + MAX_EVENTS_PER_RUN +
          " Febily events. Narrow --from/--to and run separate reviewed windows.",
        );
      }
    }

    const pagination = payload.meta.pagination;
    if (pagination.has_more === true) {
      if (typeof pagination.next !== "string") {
        throw new Error("Paddle indicated more events but did not provide a next-page URL.");
      }
      const candidate = new URL(pagination.next);
      if (
        candidate.protocol !== "https:" ||
        candidate.origin !== PADDLE_API_BASE ||
        candidate.pathname !== "/events" ||
        candidate.username ||
        candidate.password ||
        candidate.hash
      ) {
        throw new Error("Paddle returned an unsafe pagination URL; refusing to forward the API key.");
      }
      nextUrl = candidate;
    } else {
      nextUrl = null;
    }
  }

  return [...uniqueEvents.values()].sort((left, right) => {
    const byOccurredAt = Date.parse(left.occurred_at) - Date.parse(right.occurred_at);
    return byOccurredAt || left.event_id.localeCompare(right.event_id);
  });
}

export async function runBackfill({
  apiKey,
  webhookSecret,
  from,
  to,
  apply = false,
  fetchImpl = fetch,
  nowMilliseconds = Date.now(),
  nowSeconds = () => Math.floor(Date.now() / 1000),
}) {
  validateBackfillWindow(from, to, nowMilliseconds);

  const events = await listPaddleEvents({ apiKey, from, to, fetchImpl });
  const summary = {
    from,
    to,
    fetched: events.length,
    event_types: Object.fromEntries(
      BACKFILL_EVENT_TYPES
        .map((eventType) => [eventType, events.filter((event) => event.event_type === eventType).length])
        .filter(([, count]) => count > 0),
    ),
    acknowledged: 0,
    duplicates: 0,
    dry_run: !apply,
  };

  if (!apply) return summary;
  if (typeof webhookSecret !== "string" || webhookSecret.length === 0) {
    throw new Error("PADDLE_WEBHOOK_SECRET is required when --apply is used.");
  }

  for (const event of events) {
    const rawBody = JSON.stringify(event);
    const timestampSeconds = nowSeconds();
    const signature = createPaddleSignature(webhookSecret, rawBody, timestampSeconds);

    const response = await fetchImpl(PRODUCTION_WEBHOOK_URL, {
      method: "POST",
      headers: {
        "content-type": "application/json",
        "paddle-signature": signature,
        "cache-control": "no-store",
      },
      body: rawBody,
      signal: AbortSignal.timeout(15_000),
    });

    const body = await readJsonResponse(response, "Production webhook for " + event.event_id);
    if (
      !isObject(body) ||
      body.received !== true ||
      (body.queued !== true && body.duplicate !== true)
    ) {
      throw new Error("Production webhook did not confirm durable enqueue for " + event.event_id + ". Stop and inspect before continuing.");
    }

    summary.acknowledged += 1;
    if (body.duplicate === true) summary.duplicates += 1;
  }

  return summary;
}

function parseArguments(argv) {
  const options = { apply: false };
  for (let index = 0; index < argv.length; index += 1) {
    const item = argv[index];
    if (item === "--apply") {
      options.apply = true;
    } else if (item === "--from" || item === "--to") {
      const value = argv[index + 1];
      if (!value || value.startsWith("--")) throw new Error(item + " requires a timestamp value.");
      options[item.slice(2)] = value;
      index += 1;
    } else if (item === "--help" || item === "-h") {
      options.help = true;
    } else {
      throw new Error("Unknown option: " + item);
    }
  }
  return options;
}

function printHelp() {
  process.stdout.write(
    [
      "Usage:",
      "  node scripts/local/backfill-paddle-events.mjs --from <RFC3339> --to <RFC3339>",
      "  node scripts/local/backfill-paddle-events.mjs --from <RFC3339> --to <RFC3339> --apply",
      "",
      "Dry-run is the default. --apply re-submits only Febily subscription/transaction events",
      "from the Paddle Events API to the canonical Production webhook, signed with the",
      "configured Production webhook secret. Requires PADDLE_EVENTS_READ_API_KEY with notification.read",
      "and, for --apply, PADDLE_WEBHOOK_SECRET for the active Production destination.",
      "",
    ].join("\n"),
  );
}

async function main() {
  const options = parseArguments(process.argv.slice(2));
  if (options.help) {
    printHelp();
    return;
  }
  if (!options.from || !options.to) {
    throw new Error("Both --from and --to are required.");
  }

  const summary = await runBackfill({
    apiKey: requirePaddleEventsReadApiKey(),
    webhookSecret: process.env.PADDLE_WEBHOOK_SECRET,
    from: options.from,
    to: options.to,
    apply: options.apply,
  });
  process.stdout.write(JSON.stringify(summary, null, 2) + "\n");
}

const invokedPath = process.argv[1] ? pathToFileURL(process.argv[1]).href : null;
if (invokedPath === import.meta.url) {
  main().catch((error) => {
    process.stderr.write("Paddle event backfill stopped: " + (error instanceof Error ? error.message : "Unknown error") + "\n");
    process.exitCode = 1;
  });
}
