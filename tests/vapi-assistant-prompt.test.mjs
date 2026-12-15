import assert from "node:assert/strict";
import test from "node:test";

import { buildBusinessEndCallMessage } from "../src/lib/vapi-assistant-prompt.ts";

test("builds an end-of-call message using the saved business name", () => {
  assert.equal(
    buildBusinessEndCallMessage("Apex Style Studio"),
    "Thank you for calling Apex Style Studio. We appreciate your call. Have a wonderful day!",
  );
});

test("trims and bounds the saved business name", () => {
  const message = buildBusinessEndCallMessage("  " + "A".repeat(140) + "  ");
  assert.ok(message.startsWith("Thank you for calling " + "A".repeat(120) + "."));
  assert.ok(!message.includes("A".repeat(121)));
});

test("uses a neutral closing when the business name is blank", () => {
  assert.equal(
    buildBusinessEndCallMessage("   "),
    "Thank you for calling. We appreciate your call. Have a wonderful day!",
  );
});

test("never implies that an appointment was booked or confirmed", () => {
  const message = buildBusinessEndCallMessage("Apex Style Studio");
  assert.doesNotMatch(message, /appointment|scheduled|confirmed|booked/i);
  assert.doesNotMatch(message, /Wellness Partners/i);
});
