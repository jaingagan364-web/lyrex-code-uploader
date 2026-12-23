import assert from "node:assert/strict";
import test from "node:test";

import { handleVapiAssistantRequest } from "../src/lib/vapi-inbound-phone.ts";

const callId = "call-inbound-test-001";
const phoneId = "phone-apex-test-001";
const phoneNumber = "+15413200014";
const assistantId = "assistant-apex-test-001";
const businessId = "business-apex-test-001";
const businessName = "Apex Style Studio";
const reservationId = "b2c8b7d2-48f0-4db1-8e31-54f8d44f9b20";

const env = {
  VERCEL_ENV: "preview",
  VAPI_PHONE_LAUNCH_ENABLED: "true",
  VAPI_ORG_ID: "org-febily-test",
  PADDLE_PRICE_STARTER: "pri_starter_test",
  PADDLE_PRICE_GROWTH: "pri_growth_test",
  PADDLE_PRICE_PREMIUM: "pri_premium_test",
};

function makeRequest(options = {}) {
  const {
    type = "assistant-request",
    orgId = env.VAPI_ORG_ID,
    callType = "inboundPhoneCall",
    callPhoneId = phoneId,
    topLevelPhoneId = phoneId,
    number = phoneNumber,
  } = options;

  return new Request("https://preview.febily.test/api/vapi/assistant-request", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({
      phoneNumber: { id: topLevelPhoneId, number },
      message: {
        type,
        call: {
          id: callId,
          orgId,
          type: callType,
          phoneNumberId: callPhoneId,
          phoneNumber: { id: callPhoneId, number },
        },
      },
    }),
  });
}

function makeRuntimeAssistant(overrides = {}) {
  return {
    id: assistantId,
    orgId: env.VAPI_ORG_ID,
    metadata: { febilyBusinessId: businessId },
    firstMessageMode: "assistant-speaks-first",
    firstMessage: "Thanks for calling Apex Style Studio. I'm the AI receptionist for Apex Style Studio. Your voice is processed in real time by AI service providers to help with your call. How can I help you today?",
    maxDurationSeconds: 600,
    artifactPlan: {
      recordingEnabled: false,
      loggingEnabled: false,
      pcapEnabled: false,
      videoRecordingEnabled: false,
      fullMessageHistoryEnabled: false,
      transcriptPlan: { enabled: false },
    },
    ...overrides,
  };
}

function makeSupabase({
  reserveData,
  reserveError = null,
  releaseError = null,
  businessData = {
    id: businessId,
    business_name: businessName,
    vapi_assistant_id: assistantId,
    vapi_provisioning_status: "provisioned",
  },
  businessLookupError = null,
}) {
  const calls = [];
  return {
    calls,
    client: {
      from(table) {
        assert.equal(table, "businesses");
        return {
          select() {
            const filters = [];
            const query = {
              eq(column, value) {
                filters.push([column, value]);
                return query;
              },
              async maybeSingle() {
                assert.deepEqual(filters, [
                  ["id", businessId],
                  ["vapi_assistant_id", assistantId],
                  ["vapi_provisioning_status", "provisioned"],
                ]);
                return { data: businessData, error: businessLookupError };
              },
            };
            return query;
          },
        };
      },
      rpc(name, args) {
        calls.push({ name, args });
        return {
          async abortSignal() {
            if (name === "reserve_vapi_inbound_call_minutes") {
              const data = reserveData && typeof reserveData === "object"
                ? { business_id: businessId, ...reserveData }
                : reserveData ?? null;
              return { data, error: reserveError };
            }
            if (name === "release_vapi_inbound_call_reservation") {
              return { data: true, error: releaseError };
            }
            throw new Error("Unexpected RPC: " + name);
          },
        };
      },
    },
  };
}

function makeDependencies(supabase, overrides = {}) {
  return {
    env: { ...env, ...overrides },
    createSupabase: () => supabase.client,
    hasLegalAcceptance: async () => true,
    fetchAssistant: async (requestedAssistantId) => ({
      assistant: makeRuntimeAssistant({ id: requestedAssistantId }),
      businessId,
    }),
  };
}

async function responseBody(response) {
  assert.ok(response);
  return response.json();
}

test("returns the verified saved assistant for a valid inbound request", async () => {
  const supabase = makeSupabase({
    reserveData: {
      state: "reserved",
      reservation_id: reservationId,
      assistant_id: assistantId,
      max_duration_seconds: 600,
      reused: false,
    },
  });

  const response = await handleVapiAssistantRequest(makeRequest(), makeDependencies(supabase));

  assert.equal(response.status, 200);
  assert.deepEqual(await responseBody(response), { assistantId });
  assert.equal(supabase.calls.length, 1);
  assert.equal(supabase.calls[0].name, "reserve_vapi_inbound_call_minutes");
  assert.deepEqual(supabase.calls[0].args, {
    p_vapi_phone_number_id: phoneId,
    p_phone_number: phoneNumber,
    p_vapi_call_id: callId,
    p_starter_price_id: env.PADDLE_PRICE_STARTER,
    p_growth_price_id: env.PADDLE_PRICE_GROWTH,
    p_premium_price_id: env.PADDLE_PRICE_PREMIUM,
  });
});

test("allows the Production inbound dispatcher only with both explicit opt-ins", async () => {
  const supabase = makeSupabase({
    reserveData: {
      state: "reserved",
      reservation_id: reservationId,
      assistant_id: assistantId,
      max_duration_seconds: 600,
      reused: false,
    },
  });
  const response = await handleVapiAssistantRequest(
    makeRequest(),
    makeDependencies(supabase, {
      VERCEL_ENV: "production",
      VAPI_PHONE_LAUNCH_ENABLED: "true",
      VAPI_PRODUCTION_PHONE_LAUNCH_ENABLED: "true",
    }),
  );

  assert.equal(response.status, 200);
  assert.deepEqual(await responseBody(response), { assistantId });
  assert.equal(supabase.calls.length, 1);
  assert.equal(supabase.calls[0].name, "reserve_vapi_inbound_call_minutes");
});

test("fails closed before reserving minutes when the business has not accepted current policies", async () => {
  const supabase = makeSupabase({
    reserveData: {
      state: "reserved",
      reservation_id: reservationId,
      assistant_id: assistantId,
      max_duration_seconds: 600,
      reused: false,
    },
  });
  const response = await handleVapiAssistantRequest(makeRequest(), {
    ...makeDependencies(supabase),
    hasLegalAcceptance: async () => false,
  });

  assert.equal(response.status, 200);
  assert.match((await responseBody(response)).error, /review updated service policies/i);
  assert.equal(supabase.calls.length, 0);
});

test("accepts an idempotent active reservation for the same inbound call", async () => {
  const supabase = makeSupabase({
    reserveData: {
      state: "active",
      reservation_id: reservationId,
      assistant_id: assistantId,
      max_duration_seconds: 600,
      reused: true,
    },
  });

  const response = await handleVapiAssistantRequest(makeRequest(), makeDependencies(supabase));

  assert.equal(response.status, 200);
  assert.deepEqual(await responseBody(response), { assistantId });
  assert.equal(supabase.calls.length, 1);
});


test("fails closed and releases the reservation if the first-message mode drifts in Vapi", async () => {
  const supabase = makeSupabase({
    reserveData: {
      state: "reserved",
      reservation_id: reservationId,
      assistant_id: assistantId,
      max_duration_seconds: 600,
    },
  });
  const dependencies = makeDependencies(supabase);
  dependencies.fetchAssistant = async () => ({
    assistant: makeRuntimeAssistant({ firstMessageMode: "assistant-waits-for-user" }),
    businessId,
  });

  const response = await handleVapiAssistantRequest(makeRequest(), dependencies);

  assert.equal(response.status, 200);
  assert.match((await responseBody(response)).error, /temporarily unavailable/i);
  assert.deepEqual(supabase.calls.map((call) => call.name), [
    "reserve_vapi_inbound_call_minutes",
    "release_vapi_inbound_call_reservation",
  ]);
});

test("fails closed and releases the reservation if the greeting, privacy plan, or business mapping drifts", async () => {
  const cases = [
    {
      assistant: makeRuntimeAssistant({ firstMessage: "Hello. How can I help?" }),
      businessId,
    },
    {
      assistant: makeRuntimeAssistant({
        artifactPlan: {
          recordingEnabled: true,
          loggingEnabled: false,
          pcapEnabled: false,
          videoRecordingEnabled: false,
          fullMessageHistoryEnabled: false,
          transcriptPlan: { enabled: false },
        },
      }),
      businessId,
    },
    {
      assistant: makeRuntimeAssistant(),
      businessId: "another-business",
    },
    {
      assistant: makeRuntimeAssistant({ metadata: { febilyBusinessId: "another-business" } }),
      businessId,
    },
  ];

  for (const item of cases) {
    const supabase = makeSupabase({
      reserveData: {
        state: "reserved",
        reservation_id: reservationId,
        assistant_id: assistantId,
        max_duration_seconds: 600,
      },
    });
    const dependencies = makeDependencies(supabase);
    dependencies.fetchAssistant = async () => item;

    const response = await handleVapiAssistantRequest(makeRequest(), dependencies);
    assert.equal(response.status, 200);
    assert.match((await responseBody(response)).error, /temporarily unavailable/i);
    assert.deepEqual(supabase.calls.map((call) => call.name), [
      "reserve_vapi_inbound_call_minutes",
      "release_vapi_inbound_call_reservation",
    ]);
  }
});

test("fails closed and releases the reservation when the live Vapi assistant cannot be fetched", async () => {
  const supabase = makeSupabase({
    reserveData: {
      state: "reserved",
      reservation_id: reservationId,
      assistant_id: assistantId,
      max_duration_seconds: 600,
    },
  });
  const dependencies = makeDependencies(supabase);
  dependencies.fetchAssistant = async () => {
    throw new Error("simulated Vapi API timeout");
  };

  const response = await handleVapiAssistantRequest(makeRequest(), dependencies);

  assert.equal(response.status, 200);
  assert.match((await responseBody(response)).error, /temporarily unavailable/i);
  assert.deepEqual(supabase.calls.map((call) => call.name), [
    "reserve_vapi_inbound_call_minutes",
    "release_vapi_inbound_call_reservation",
  ]);
});

test("does not query the database when phone identity conflicts across payload locations", async () => {
  const supabase = makeSupabase({ reserveData: null });
  const response = await handleVapiAssistantRequest(
    makeRequest({ topLevelPhoneId: "different-phone-id" }),
    makeDependencies(supabase),
  );

  assert.equal(response.status, 200);
  assert.match((await responseBody(response)).error, /not configured/i);
  assert.equal(supabase.calls.length, 0);
});

test("rejects a wrong Vapi organization or non-inbound call before reserving minutes", async () => {
  for (const options of [
    { orgId: "another-org" },
    { callType: "outboundPhoneCall" },
  ]) {
    const supabase = makeSupabase({ reserveData: null });
    const response = await handleVapiAssistantRequest(
      makeRequest(options),
      makeDependencies(supabase),
    );
    assert.equal(response.status, 200);
    assert.match((await responseBody(response)).error, /verify this business phone call/i);
    assert.equal(supabase.calls.length, 0);
  }
});

test("fails closed outside Preview or when phone launch is disabled", async () => {
  for (const overrides of [
    { VERCEL_ENV: "production" },
    {
      VERCEL_ENV: "production",
      VAPI_PHONE_LAUNCH_ENABLED: "true",
    },
    { VAPI_PHONE_LAUNCH_ENABLED: "false" },
  ]) {
    const supabase = makeSupabase({ reserveData: null });
    const response = await handleVapiAssistantRequest(
      makeRequest(),
      makeDependencies(supabase, overrides),
    );
    assert.equal(response.status, 200);
    assert.match((await responseBody(response)).error, /not active yet/i);
    assert.equal(supabase.calls.length, 0);
  }
});

test("returns a spoken denial for an unlinked number without inventing an assistant", async () => {
  const supabase = makeSupabase({ reserveData: { state: "phone_not_linked" } });
  const response = await handleVapiAssistantRequest(makeRequest(), makeDependencies(supabase));

  assert.equal(response.status, 200);
  const body = await responseBody(response);
  assert.match(body.error, /not connected to an active Febily receptionist/i);
  assert.equal("assistantId" in body, false);
  assert.equal(supabase.calls.length, 1);
});

test("returns a spoken denial for an exhausted subscription", async () => {
  const supabase = makeSupabase({ reserveData: { state: "exhausted" } });
  const response = await handleVapiAssistantRequest(makeRequest(), makeDependencies(supabase));

  assert.equal(response.status, 200);
  assert.match((await responseBody(response)).error, /used its included receptionist minutes/i);
  assert.equal(supabase.calls.length, 1);
});

test("releases an ambiguous reservation when the reservation RPC errors", async () => {
  const supabase = makeSupabase({
    reserveError: { message: "simulated RPC timeout" },
  });
  const response = await handleVapiAssistantRequest(makeRequest(), makeDependencies(supabase));

  assert.equal(response.status, 200);
  assert.match((await responseBody(response)).error, /temporarily unavailable/i);
  assert.deepEqual(supabase.calls.map((call) => call.name), [
    "reserve_vapi_inbound_call_minutes",
    "release_vapi_inbound_call_reservation",
  ]);
  assert.deepEqual(supabase.calls[1].args, { p_vapi_call_id: callId });
});

test("releases a reserved row if the reservation RPC response is malformed", async () => {
  const supabase = makeSupabase({
    reserveData: {
      state: "reserved",
      reservation_id: "not-a-uuid",
      assistant_id: assistantId,
      max_duration_seconds: 600,
    },
  });
  const response = await handleVapiAssistantRequest(makeRequest(), makeDependencies(supabase));

  assert.equal(response.status, 200);
  assert.match((await responseBody(response)).error, /temporarily unavailable/i);
  assert.deepEqual(supabase.calls.map((call) => call.name), [
    "reserve_vapi_inbound_call_minutes",
    "release_vapi_inbound_call_reservation",
  ]);
});

test("returns no assistant for malformed JSON or non-assistant messages", async () => {
  const supabase = makeSupabase({ reserveData: null });
  const invalidJson = new Request("https://preview.febily.test/api/vapi/assistant-request", {
    method: "POST",
    body: "{",
  });
  const invalidResponse = await handleVapiAssistantRequest(
    invalidJson,
    makeDependencies(supabase),
  );
  assert.equal(invalidResponse.status, 400);

  const ignoredResponse = await handleVapiAssistantRequest(
    makeRequest({ type: "end-of-call-report" }),
    makeDependencies(supabase),
  );
  assert.equal(ignoredResponse, null);
  assert.equal(supabase.calls.length, 0);
});
