import assert from "node:assert/strict";
import test from "node:test";

import {
  buildTwilioPhoneNumberImportPayload,
  isValidTwilioAccountSid,
  isValidTwilioApiKeySid,
  isValidTwilioApiSecret,
  normalizeTwilioImportNumber,
} from "../src/lib/vapi-twilio-import.ts";

const server = {
  url: "https://hooks-staging.febily.com/api/vapi/usage",
  credentialId: "vapi-webhook-credential",
  timeoutSeconds: 20,
};

const credentials = {
  number: "+1 (541) 320-0014",
  accountSid: "AC" + "a".repeat(32),
  apiKey: "SK" + "b".repeat(32),
  apiSecret: "c".repeat(32),
};

test("normalizes a caller-supplied E.164 Twilio phone number", () => {
  assert.equal(normalizeTwilioImportNumber(credentials.number), "+15413200014");
  assert.equal(normalizeTwilioImportNumber("+44 20 7946 0958"), "+442079460958");
});

test("rejects invalid Twilio phone-number formats", () => {
  for (const value of [null, 123, "", "5413200014", "sip:example.com", "+0123456789", "+1" + "1".repeat(20)]) {
    assert.equal(normalizeTwilioImportNumber(value), null);
  }
});

test("validates the Twilio Account SID and API key SID formats", () => {
  assert.equal(isValidTwilioAccountSid(credentials.accountSid), true);
  assert.equal(isValidTwilioAccountSid("SK" + "a".repeat(32)), false);
  assert.equal(isValidTwilioAccountSid("AC" + "a".repeat(31)), false);
  assert.equal(isValidTwilioApiKeySid(credentials.apiKey), true);
  assert.equal(isValidTwilioApiKeySid("AC" + "b".repeat(32)), false);
});

test("validates API secrets without trimming or modifying the secret", () => {
  assert.equal(isValidTwilioApiSecret(credentials.apiSecret), true);
  assert.equal(isValidTwilioApiSecret("short"), false);
  assert.equal(isValidTwilioApiSecret(" " + credentials.apiSecret), false);
  assert.equal(isValidTwilioApiSecret("a".repeat(257)), false);
});

test("builds a Twilio import request using an API key, preserves the original secret, and leaves SMS untouched", () => {
  const payload = buildTwilioPhoneNumberImportPayload(
    credentials,
    "Febily Test Business",
    server,
  );

  assert.deepEqual(payload, {
    provider: "twilio",
    number: "+15413200014",
    twilioAccountSid: credentials.accountSid,
    twilioApiKey: credentials.apiKey,
    twilioApiSecret: credentials.apiSecret,
    smsEnabled: false,
    name: "Febily Test Business",
    server,
  });
  assert.equal("twilioAuthToken" in payload, false);
});

test("rejects incomplete credentials or webhook routing before any provider request can be made", () => {
  assert.throws(
    () => buildTwilioPhoneNumberImportPayload(
      { ...credentials, apiSecret: "" },
      "Febily",
      server,
    ),
    /invalid/i,
  );

  assert.throws(
    () => buildTwilioPhoneNumberImportPayload(
      credentials,
      "Febily",
      { ...server, credentialId: "" },
    ),
    /routing/i,
  );
});

test("limits the provider-side phone-number label to 40 characters", () => {
  const payload = buildTwilioPhoneNumberImportPayload(
    credentials,
    "F".repeat(100),
    server,
  );
  assert.equal(payload.name.length, 40);
});
