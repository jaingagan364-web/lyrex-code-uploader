import assert from "node:assert/strict";
import test from "node:test";

import {
  isCallbackConsentQuestion,
  isCallbackReadBackQuestion,
  isClearAffirmativeConsent,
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
