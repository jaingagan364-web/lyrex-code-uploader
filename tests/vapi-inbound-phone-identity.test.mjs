import assert from "node:assert/strict";
import test from "node:test";

import { resolveVapiPhoneIdentity } from "../src/lib/vapi-inbound-phone-identity.ts";

test("accepts a consistent provider phone-number ID across Vapi payload locations", () => {
  const identity = resolveVapiPhoneIdentity(
    { phoneNumber: { id: "phone-123", number: "+15413200014" } },
    { phoneNumber: { id: "phone-123", number: "+15413200014" } },
    {
      phoneNumberId: "phone-123",
      phoneNumber: { id: "phone-123", number: "+15413200014" },
    },
  );

  assert.deepEqual(identity, {
    ok: true,
    phoneNumberId: "phone-123",
    phoneNumber: "+15413200014",
  });
});

test("accepts a call-level provider phone-number ID when other payload locations omit it", () => {
  assert.deepEqual(
    resolveVapiPhoneIdentity({}, {}, { phoneNumberId: "phone-123" }),
    { ok: true, phoneNumberId: "phone-123", phoneNumber: null },
  );
});

test("accepts a consistent phone number when Vapi omits the provider phone-number ID", () => {
  assert.deepEqual(
    resolveVapiPhoneIdentity(
      { phoneNumber: { number: "+15413200014" } },
      { phoneNumber: { number: "+15413200014" } },
      {},
    ),
    { ok: true, phoneNumberId: null, phoneNumber: "+15413200014" },
  );
});

test("rejects conflicting provider phone-number IDs even when the numbers match", () => {
  assert.deepEqual(
    resolveVapiPhoneIdentity(
      { phoneNumber: { id: "phone-a", number: "+15413200014" } },
      { phoneNumber: { id: "phone-a", number: "+15413200014" } },
      { phoneNumberId: "phone-b", phoneNumber: { id: "phone-a", number: "+15413200014" } },
    ),
    { ok: false },
  );
});

test("rejects conflicting phone numbers even when the provider ID matches", () => {
  assert.deepEqual(
    resolveVapiPhoneIdentity(
      { phoneNumber: { id: "phone-123", number: "+15413200014" } },
      { phoneNumber: { id: "phone-123", number: "+15413209999" } },
      { phoneNumberId: "phone-123" },
    ),
    { ok: false },
  );
});

test("rejects payloads without a usable phone ID or phone number", () => {
  for (const [payload, message, call] of [
    [{}, {}, {}],
    [null, {}, {}],
    [{}, null, {}],
    [{}, {}, null],
    [{ phoneNumber: { id: " " } }, {}, {}],
    [{ phoneNumber: { number: "x".repeat(41) } }, {}, {}],
  ]) {
    assert.deepEqual(resolveVapiPhoneIdentity(payload, message, call), { ok: false });
  }
});
