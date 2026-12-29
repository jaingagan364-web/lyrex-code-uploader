import assert from "node:assert/strict";
import test from "node:test";

import { isValidPaddleEventId } from "../src/lib/paddle-event-id.ts";

test("accepts canonical Paddle event IDs in every environment", () => {
  assert.equal(isValidPaddleEventId("evt_01gks14ge726w50ch2tmaw2a1x"), true);
  assert.equal(isValidPaddleEventId("evt_01gks14ge726w50ch2tmaw2a1x", true), true);
});

test("accepts Paddle simulation-run event IDs only when explicitly enabled", () => {
  const simulationEventId = "ntfsimevt_01hvg8ykjrcdr4jvv9rqcbkhfa";
  assert.equal(isValidPaddleEventId(simulationEventId), false);
  assert.equal(isValidPaddleEventId(simulationEventId, true), true);
});

test("rejects unknown prefixes, malformed suffixes, and non-string values", () => {
  for (const value of [
    "ntfsimevt_short",
    "evt_short",
    "evt_01gks14ge726w50ch2tmaw2a1x_extra",
    "ntfsimntf_01hvg8ykjrcdr4jvv9rqcbkhfa",
    "",
    null,
    undefined,
    42,
  ]) {
    assert.equal(isValidPaddleEventId(value, true), false);
  }
});
