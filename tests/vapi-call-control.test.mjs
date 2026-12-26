import assert from "node:assert/strict";
import test from "node:test";

import {
  endUnmeteredVapiCall,
  getTrustedVapiCallControlUrl,
  speakAndEndVapiCall,
} from "../src/lib/vapi-call-control.ts";

test("keeps the legacy reservation-guard name as an alias of generic call termination", () => {
  assert.equal(endUnmeteredVapiCall, speakAndEndVapiCall);
});

const callId = "00000000-0000-4000-8000-000000000001";

test("accepts the call-specific HTTPS Vapi control URL", () => {
  const url =
    "https://phone-call-websocket.aws-us-west-2-backend-production1.vapi.ai/" +
    callId +
    "/control";

  assert.equal(
    getTrustedVapiCallControlUrl({ monitor: { controlUrl: url } }, callId),
    url,
  );
});

test("rejects non-HTTPS, non-Vapi, and lookalike hosts", () => {
  for (const url of [
    `http://phone-call-websocket.vapi.ai/${callId}/control`,
    `https://vapi.ai.attacker.example/${callId}/control`,
    `https://attacker-vapi.ai/${callId}/control`,
    `https://localhost/${callId}/control`,
  ]) {
    assert.equal(
      getTrustedVapiCallControlUrl({ monitor: { controlUrl: url } }, callId),
      null,
      url,
    );
  }
});

test("rejects a control URL for another call or a non-control endpoint", () => {
  assert.equal(
    getTrustedVapiCallControlUrl(
      { monitor: { controlUrl: "https://phone-call-websocket.vapi.ai/other-call/control" } },
      callId,
    ),
    null,
  );
  assert.equal(
    getTrustedVapiCallControlUrl(
      { monitor: { controlUrl: `https://phone-call-websocket.vapi.ai/${callId}/listen` } },
      callId,
    ),
    null,
  );
  assert.equal(
    getTrustedVapiCallControlUrl(
      { monitor: { controlUrl: `https://phone-call-websocket.vapi.ai/extra/${callId}/control` } },
      callId,
    ),
    null,
  );
});

test("rejects credentials, custom ports, fragments, and malformed URLs", () => {
  for (const url of [
    `https://user:pass@phone-call-websocket.vapi.ai/${callId}/control`,
    `https://phone-call-websocket.vapi.ai:8443/${callId}/control`,
    `https://phone-call-websocket.vapi.ai/${callId}/control#fragment`,
    "not a URL",
  ]) {
    assert.equal(
      getTrustedVapiCallControlUrl({ monitor: { controlUrl: url } }, callId),
      null,
      url,
    );
  }
});

test("rejects missing or malformed call control metadata", () => {
  assert.equal(getTrustedVapiCallControlUrl({}, callId), null);
  assert.equal(
    getTrustedVapiCallControlUrl({ monitor: {} }, callId),
    null,
  );
  assert.equal(
    getTrustedVapiCallControlUrl(
      { monitor: { controlUrl: "https://phone-call-websocket.vapi.ai/" + callId + "/control" } },
      "",
    ),
    null,
  );
});

async function withVapiEnvironment(run) {
  const previousPrivateKey = process.env["VAPI_PRIVATE_KEY"];
  const previousOrgId = process.env["VAPI_ORG_ID"];
  process.env["VAPI_PRIVATE_KEY"] = "test-private-key";
  process.env["VAPI_ORG_ID"] = "test-org";
  try {
    return await run();
  } finally {
    if (previousPrivateKey === undefined) delete process.env["VAPI_PRIVATE_KEY"];
    else process.env["VAPI_PRIVATE_KEY"] = previousPrivateKey;
    if (previousOrgId === undefined) delete process.env["VAPI_ORG_ID"];
    else process.env["VAPI_ORG_ID"] = previousOrgId;
  }
}

test("fetches and verifies the authoritative active call before sending control", async () => {
  await withVapiEnvironment(async () => {
    const originalFetch = globalThis.fetch;
    const calls = [];
    globalThis.fetch = async (input, init) => {
      calls.push({ url: String(input), init });
      if (String(input) === `https://api.vapi.ai/call/${callId}`) {
        return new Response(JSON.stringify({
          id: callId,
          orgId: "test-org",
          assistantId: "assistant-123",
          status: "in-progress",
          monitor: {
            controlUrl: `https://phone-call-websocket.vapi.ai/${callId}/control`,
          },
        }), { status: 200 });
      }
      return new Response(JSON.stringify({ status: "ok" }), { status: 200 });
    };

    try {
      await speakAndEndVapiCall(
        callId,
        "assistant-123",
        "Reservation unavailable. Goodbye.",
      );

      assert.equal(calls.length, 2);
      assert.equal(calls[0].url, `https://api.vapi.ai/call/${callId}`);
      assert.equal(calls[0].init.headers.authorization, "Bearer test-private-key");
      assert.equal(calls[1].url, `https://phone-call-websocket.vapi.ai/${callId}/control`);
      assert.equal(calls[1].init.method, "POST");
      const payload = JSON.parse(calls[1].init.body);
      assert.equal(payload.type, "say");
      assert.equal(payload.content, "Reservation unavailable. Goodbye.");
      assert.equal(payload.endCallAfterSpoken, true);
      assert.equal(payload.interruptAssistantEnabled, true);
      assert.equal(payload.interruptionsEnabled, false);
      assert.equal(calls[1].init.headers.authorization, undefined);
    } finally {
      globalThis.fetch = originalFetch;
    }
  });
});

test("fetches the authoritative call before using a missing event control URL", async () => {
  await withVapiEnvironment(async () => {
    const originalFetch = globalThis.fetch;
    const calls = [];
    const controlUrl = `https://phone-call-websocket.vapi.ai/${callId}/control`;
    globalThis.fetch = async (input, init) => {
      calls.push({ url: String(input), init });
      if (String(input) === `https://api.vapi.ai/call/${callId}`) {
        return new Response(JSON.stringify({
          id: callId,
          orgId: "test-org",
          assistantId: "assistant-123",
          status: "in-progress",
          monitor: { controlUrl },
        }), { status: 200 });
      }
      return new Response(JSON.stringify({ status: "ok" }), { status: 200 });
    };

    try {
      await endUnmeteredVapiCall(
        callId,
        "assistant-123",
        "Reservation unavailable. Goodbye.",
      );

      assert.equal(calls.length, 2);
      assert.equal(calls[0].init.headers.authorization, "Bearer test-private-key");
      assert.equal(calls[1].url, controlUrl);
      assert.equal(calls[1].init.headers.authorization, undefined);
      assert.equal(JSON.parse(calls[1].init.body).endCallAfterSpoken, true);
    } finally {
      globalThis.fetch = originalFetch;
    }
  });
});

test("does not control a call whose authoritative owner does not match", async () => {
  await withVapiEnvironment(async () => {
    const originalFetch = globalThis.fetch;
    const calls = [];
    globalThis.fetch = async (input, init) => {
      calls.push({ url: String(input), init });
      return new Response(JSON.stringify({
        id: callId,
        orgId: "another-org",
        assistantId: "assistant-123",
        status: "in-progress",
        monitor: {
          controlUrl: `https://phone-call-websocket.vapi.ai/${callId}/control`,
        },
      }), { status: 200 });
    };

    try {
      await assert.rejects(
        endUnmeteredVapiCall(callId, "assistant-123", "Stop."),
        /ownership could not be verified/,
      );
      assert.equal(calls.length, 1);
    } finally {
      globalThis.fetch = originalFetch;
    }
  });
});

test("does not send a control command when the authoritative call has no control URL", async () => {
  await withVapiEnvironment(async () => {
    const originalFetch = globalThis.fetch;
    let calls = 0;
    globalThis.fetch = async () => {
      calls += 1;
      return new Response(JSON.stringify({
        id: callId,
        orgId: "test-org",
        assistantId: "assistant-123",
        status: "in-progress",
        monitor: {},
      }), { status: 200 });
    };

    try {
      await assert.rejects(
        endUnmeteredVapiCall(callId, "assistant-123", "Stop."),
        /trusted control URL/,
      );
      assert.equal(calls, 1);
    } finally {
      globalThis.fetch = originalFetch;
    }
  });
});

test("does not use a control URL when the authoritative call is not active", async () => {
  await withVapiEnvironment(async () => {
    const originalFetch = globalThis.fetch;
    let calls = 0;
    globalThis.fetch = async () => {
      calls += 1;
      return new Response(JSON.stringify({
        id: callId,
        orgId: "test-org",
        assistantId: "assistant-123",
        status: "queued",
        monitor: {
          controlUrl: `https://phone-call-websocket.vapi.ai/${callId}/control`,
        },
      }), { status: 200 });
    };

    try {
      await assert.rejects(
        endUnmeteredVapiCall(callId, "assistant-123", "Stop."),
        /not yet in a controllable active state/,
      );
      assert.equal(calls, 1);
    } finally {
      globalThis.fetch = originalFetch;
    }
  });
});

test("does not control a call assigned to a different assistant", async () => {
  await withVapiEnvironment(async () => {
    const originalFetch = globalThis.fetch;
    let calls = 0;
    globalThis.fetch = async () => {
      calls += 1;
      return new Response(JSON.stringify({
        id: callId,
        orgId: "test-org",
        assistantId: "different-assistant",
        status: "in-progress",
        monitor: {
          controlUrl: `https://phone-call-websocket.vapi.ai/${callId}/control`,
        },
      }), { status: 200 });
    };

    try {
      await assert.rejects(
        endUnmeteredVapiCall(callId, "assistant-123", "Stop."),
        /ownership could not be verified/,
      );
      assert.equal(calls, 1);
    } finally {
      globalThis.fetch = originalFetch;
    }
  });
});

test("does not send a control command for a call already ended", async () => {
  await withVapiEnvironment(async () => {
    const originalFetch = globalThis.fetch;
    const calls = [];
    globalThis.fetch = async (input, init) => {
      calls.push({ url: String(input), init });
      return new Response(JSON.stringify({
        id: callId,
        orgId: "test-org",
        assistantId: "assistant-123",
        status: "ended",
        monitor: {
          controlUrl: `https://phone-call-websocket.vapi.ai/${callId}/control`,
        },
      }), { status: 200 });
    };

    try {
      await endUnmeteredVapiCall(callId, "assistant-123", "Stop.");
      assert.equal(calls.length, 1);
    } finally {
      globalThis.fetch = originalFetch;
    }
  });
});

test("falls back to ending the call when the server-authored refusal is rejected", async () => {
  await withVapiEnvironment(async () => {
    const originalFetch = globalThis.fetch;
    const calls = [];
    globalThis.fetch = async (input, init) => {
      calls.push({ url: String(input), init });
      if (String(input) === `https://api.vapi.ai/call/${callId}`) {
        return new Response(JSON.stringify({
          id: callId,
          orgId: "test-org",
          assistantId: "assistant-123",
          status: "in-progress",
          monitor: {
            controlUrl: `https://phone-call-websocket.vapi.ai/${callId}/control`,
          },
        }), { status: 200 });
      }
      if (calls.length === 2) {
        return new Response(JSON.stringify({ error: "say unavailable" }), { status: 503 });
      }
      return new Response(JSON.stringify({ status: "ok" }), { status: 200 });
    };

    try {
      await speakAndEndVapiCall(callId, "assistant-123", "The appointment was not created. Goodbye.");
      assert.equal(calls.length, 3);
      assert.equal(JSON.parse(calls[1].init.body).type, "say");
      assert.equal(JSON.parse(calls[2].init.body).type, "end-call");
      assert.equal(calls[2].init.method, "POST");
    } finally {
      globalThis.fetch = originalFetch;
    }
  });
});

test("falls back to ending the call when the refusal command times out or throws", async () => {
  await withVapiEnvironment(async () => {
    const originalFetch = globalThis.fetch;
    const calls = [];
    globalThis.fetch = async (input, init) => {
      calls.push({ url: String(input), init });
      if (String(input) === `https://api.vapi.ai/call/${callId}`) {
        return new Response(JSON.stringify({
          id: callId,
          orgId: "test-org",
          assistantId: "assistant-123",
          status: "in-progress",
          monitor: {
            controlUrl: `https://phone-call-websocket.vapi.ai/${callId}/control`,
          },
        }), { status: 200 });
      }
      if (calls.length === 2) throw new Error("simulated network timeout");
      return new Response(JSON.stringify({ status: "ok" }), { status: 200 });
    };

    try {
      await speakAndEndVapiCall(callId, "assistant-123", "The appointment was not created. Goodbye.");
      assert.equal(calls.length, 3);
      assert.equal(JSON.parse(calls[2].init.body).type, "end-call");
    } finally {
      globalThis.fetch = originalFetch;
    }
  });
});

test("reports failure when both refusal speech and fallback call termination fail", async () => {
  await withVapiEnvironment(async () => {
    const originalFetch = globalThis.fetch;
    const calls = [];
    globalThis.fetch = async (input, init) => {
      calls.push({ url: String(input), init });
      if (String(input) === `https://api.vapi.ai/call/${callId}`) {
        return new Response(JSON.stringify({
          id: callId,
          orgId: "test-org",
          assistantId: "assistant-123",
          status: "in-progress",
          monitor: {
            controlUrl: `https://phone-call-websocket.vapi.ai/${callId}/control`,
          },
        }), { status: 200 });
      }
      return new Response(JSON.stringify({ error: "control unavailable" }), { status: 503 });
    };

    try {
      await assert.rejects(
        speakAndEndVapiCall(callId, "assistant-123", "The appointment was not created. Goodbye."),
        /rejected both the server-authored refusal and the fallback end-call command/,
      );
      assert.equal(calls.length, 3);
      assert.equal(JSON.parse(calls[2].init.body).type, "end-call");
    } finally {
      globalThis.fetch = originalFetch;
    }
  });
});
