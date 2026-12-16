import assert from "node:assert/strict";
import test from "node:test";

import { getPaddleTransactionOrderingBaseline } from "../src/lib/paddle-transaction-order.ts";

test("prefers the explicit Paddle event occurrence timestamp", () => {
  assert.equal(
    getPaddleTransactionOrderingBaseline({
      paddle_transaction_id: "txn_latest",
      paddle_transaction_event_occurred_at: "2026-12-16T07:00:00.000Z",
      updated_at: "2026-12-16T07:10:00.000Z",
    }),
    "2026-12-16T07:00:00.000Z",
  );
});

test("uses updated_at as a conservative baseline for a legacy transaction reference", () => {
  assert.equal(
    getPaddleTransactionOrderingBaseline({
      paddle_transaction_id: "txn_legacy",
      paddle_transaction_event_occurred_at: null,
      updated_at: "2026-12-15T12:00:00.000Z",
    }),
    "2026-12-15T12:00:00.000Z",
  );
});

test("does not invent a baseline when a subscription has no transaction reference", () => {
  assert.equal(
    getPaddleTransactionOrderingBaseline({
      paddle_transaction_id: null,
      paddle_transaction_event_occurred_at: null,
      updated_at: "2026-12-15T12:00:00.000Z",
    }),
    null,
  );
});

test("fails closed for malformed persisted ordering timestamps", () => {
  assert.equal(
    getPaddleTransactionOrderingBaseline({
      paddle_transaction_id: "txn_legacy",
      paddle_transaction_event_occurred_at: null,
      updated_at: "not-a-date",
    }),
    null,
  );
});
