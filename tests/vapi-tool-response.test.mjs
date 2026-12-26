import assert from "node:assert/strict";
import test from "node:test";

import {
  createVapiCalendarToolCallFailure,
  createVapiToolCallFailure,
  createVapiToolCallFailures,
  createVapiToolCallSuccess,
  getVapiToolCallId,
  getVapiToolCallName,
  hasInvalidVapiToolCallBatch,
  hasUnsafeBookingToolBatch,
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

test("speaks a fixed recoverable booking failure without ending the call", () => {
  const result = createVapiToolCallFailure(
    "tool-call-retry",
    "That time became unavailable.",
    "I couldn't complete that appointment request, so no booking has been confirmed. Would you like me to check a different time?",
    false,
  );

  assert.deepEqual(result.message, {
    type: "request-failed",
    content: "I couldn't complete that appointment request, so no booking has been confirmed. Would you like me to check a different time?",
    endCallAfterSpokenEnabled: false,
  });
});

test("omits blank terminal messages rather than sending an empty Vapi instruction", () => {
  const result = createVapiToolCallFailure("tool-call-789", "Booking refused.", "   ");
  assert.equal("message" in result, false);
});

test("booking tool failures never fall back to model-written confirmation", () => {
  const result = createVapiCalendarToolCallFailure(
    "booking-failed",
    "calendar_set_appointment",
    "Google Calendar could not be checked before booking.",
  );

  assert.deepEqual(result, {
    toolCallId: "booking-failed",
    error: "Google Calendar could not be checked before booking.",
    message: {
      type: "request-failed",
      content: "I couldn't complete that appointment request, so no booking has been confirmed. Would you like me to check a different time?",
      endCallAfterSpokenEnabled: false,
    },
  });
});

test("uncertain booking outcomes speak a fixed review instruction and end the call", () => {
  const result = createVapiCalendarToolCallFailure(
    "booking-uncertain",
    "calendar_set_appointment",
    "Google Calendar may have accepted the event but could not be verified.",
    "I can't verify whether that appointment was created. Please don't submit another booking. The business needs to check its calendar before confirming. Goodbye.",
  );

  assert.equal(result.message?.endCallAfterSpokenEnabled, true);
  assert.match(result.message?.content ?? "", /don't submit another booking/i);
  assert.equal(result.error, "Google Calendar may have accepted the event but could not be verified.");
});

test("non-booking tool failures remain model-interpretable", () => {
  const result = createVapiCalendarToolCallFailure(
    "slots-failed",
    "calendar_slots",
    "Google Calendar could not be checked right now.",
  );

  assert.deepEqual(result, {
    toolCallId: "slots-failed",
    error: "Google Calendar could not be checked right now.",
  });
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


test("rejects a Vapi batch containing multiple booking operations", () => {
  assert.equal(
    hasUnsafeBookingToolBatch([
      { id: "booking-1", function: { name: "calendar_set_appointment" } },
      { id: "booking-2", function: { name: "calendar_set_appointment" } },
    ]),
    true,
  );
});

test("rejects a booking combined with availability or slot lookups", () => {
  assert.equal(
    hasUnsafeBookingToolBatch([
      { id: "slots-1", function: { name: "calendar_slots" } },
      { id: "booking-1", function: { name: "calendar_set_appointment" } },
    ]),
    true,
  );
  assert.equal(
    hasUnsafeBookingToolBatch([
      { id: "booking-1", name: "calendar_set_appointment" },
      { id: "availability-1", name: "calendar_availability" },
    ]),
    true,
  );
});

test("allows batches with no booking side effects and a single booking call", () => {
  assert.equal(
    hasUnsafeBookingToolBatch([
      { id: "slots-1", function: { name: "calendar_slots" } },
      { id: "availability-1", function: { name: "calendar_availability" } },
    ]),
    false,
  );
  assert.equal(
    hasUnsafeBookingToolBatch([
      { id: "booking-1", function: { name: "calendar_set_appointment" } },
    ]),
    false,
  );
  assert.equal(hasUnsafeBookingToolBatch([]), false);
});

test("extracts stable tool call IDs and safely handles malformed input", () => {
  assert.equal(getVapiToolCallId({ id: "call-123" }), "call-123");
  assert.equal(getVapiToolCallId({ id: "  " }), "unknown");
  assert.equal(getVapiToolCallId(null), "unknown");
  assert.equal(getVapiToolCallId([]), "unknown");
});


test("returns a failure result for every call in a rejected oversized Vapi batch", () => {
  const calls = Array.from({ length: 7 }, (_, index) => ({
    id: "tool-" + index,
    function: {
      name: index === 6 ? "calendar_set_appointment" : "calendar_slots",
      arguments: "{}",
    },
  }));

  const results = createVapiToolCallFailures(calls, "The Vapi batch is too large. No calendar action was processed.");

  assert.equal(results.length, calls.length);
  assert.deepEqual(results.map((result) => result.toolCallId), calls.map((call) => call.id));
  assert.equal(results[0].error, "The Vapi batch is too large. No calendar action was processed.");
  assert.equal(results[6].message?.type, "request-failed");
  assert.equal(results[6].message?.endCallAfterSpokenEnabled, true);
  assert.match(results[6].message?.content ?? "", /cannot confirm a booking/i);
});

test("extracts normalized function names from nested and legacy Vapi calls", () => {
  assert.equal(getVapiToolCallName({ function: { name: " calendar_slots " } }), "calendar_slots");
  assert.equal(getVapiToolCallName({ name: " calendar_set_appointment " }), "calendar_set_appointment");
  assert.equal(getVapiToolCallName({}), "");
});

test("rejects malformed Vapi tool-call entries before dispatch", () => {
  assert.equal(hasInvalidVapiToolCallBatch([null]), true);
  assert.equal(hasInvalidVapiToolCallBatch(["not-an-object"]), true);
  assert.equal(hasInvalidVapiToolCallBatch([{}]), true);
  assert.equal(hasInvalidVapiToolCallBatch([{ id: "tool-1" }]), true);
  assert.equal(
    hasInvalidVapiToolCallBatch([{ id: "tool-1", function: { name: " " } }]),
    true,
  );
});

test("rejects duplicate and whitespace-padded Vapi tool-call IDs", () => {
  assert.equal(
    hasInvalidVapiToolCallBatch([
      { id: "same-id", function: { name: "calendar_slots" } },
      { id: "same-id", function: { name: "calendar_availability" } },
    ]),
    true,
  );
  assert.equal(
    hasInvalidVapiToolCallBatch([
      { id: " padded-id ", function: { name: "calendar_slots" } },
    ]),
    true,
  );
});

test("rejects tool-call IDs longer than the dispatcher's accepted limit", () => {
  assert.equal(
    hasInvalidVapiToolCallBatch([
      { id: "x".repeat(201), function: { name: "calendar_set_appointment" } },
    ]),
    true,
  );
});

test("rejects padded function names so booking dispatch and batch guards agree", () => {
  assert.equal(
    hasInvalidVapiToolCallBatch([
      { id: "padded-booking", function: { name: " calendar_set_appointment " } },
    ]),
    true,
  );
  assert.equal(
    hasInvalidVapiToolCallBatch([
      { id: "padded-flat", name: "calendar_set_appointment " },
    ]),
    true,
  );
});

test("accepts valid nested and legacy flattened Vapi tool-call shapes", () => {
  assert.equal(
    hasInvalidVapiToolCallBatch([
      { id: "nested-1", function: { name: "calendar_slots", arguments: "{}" } },
      { id: "flat-2", name: "calendar_availability", arguments: "{}" },
    ]),
    false,
  );
});
