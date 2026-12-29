import assert from "node:assert/strict";
import test from "node:test";

import {
  getVapiProviderCredential,
  providerCredentialMatches,
} from "../src/lib/vapi-phone-number-provider.ts";

test("BYO phone numbers require a non-empty provider credential", () => {
  assert.deepEqual(getVapiProviderCredential("byo-phone-number", " cred_sip_123 "), {
    required: true,
    credentialId: "cred_sip_123",
  });
  assert.deepEqual(getVapiProviderCredential("byo-phone-number", undefined), {
    required: true,
    credentialId: null,
  });
  assert.deepEqual(getVapiProviderCredential("byo-phone-number", "   "), {
    required: true,
    credentialId: null,
  });
  assert.deepEqual(getVapiProviderCredential("byo-phone-number", "x".repeat(201)), {
    required: true,
    credentialId: null,
  });
});

test("non-BYO phone providers keep their provider-specific credential rules", () => {
  assert.deepEqual(getVapiProviderCredential("twilio", undefined), {
    required: false,
    credentialId: null,
  });
  assert.equal(providerCredentialMatches("twilio", null, undefined), true);
});

test("BYO credential must survive the Vapi routing PATCH and persisted read-back", () => {
  assert.equal(providerCredentialMatches("byo-phone-number", "cred_sip_123", "cred_sip_123"), true);
  assert.equal(providerCredentialMatches("byo-phone-number", "cred_sip_123", "cred_sip_other"), false);
  assert.equal(providerCredentialMatches("byo-phone-number", "cred_sip_123", undefined), false);
  assert.equal(providerCredentialMatches("byo-phone-number", null, "cred_sip_123"), false);
});
