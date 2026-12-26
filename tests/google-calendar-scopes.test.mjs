import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

import {
  GOOGLE_CALENDAR_REQUIRED_SCOPES,
  GOOGLE_CALENDAR_SCOPES,
  resolveGoogleGrantedScopes,
} from "../src/lib/google-calendar-server.ts";

const callbackSource = readFileSync(
  new URL("../src/routes/api/calendar/google/callback.ts", import.meta.url),
  "utf8",
);

test("requests only the Calendar scopes used by the current events-based integration", () => {
  assert.deepEqual(GOOGLE_CALENDAR_REQUIRED_SCOPES, [
    "https://www.googleapis.com/auth/calendar.events",
    "https://www.googleapis.com/auth/calendar.calendarlist.readonly",
  ]);
  assert.deepEqual(GOOGLE_CALENDAR_SCOPES, [
    "openid",
    "email",
    ...GOOGLE_CALENDAR_REQUIRED_SCOPES,
  ]);
  assert.equal(
    GOOGLE_CALENDAR_SCOPES.includes("https://www.googleapis.com/auth/calendar.events.freebusy"),
    false,
  );
});

test("uses the exact requested scopes when OAuth omits the optional scope response", () => {
  assert.deepEqual(resolveGoogleGrantedScopes(undefined), GOOGLE_CALENDAR_SCOPES);
});

test("honours an explicit Google scope response without filling missing permissions", () => {
  assert.deepEqual(resolveGoogleGrantedScopes("openid email"), ["openid", "email"]);
  const missing = GOOGLE_CALENDAR_REQUIRED_SCOPES.filter(
    (scope) => !resolveGoogleGrantedScopes("openid email").includes(scope),
  );
  assert.deepEqual(missing, GOOGLE_CALENDAR_REQUIRED_SCOPES);
});

test("fails closed for malformed or empty explicit scope responses", () => {
  assert.deepEqual(resolveGoogleGrantedScopes(null), []);
  assert.deepEqual(resolveGoogleGrantedScopes(42), []);
  assert.deepEqual(resolveGoogleGrantedScopes(""), []);
  assert.deepEqual(resolveGoogleGrantedScopes("   "), []);
});

test("Google OAuth callback uses the verified granted-scope resolver", () => {
  assert.ok(callbackSource.includes("resolveGoogleGrantedScopes(tokens.scope)"));
});
