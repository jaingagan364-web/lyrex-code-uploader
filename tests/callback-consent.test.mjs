import assert from "node:assert/strict";
import test from "node:test";

import {
  isCallbackConsentQuestion,
  isCallbackReadBackQuestion,
  isClearAffirmativeConsent,
  verifySpokenCallbackConsent,
} from "../src/lib/callback-consent.ts";

test("accepts the standalone appointment-only callback consent question", () => {
  assert.equal(
    isCallbackConsentQuestion("May I save this number only for appointment-related contact?"),
    true,
  );
  assert.equal(
    isCallbackConsentQuestion("Could we store the callback number only for appointment contact."),
    true,
  );
});

test("rejects combined questions and broader or unrelated consent purposes", () => {
  assert.equal(
    isCallbackConsentQuestion("May I save this number only for appointment-related contact, and what time works?"),
    false,
  );
  assert.equal(
    isCallbackConsentQuestion("May I save this number for appointments and promotions?"),
    false,
  );
  assert.equal(
    isCallbackConsentQuestion("Can I keep your phone number for future contact?"),
    false,
  );
});

test("requires the exact callback digits and an explicit read-back confirmation question", () => {
  assert.equal(
    isCallbackReadBackQuestion("I have 415-555-1212. Is that correct?", "4155551212"),
    true,
  );
  assert.equal(
    isCallbackReadBackQuestion("I have 415-555-1213. Is that correct?", "4155551212"),
    false,
  );
  assert.equal(
    isCallbackReadBackQuestion("I have +1 (415) 555-1212. Is that correct?", "4155551212"),
    true,
  );
  assert.equal(
    isCallbackReadBackQuestion("I have 1415-555-1212. Is that correct?", "4155551212"),
    false,
  );
  assert.equal(
    isCallbackReadBackQuestion("I have 415-555-1212 ext 9. Is that correct?", "4155551212"),
    false,
  );
  assert.equal(
    isCallbackReadBackQuestion("Your number is 415-555-1212.", "4155551212"),
    false,
  );
});

test("accepts only clear, complete affirmative replies", () => {
  for (const reply of ["yes", "Yeah!", "yep", "Absolutely", "Of course", "No problem", "No worries"]) {
    assert.equal(isClearAffirmativeConsent(reply), true, reply);
  }
});

test("rejects negative, hesitant, or qualified replies", () => {
  for (const reply of ["no", "not really", "I don't think so", "okay, I guess", "yes, but don't save it", "sure, maybe"]) {
    assert.equal(isClearAffirmativeConsent(reply), false, reply);
  }
});

const callbackNumber = "+14155551212";

function transcript(...turns) {
  return { messages: turns.map(([role, message]) => ({ role, message })) };
}

const validReadBack = ["assistant", "I have 415-555-1212. Is that correct?"];
const validNumberReply = ["user", "Yes"];
const validPermissionQuestion = [
  "assistant",
  "May I save this number only for appointment-related contact?",
];
const validPermissionReply = ["user", "Yes"];

test("accepts the complete read-back and separate appointment-only permission sequence", () => {
  const artifact = transcript(
    validReadBack,
    validNumberReply,
    validPermissionQuestion,
    validPermissionReply,
  );
  assert.deepEqual(verifySpokenCallbackConsent(artifact, callbackNumber), { ok: true });
});

test("rejects a permission question without a preceding callback-number read-back", () => {
  const artifact = transcript(validPermissionQuestion, validPermissionReply);
  assert.equal(verifySpokenCallbackConsent(artifact, callbackNumber).ok, false);
});

test("rejects a read-back containing a different callback number", () => {
  const artifact = transcript(
    ["assistant", "I have 415-555-1213. Is that correct?"],
    validNumberReply,
    validPermissionQuestion,
    validPermissionReply,
  );
  assert.equal(verifySpokenCallbackConsent(artifact, callbackNumber).ok, false);
});

test("requires the caller's first reply to directly answer the number read-back", () => {
  const artifact = transcript(
    validReadBack,
    ["assistant", "I can help with that."],
    validNumberReply,
    validPermissionQuestion,
    validPermissionReply,
  );
  assert.equal(verifySpokenCallbackConsent(artifact, callbackNumber).ok, false);
});

test("rejects a number confirmation that is later retracted", () => {
  const artifact = transcript(
    validReadBack,
    validNumberReply,
    ["user", "Actually, that number is wrong."],
    validPermissionQuestion,
    validPermissionReply,
  );
  assert.equal(verifySpokenCallbackConsent(artifact, callbackNumber).ok, false);
});

test("requires the first reply after the separate permission question to be affirmative", () => {
  const artifact = transcript(
    validReadBack,
    validNumberReply,
    validPermissionQuestion,
    ["user", "What will you use it for?"],
    validPermissionReply,
  );
  assert.equal(verifySpokenCallbackConsent(artifact, callbackNumber).ok, false);
});

test("rejects a permission that is later retracted", () => {
  const artifact = transcript(
    validReadBack,
    validNumberReply,
    validPermissionQuestion,
    validPermissionReply,
    ["user", "Actually, don't save it."],
  );
  assert.equal(verifySpokenCallbackConsent(artifact, callbackNumber).ok, false);
});

test("rejects missing or malformed transcript artifacts", () => {
  assert.equal(verifySpokenCallbackConsent(null, callbackNumber).ok, false);
  assert.equal(verifySpokenCallbackConsent({ messages: [{ role: "user", message: "Yes" }] }, callbackNumber).ok, false);
});
