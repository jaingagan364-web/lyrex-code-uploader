import assert from "node:assert/strict";
import test from "node:test";

import {
  PADDLE_SUBSCRIPTION_STATES_BLOCKING_NEW_CHECKOUT,
  blocksNewPaddleCheckout,
} from "../src/lib/paddle-checkout-guard.ts";

test("blocks a second checkout while a Paddle subscription is in a live lifecycle state", () => {
  for (const status of PADDLE_SUBSCRIPTION_STATES_BLOCKING_NEW_CHECKOUT) {
    assert.equal(blocksNewPaddleCheckout(status), true, status);
  }
});

test("allows checkout when prior Paddle subscriptions are canceled or inactive", () => {
  for (const status of ["canceled", "inactive", null, undefined, 1, {}]) {
    assert.equal(blocksNewPaddleCheckout(status), false, String(status));
  }
});
