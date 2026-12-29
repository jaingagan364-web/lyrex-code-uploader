import assert from "node:assert/strict";
import test from "node:test";

import {
  classifyVapiReservationCall,
} from "../src/lib/vapi-reservation-reconciliation.ts";

const callId = "00000000-0000-4000-8000-000000000001";
const reservation = {
  id: "00000000-0000-4000-8000-000000000002",
  vapi_call_id: callId,
  business_id: "00000000-0000-4000-8000-000000000003",
  subscription_id: "00000000-0000-4000-8000-000000000004",
  billing_period_start: "2026-12-01T00:00:00.000Z",
  billing_period_end: "2027-01-01T00:00:00.000Z",
  started_at: "2026-12-14T12:00:00.000Z",
  reserved_seconds: 600,
};
const expectedOrg = "org-123";
const expectedAssistant = "assistant-123";

test("classifies a matching ended Vapi call for atomic settlement", () => {
  const result = classifyVapiReservationCall(
    {
      id: callId,
      orgId: expectedOrg,
      assistantId: expectedAssistant,
      status: "ended",
      type: "inboundPhoneCall",
      startedAt: "2026-12-14T12:00:00.000Z",
      endedAt: "2026-12-14T12:04:12.250Z",
      cost: 0.0425,
    },
    reservation,
    expectedOrg,
    expectedAssistant,
  );

  assert.deepEqual(result, {
    action: "settle",
    startedAt: "2026-12-14T12:00:00.000Z",
    endedAt: "2026-12-14T12:04:12.250Z",
    durationSeconds: 253,
    providerCostUsd: 0.0425,
    callType: "inboundPhoneCall",
  });
});

test("uses the reservation start time only when the authoritative call omits it", () => {
  const result = classifyVapiReservationCall(
    {
      id: callId,
      orgId: expectedOrg,
      assistantId: expectedAssistant,
      status: "ended",
      endedAt: "2026-12-14T12:00:30.000Z",
      cost: -1,
    },
    reservation,
    expectedOrg,
    expectedAssistant,
  );

  assert.equal(result.action, "settle");
  if (result.action !== "settle") return;
  assert.equal(result.startedAt, reservation.started_at);
  assert.equal(result.durationSeconds, 30);
  assert.equal(result.providerCostUsd, null);
  assert.equal(result.callType, null);
});

test("does not replace a present but malformed provider start time with the reservation fallback", () => {
  for (const startedAt of ["not-a-date", "", 12345, {}]) {
    const result = classifyVapiReservationCall(
      {
        id: callId,
        orgId: expectedOrg,
        assistantId: expectedAssistant,
        status: "ended",
        startedAt,
        endedAt: "2026-12-14T12:00:30.000Z",
      },
      reservation,
      expectedOrg,
      expectedAssistant,
    );

    assert.deepEqual(result, {
      action: "skip",
      reason: "provider_call_start_timestamp_invalid",
    });
  }
});

test("rejects calls with a mismatched call ID, organization, or assistant", () => {
  for (const call of [
    { id: "another-call", orgId: expectedOrg, assistantId: expectedAssistant, status: "ended" },
    { id: callId, orgId: "another-org", assistantId: expectedAssistant, status: "ended" },
    { id: callId, orgId: expectedOrg, assistantId: "another-assistant", status: "ended" },
  ]) {
    const result = classifyVapiReservationCall(
      call,
      reservation,
      expectedOrg,
      expectedAssistant,
    );
    assert.deepEqual(result, { action: "skip", reason: "provider_call_identity_mismatch" });
  }
});

test("terminates only a verified call that exceeded the configured 10-minute maximum", () => {
  const result = classifyVapiReservationCall(
    {
      id: callId,
      orgId: expectedOrg,
      assistantId: expectedAssistant,
      status: "in-progress",
      startedAt: "2026-12-14T12:00:00.000Z",
    },
    reservation,
    expectedOrg,
    expectedAssistant,
    new Date("2026-12-14T12:10:31.000Z"),
  );

  assert.deepEqual(result, {
    action: "terminate",
    reason: "call_exceeded_hard_maximum_duration",
  });
});

test("does not terminate a call before the hard duration plus grace", () => {
  const result = classifyVapiReservationCall(
    {
      id: callId,
      orgId: expectedOrg,
      assistantId: expectedAssistant,
      status: "in-progress",
      startedAt: "2026-12-14T12:00:00.000Z",
    },
    reservation,
    expectedOrg,
    expectedAssistant,
    new Date("2026-12-14T12:10:29.999Z"),
  );

  assert.deepEqual(result, {
    action: "skip",
    reason: "call_is_still_within_maximum_duration",
  });
});

test("does not release or settle an unknown provider status", () => {
  const result = classifyVapiReservationCall(
    {
      id: callId,
      orgId: expectedOrg,
      assistantId: expectedAssistant,
      status: "queued",
    },
    reservation,
    expectedOrg,
    expectedAssistant,
  );

  assert.deepEqual(result, {
    action: "skip",
    reason: "provider_call_status_queued",
  });
});

test("keeps an ended call reserved when its end timestamp is materially in the future", () => {
  const result = classifyVapiReservationCall(
    {
      id: callId,
      orgId: expectedOrg,
      assistantId: expectedAssistant,
      status: "ended",
      startedAt: "2026-12-14T12:00:00.000Z",
      endedAt: "2026-12-14T12:04:31.000Z",
    },
    reservation,
    expectedOrg,
    expectedAssistant,
    new Date("2026-12-14T12:04:00.000Z"),
  );

  assert.deepEqual(result, {
    action: "skip",
    reason: "ended_call_end_time_in_future",
  });
});

test("does not settle an ended call outside its reserved billing period", () => {
  const result = classifyVapiReservationCall(
    {
      id: callId,
      orgId: expectedOrg,
      assistantId: expectedAssistant,
      status: "ended",
      startedAt: "2027-01-01T00:00:00.000Z",
      endedAt: "2027-01-01T00:00:30.000Z",
    },
    reservation,
    expectedOrg,
    expectedAssistant,
    new Date("2027-01-01T00:01:00.000Z"),
  );

  assert.deepEqual(result, {
    action: "skip",
    reason: "ended_call_timestamps_outside_reserved_period",
  });
});

test("does not settle malformed or implausibly long ended-call records", () => {
  const base = {
    id: callId,
    orgId: expectedOrg,
    assistantId: expectedAssistant,
    status: "ended",
    startedAt: "2026-12-14T12:00:00.000Z",
  };

  assert.equal(
    classifyVapiReservationCall(
      { ...base, endedAt: "not-a-date" },
      reservation,
      expectedOrg,
      expectedAssistant,
    ).action,
    "skip",
  );
  assert.deepEqual(
    classifyVapiReservationCall(
      { ...base, endedAt: "2026-12-15T00:01:00.000Z" },
      reservation,
      expectedOrg,
      expectedAssistant,
    ),
    { action: "skip", reason: "ended_call_duration_out_of_range" },
  );
});

test("does not reconcile a reservation without a provider call ID", () => {
  const result = classifyVapiReservationCall(
    { id: callId, orgId: expectedOrg, assistantId: expectedAssistant, status: "ended" },
    { ...reservation, vapi_call_id: null },
    expectedOrg,
    expectedAssistant,
  );

  assert.deepEqual(result, {
    action: "skip",
    reason: "reservation_has_no_vapi_call_id",
  });
});
