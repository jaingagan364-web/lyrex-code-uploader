import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

const setup = readFileSync(new URL("../src/routes/setup.tsx", import.meta.url), "utf8");

test("Setup exposes the existing-number Twilio import without a purchase flow", () => {
  assert.ok(setup.includes("Import an existing Twilio number"));
  assert.ok(setup.includes("This does not buy or rent a number"));
  assert.ok(setup.includes('placeholder="+1 541 320 0014"'));
  assert.ok(setup.includes("Twilio Account SID"));
  assert.ok(setup.includes("Twilio API Key SID"));
  assert.ok(setup.includes("Twilio API Key Secret"));
  assert.ok(setup.includes('type="password"'));
  assert.ok(setup.includes("Create a Standard API Key in the Twilio Console"));
  assert.ok(setup.includes("Do not enter your Twilio master Auth Token here"));
  assert.ok(!setup.includes("twilioAuthToken"));
});

test("Setup requires explicit acknowledgement before calling the import endpoint", () => {
  assert.ok(setup.includes("I own or am authorised to manage this Twilio number"));
  assert.ok(setup.includes("confirmTwilioVoiceRouting"));
  assert.ok(setup.includes("!confirmTwilioVoiceRouting"));
  assert.ok(setup.includes('fetch("/api/vapi/import-twilio-number"'));
  assert.ok(setup.includes("confirmVoiceRoutingChange: confirmTwilioVoiceRouting"));
  assert.ok(setup.includes("SMS routing is left unchanged"));
});

test("Setup clears Twilio credentials after an import attempt and keeps connection separate", () => {
  assert.ok(setup.includes("setTwilioApiKey(\"\")"));
  assert.ok(setup.includes("setTwilioApiSecret(\"\")"));
  assert.ok(setup.includes("setTwilioAccountSid(\"\")"));
  assert.ok(setup.includes("setTwilioPhoneNumber(\"\")"));
  assert.ok(setup.includes("setVapiPhoneNumberId(result.phoneNumberId)"));
  assert.ok(setup.includes('fetch("/api/vapi/phone-number"'));
  assert.ok(setup.includes("async function connectVapiPhoneNumber"));
});
