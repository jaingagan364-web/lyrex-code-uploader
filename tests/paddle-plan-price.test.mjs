import assert from "node:assert/strict";
import test from "node:test";

import { resolvePaddlePlanPrice } from "../src/lib/paddle-plan-price.ts";

const starter = "pri_starter_febily";
const growth = "pri_growth_febily";
const premium = "pri_premium_febily";
const configured = [starter, growth, premium];

test("selects the configured Febily plan when an unrelated active add-on appears first", () => {
  const result = resolvePaddlePlanPrice(
    "active",
    [
      { status: "active", price: { id: "pri_priority_sms_addon" } },
      { status: "active", price: { id: growth } },
      { status: "inactive", price: { id: starter } },
    ],
    configured,
  );

  assert.deepEqual(result, { ok: true, priceId: growth });
});

test("selects a trialing Febily plan without mistaking an add-on for the plan", () => {
  const result = resolvePaddlePlanPrice(
    "trialing",
    [
      { status: "trialing", price: { id: starter } },
      { status: "active", price: { id: "pri_setup_addon" } },
    ],
    configured,
  );

  assert.deepEqual(result, { ok: true, priceId: starter });
});

test("does not select an inactive old plan when a new active configured plan exists", () => {
  const result = resolvePaddlePlanPrice(
    "active",
    [
      { status: "inactive", price: { id: starter } },
      { status: "active", price: { id: premium } },
    ],
    configured,
  );

  assert.deepEqual(result, { ok: true, priceId: premium });
});

test("rejects a subscription with no active configured Febily plan price", () => {
  assert.deepEqual(
    resolvePaddlePlanPrice(
      "active",
      [{ status: "active", price: { id: "pri_unconfigured_addon" } }],
      configured,
    ),
    { ok: false, reason: "no_active_plan_price" },
  );
});

test("rejects multiple active configured Febily plan prices as ambiguous", () => {
  assert.deepEqual(
    resolvePaddlePlanPrice(
      "active",
      [
        { status: "active", price: { id: starter } },
        { status: "active", price: { id: growth } },
      ],
      configured,
    ),
    { ok: false, reason: "ambiguous_active_plan_prices" },
  );
});

test("rejects missing subscription items and missing plan configuration", () => {
  assert.deepEqual(
    resolvePaddlePlanPrice("active", null, configured),
    { ok: false, reason: "missing_items" },
  );
  assert.deepEqual(
    resolvePaddlePlanPrice("active", [{ status: "active", price: { id: starter } }], []),
    { ok: false, reason: "missing_configured_prices" },
  );
});

test("preserves the existing plan price for paused and canceled subscriptions", () => {
  assert.deepEqual(resolvePaddlePlanPrice("paused", [], configured), { ok: true, priceId: null });
  assert.deepEqual(resolvePaddlePlanPrice("canceled", [], configured), { ok: true, priceId: null });
});

test("accepts the direct price_id shape when it is the one active configured plan", () => {
  assert.deepEqual(
    resolvePaddlePlanPrice("active", [{ status: "active", price_id: growth }], configured),
    { ok: true, priceId: growth },
  );
});
