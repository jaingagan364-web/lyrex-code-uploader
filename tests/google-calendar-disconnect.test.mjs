import assert from "node:assert/strict";
import test from "node:test";

import {
  isGoogleTokenAlreadyRevoked,
  shouldRevokeGoogleGrant,
} from "../src/lib/google-calendar-disconnect.ts";

test("does not revoke a Google grant while another active Febily business uses it", () => {
  assert.equal(shouldRevokeGoogleGrant(true), false);
});

test("revokes a Google grant when no other active Febily business uses it", () => {
  assert.equal(shouldRevokeGoogleGrant(false), true);
});

test("treats only Google's explicit invalid_token response as already revoked", () => {
  assert.equal(isGoogleTokenAlreadyRevoked(400, "invalid_token"), true);
  assert.equal(isGoogleTokenAlreadyRevoked(200, "invalid_token"), false);
  assert.equal(isGoogleTokenAlreadyRevoked(400, "access_denied"), false);
  assert.equal(isGoogleTokenAlreadyRevoked(500, "invalid_token"), false);
  assert.equal(isGoogleTokenAlreadyRevoked(400, null), false);
});
