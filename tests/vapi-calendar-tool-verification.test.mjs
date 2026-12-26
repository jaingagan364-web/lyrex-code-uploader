import assert from "node:assert/strict";
import test from "node:test";

import { calendarToolSetMatches } from "../src/lib/vapi-calendar-tool-verification.ts";

const webhook = {
  url: "https://preview.example.vercel.app/api/vapi/calendar-tools?bypass=private",
  credentialId: "credential_preview",
};

function fixtureTools() {
  return [
    {
      type: "function",
      async: false,
      id: "tool_availability",
      function: {
        name: "calendar_availability",
        description: "Check one appointment time.",
        parameters: {
          type: "object",
          additionalProperties: false,
          properties: {
            date: { type: "string" },
            time: { type: "string" },
            service_name: { type: "string" },
          },
          required: ["date", "time", "service_name"],
        },
      },
      server: { ...webhook },
    },
    {
      type: "function",
      async: false,
      id: "tool_slots",
      function: {
        name: "calendar_slots",
        description: "Find available appointment times.",
        parameters: {
          type: "object",
          additionalProperties: false,
          properties: {
            date: { type: "string" },
            service_name: { type: "string" },
          },
          required: ["date", "service_name"],
        },
      },
      server: { ...webhook },
    },
    {
      type: "function",
      async: false,
      id: "tool_booking",
      function: {
        name: "calendar_set_appointment",
        description: "Book a confirmed appointment.",
        parameters: {
          type: "object",
          additionalProperties: false,
          properties: {
            date: { type: "string" },
            time: { type: "string" },
            service_name: { type: "string" },
            customer_name: { type: "string" },
            customer_phone: { type: "string" },
          },
          required: [
            "date",
            "time",
            "service_name",
            "customer_name",
            "customer_phone",
          ],
        },
      },
      server: { ...webhook },
    },
  ];
}

test("accepts all three persisted Febily calendar tools with the expected Preview webhook", () => {
  const expected = fixtureTools();
  const persisted = structuredClone(expected);

  // Vapi may return JSON object keys in a different order; that is immaterial.
  persisted[0].function.parameters = {
    required: ["date", "time", "service_name"],
    properties: {
      service_name: { type: "string" },
      time: { type: "string" },
      date: { type: "string" },
    },
    additionalProperties: false,
    type: "object",
  };

  assert.equal(calendarToolSetMatches(persisted, expected), true);
});

test("rejects a missing, extra, or duplicated tool", () => {
  const expected = fixtureTools();

  assert.equal(calendarToolSetMatches(expected.slice(0, 2), expected), false);
  assert.equal(calendarToolSetMatches([...expected, expected[0]], expected), false);
  assert.equal(
    calendarToolSetMatches([expected[0], expected[1], expected[1]], expected),
    false,
  );
});

test("rejects a stale Preview webhook URL or credential", () => {
  const expected = fixtureTools();
  const staleUrl = structuredClone(expected);
  staleUrl[1].server.url = "https://old-preview.vercel.app/api/vapi/calendar-tools";

  const staleCredential = structuredClone(expected);
  staleCredential[2].server.credentialId = "credential_old";

  assert.equal(calendarToolSetMatches(staleUrl, expected), false);
  assert.equal(calendarToolSetMatches(staleCredential, expected), false);
});

test("rejects calendar tools that are asynchronous or omit the explicit synchronous setting", () => {
  const expected = fixtureTools();
  const asynchronous = structuredClone(expected);
  asynchronous[1].async = true;
  const unspecified = structuredClone(expected);
  delete unspecified[1].async;

  assert.equal(calendarToolSetMatches(asynchronous, expected), false);
  assert.equal(calendarToolSetMatches(unspecified, expected), false);
});

test("does not require a model-generated callback-consent boolean", () => {
  const booking = fixtureTools()[2].function.parameters;
  assert.equal(Object.hasOwn(booking.properties, "customer_contact_consent"), false);
  assert.equal(booking.required.includes("customer_contact_consent"), false);
});

test("rejects an out-of-date calendar function schema", () => {
  const expected = fixtureTools();
  const persisted = structuredClone(expected);
  persisted[2].function.parameters.required = [
    "date",
    "time",
    "service_name",
    "customer_name",
  ];

  assert.equal(calendarToolSetMatches(persisted, expected), false);
});
