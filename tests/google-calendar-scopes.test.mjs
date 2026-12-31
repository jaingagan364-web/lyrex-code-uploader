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
const connectSource = readFileSync(
  new URL("../src/routes/api/calendar/google/connect.ts", import.meta.url),
  "utf8",
);

test("requests only non-sensitive Calendar scopes used by the split availability/appointments design", () => {
  assert.deepEqual(GOOGLE_CALENDAR_REQUIRED_SCOPES, [
    "https://www.googleapis.com/auth/calendar.events.freebusy",
    "https://www.googleapis.com/auth/calendar.app.created",
    "https://www.googleapis.com/auth/calendar.calendarlist.readonly",
  ]);
  assert.deepEqual(GOOGLE_CALENDAR_SCOPES, [
    "openid",
    "email",
    ...GOOGLE_CALENDAR_REQUIRED_SCOPES,
  ]);
  assert.equal(
    GOOGLE_CALENDAR_SCOPES.includes("https://www.googleapis.com/auth/calendar.events"),
    false,
  );
  assert.ok(connectSource.includes('authorization.searchParams.set("include_granted_scopes", "false")'));
  assert.ok(connectSource.includes('authorization.searchParams.set("include_granted_scopes", "false")'));
  assert.ok(connectSource.includes('authorization.searchParams.set("prompt", "consent")'));
  assert.ok(connectSource.includes('authorization.searchParams.set("access_type", "offline")'));
  assert.ok(!connectSource.includes('authorization.searchParams.set("include_granted_scopes", "true")'));
  assert.ok(callbackSource.includes("storedGrantHasRequiredScopes"));
  assert.ok(callbackSource.includes("&& storedGrantHasRequiredScopes && existingConnection?.refresh_token_encrypted"));
});

test("calls the PostgreSQL 63-character RPC identifier exposed by PostgREST", () => {
  const rpcName = "save_business_google_calendar_connection_with_appointments_cale";
  assert.equal(rpcName.length, 63);
  assert.ok(callbackSource.includes(`"${rpcName}"`));
  assert.ok(!callbackSource.includes("save_business_google_calendar_connection_with_appointments_calendar"));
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
