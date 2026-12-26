import assert from "node:assert/strict";
import test from "node:test";

import {
  createVapiToolCallFailure,
  createVapiToolCallSuccess,
} from "../src/lib/vapi-tool-response.ts";

test("returns the documented terminal request-failed message for a refused booking", () => {
  const result = createVapiToolCallFailure(
    "tool-call-123",
    "Callback-number permission was not granted. No appointment was created.",
    "I could not verify your permission, so I have not saved your number or booked an appointment. Goodbye.",
  );

  assert.equal(result.toolCallId, "tool-call-123");
  assert.equal(result.error, "Callback-number permission was not granted. No appointment was created.");
  assert.deepEqual(result.message, {
    type: "request-failed",
    content: "I could not verify your permission, so I have not saved your number or booked an appointment. Goodbye.",
    endCallAfterSpokenEnabled: true,
  });
  assert.equal("result" in result, false);
});

test("does not attach a terminal message to ordinary tool failures", () => {
  const result = createVapiToolCallFailure(
    "tool-call-456",
    "Google Calendar could not be checked right now.",
  );

  assert.deepEqual(result, {
    toolCallId: "tool-call-456",
    error: "Google Calendar could not be checked right now.",
  });
  assert.equal("message" in result, false);
});

test("omits blank terminal messages rather than sending an empty Vapi instruction", () => {
  const result = createVapiToolCallFailure("tool-call-789", "Booking refused.", "   ");
  assert.equal("message" in result, false);
});

test("serializes successful tool data as Vapi's flat result string", () => {
  const result = createVapiToolCallSuccess(
    "tool-call-abc",
    "The time is available.",
    { available: true, date: "2026-12-26", time: "3:00 PM" },
  );

  assert.equal(result.toolCallId, "tool-call-abc");
  assert.equal(typeof result.result, "string");
  assert.deepEqual(JSON.parse(result.result), {
    message: "The time is available.",
    data: { available: true, date: "2026-12-26", time: "3:00 PM" },
  });
  assert.equal("error" in result, false);
});

test("omits absent success data", () => {
  const result = createVapiToolCallSuccess("tool-call-empty", "The business is closed.");
  assert.deepEqual(result, {
    toolCallId: "tool-call-empty",
    result: JSON.stringify({ message: "The business is closed." }),
  });
});
