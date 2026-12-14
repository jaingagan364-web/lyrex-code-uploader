import assert from "node:assert/strict";
import test from "node:test";

import {
  getTrustedVapiCallControlUrl,
} from "../src/lib/vapi-call-control.ts";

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
