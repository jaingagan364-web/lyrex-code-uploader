import assert from "node:assert/strict";
import { createHmac } from "node:crypto";
import test from "node:test";

import { verifyPaddleSignature } from "../src/lib/paddle-webhook-signature.ts";

const secret = "synthetic-paddle-webhook-secret";
const rawBody = '{"event_id":"evt_synthetic","event_type":"transaction.completed"}';
const nowMilliseconds = 1_800_000_000_000;
const nowSeconds = Math.floor(nowMilliseconds / 1000);

function signature(timestamp, body = rawBody, key = secret) {
  return createHmac("sha256", key)
    .update(`${timestamp}:${body}`)
    .digest("hex");
}

test("accepts a valid raw-body Paddle signature within the five-second window", () => {
  const header = `ts=${nowSeconds};h1=${signature(nowSeconds)}`;
  assert.equal(verifyPaddleSignature(header, rawBody, secret, nowMilliseconds), true);
});

test("rejects signatures older than five seconds or more than five seconds in the future", () => {
  for (const timestamp of [nowSeconds - 6, nowSeconds + 6]) {
    const header = `ts=${timestamp};h1=${signature(timestamp)}`;
    assert.equal(verifyPaddleSignature(header, rawBody, secret, nowMilliseconds), false);
  }
});

test("accepts the inclusive five-second timestamp boundary", () => {
  for (const timestamp of [nowSeconds - 5, nowSeconds + 5]) {
    const header = `ts=${timestamp};h1=${signature(timestamp)}`;
    assert.equal(verifyPaddleSignature(header, rawBody, secret, nowMilliseconds), true);
  }
});

test("rejects modified bodies, wrong secrets, and malformed signatures", () => {
  const timestamp = nowSeconds;
  assert.equal(
    verifyPaddleSignature(`ts=${timestamp};h1=${signature(timestamp)}`, rawBody + " ", secret, nowMilliseconds),
    false,
  );
  assert.equal(
    verifyPaddleSignature(`ts=${timestamp};h1=${signature(timestamp, rawBody, "wrong-secret")}`, rawBody, secret, nowMilliseconds),
    false,
  );
  assert.equal(
    verifyPaddleSignature(`ts=${timestamp};h1=not-a-signature`, rawBody, secret, nowMilliseconds),
    false,
  );
});

test("accepts any valid h1 during Paddle signature key rotation", () => {
  const timestamp = nowSeconds;
  const header = [
    `ts=${timestamp}`,
    "h1=invalid",
    `h1=${signature(timestamp)}`,
  ].join(";");
  assert.equal(verifyPaddleSignature(header, rawBody, secret, nowMilliseconds), true);
});

test("rejects missing signature headers, secrets, and invalid timestamps", () => {
  assert.equal(verifyPaddleSignature(null, rawBody, secret, nowMilliseconds), false);
  assert.equal(verifyPaddleSignature("ts=1;h1=00", rawBody, "", nowMilliseconds), false);
  assert.equal(verifyPaddleSignature("ts=1;h1=00", rawBody, secret, nowMilliseconds), false);
  assert.equal(verifyPaddleSignature("ts=not-a-number;h1=00", rawBody, secret, nowMilliseconds), false);
  assert.equal(verifyPaddleSignature("h1=00", rawBody, secret, nowMilliseconds), false);
});
