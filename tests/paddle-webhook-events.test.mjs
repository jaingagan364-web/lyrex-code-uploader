import assert from "node:assert/strict";
import test from "node:test";

import {
  PADDLE_CUSTOMER_EVENTS,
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
    "transaction.ready",
    "transaction.completed",
    "transaction.paid",
    "transaction.payment_failed",
  ]) {
    assert.equal(PADDLE_TRANSACTION_EVENTS.has(eventType), true, eventType);
  }
});

test("processes Paddle customer creation separately from subscription and transaction updates", () => {
  assert.equal(PADDLE_CUSTOMER_EVENTS.has("customer.created"), true);
  assert.equal(PADDLE_SUBSCRIPTION_EVENTS.has("customer.created"), false);
  assert.equal(PADDLE_TRANSACTION_EVENTS.has("customer.created"), false);
});

test("does not classify unrelated Paddle events as billing identity updates", () => {
  for (const eventType of ["transaction.created", "subscription.unknown", "customer.updated"]) {
    assert.equal(PADDLE_CUSTOMER_EVENTS.has(eventType), false, eventType);
    assert.equal(PADDLE_SUBSCRIPTION_EVENTS.has(eventType), false, eventType);
    assert.equal(PADDLE_TRANSACTION_EVENTS.has(eventType), false, eventType);
  }
});
