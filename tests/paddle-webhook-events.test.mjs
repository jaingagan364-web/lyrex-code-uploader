import assert from "node:assert/strict";
import test from "node:test";

import {
  PADDLE_SUBSCRIPTION_EVENTS,
  PADDLE_TRANSACTION_EVENTS,
} from "../src/lib/paddle-webhook-events.ts";

test("processes every Paddle subscription lifecycle event including trial entry", () => {
  for (const eventType of [
    "subscription.created",
    "subscription.trialing",
    "subscription.activated",
    "subscription.updated",
    "subscription.past_due",
    "subscription.paused",
    "subscription.resumed",
    "subscription.canceled",
  ]) {
    assert.equal(PADDLE_SUBSCRIPTION_EVENTS.has(eventType), true, eventType);
  }
});

test("processes the configured Paddle transaction reference events", () => {
  for (const eventType of [
    "transaction.completed",
    "transaction.paid",
    "transaction.payment_failed",
  ]) {
    assert.equal(PADDLE_TRANSACTION_EVENTS.has(eventType), true, eventType);
  }
});

test("does not classify unrelated Paddle events as subscription or transaction updates", () => {
  for (const eventType of ["customer.created", "transaction.created", "subscription.unknown"]) {
    assert.equal(PADDLE_SUBSCRIPTION_EVENTS.has(eventType), false, eventType);
    assert.equal(PADDLE_TRANSACTION_EVENTS.has(eventType), false, eventType);
  }
});
