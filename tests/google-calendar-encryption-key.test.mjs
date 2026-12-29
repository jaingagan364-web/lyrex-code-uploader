import assert from "node:assert/strict";
import test from "node:test";

import { isValidGoogleTokenEncryptionKey } from "../src/lib/google-calendar-server.ts";

test("accepts a canonical base64-encoded 32-byte Google token key", () => {
  assert.equal(isValidGoogleTokenEncryptionKey("AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA="), true);
});

test("rejects a missing, malformed, or wrong-length Google token key", () => {
  assert.equal(isValidGoogleTokenEncryptionKey(undefined), false);
  assert.equal(isValidGoogleTokenEncryptionKey(null), false);
  assert.equal(isValidGoogleTokenEncryptionKey(""), false);
  assert.equal(isValidGoogleTokenEncryptionKey("not-base64!"), false);
  assert.equal(isValidGoogleTokenEncryptionKey("c2hvcnQ="), false);
  assert.equal(isValidGoogleTokenEncryptionKey(" AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA= "), true);
});

test("rejects non-canonical base64 values that decode ambiguously", () => {
  assert.equal(isValidGoogleTokenEncryptionKey("AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA==="), false);
  assert.equal(isValidGoogleTokenEncryptionKey("AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA"), false);
});
