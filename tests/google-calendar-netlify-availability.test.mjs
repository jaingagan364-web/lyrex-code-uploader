import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

import { isGoogleCalendarIntegrationAvailable } from "../src/lib/google-calendar-server.ts";

const calendarsRoute = readFileSync(
  new URL("../src/routes/api/calendar/google/calendars.ts", import.meta.url),
  "utf8",
);
const setup = readFileSync(new URL("../src/routes/setup.tsx", import.meta.url), "utf8");
const statusRoute = readFileSync(
  new URL("../src/routes/api/calendar/google/status.ts", import.meta.url),
  "utf8",
);

const validKey = Buffer.alloc(32).toString("base64");
const completeNetlifyEnvironment = {
  SITE_ID: "private-netlify-site",
  GOOGLE_CALENDAR_CONNECT_ENABLED: "true",
  GOOGLE_NETLIFY_CALLBACKS_ENABLED: "true",
  GOOGLE_TOKEN_ENCRYPTION_KEY: validKey,
  GOOGLE_OAUTH_CLIENT_ID: "client-id",
  GOOGLE_OAUTH_CLIENT_SECRET: "client-secret",
  GOOGLE_OAUTH_REDIRECT_URI: "https://example.netlify.app/api/calendar/google/callback",
};

test("does not gate Vercel or local calendar access on Netlify-only switches", () => {
  assert.equal(isGoogleCalendarIntegrationAvailable({}), true);
  assert.equal(isGoogleCalendarIntegrationAvailable({
    GOOGLE_CALENDAR_CONNECT_ENABLED: "false",
    GOOGLE_NETLIFY_CALLBACKS_ENABLED: "false",
  }), true);
});

test("Netlify calendar access requires both opt-ins, the original encryption key, and OAuth configuration", () => {
  assert.equal(isGoogleCalendarIntegrationAvailable({ SITE_ID: "private-netlify-site" }), false);
  assert.equal(isGoogleCalendarIntegrationAvailable({
    ...completeNetlifyEnvironment,
    GOOGLE_NETLIFY_CALLBACKS_ENABLED: "false",
  }), false);
  assert.equal(isGoogleCalendarIntegrationAvailable({
    ...completeNetlifyEnvironment,
    GOOGLE_TOKEN_ENCRYPTION_KEY: "missing",
  }), false);
  assert.equal(isGoogleCalendarIntegrationAvailable({
    ...completeNetlifyEnvironment,
    GOOGLE_OAUTH_CLIENT_SECRET: "",
  }), false);
  assert.equal(isGoogleCalendarIntegrationAvailable(completeNetlifyEnvironment), true);
});

test("calendar list route returns a specific unavailable response before token decryption", () => {
  const guard = calendarsRoute.indexOf("if (!isGoogleCalendarIntegrationAvailable())");
  const tokenAccess = calendarsRoute.indexOf("getBusinessCalendarSelectionAccess(supabase, business.id)");
  assert.ok(guard >= 0 && tokenAccess > guard);
  assert.ok(calendarsRoute.includes("integrationUnavailable: true"));
  assert.ok(calendarsRoute.includes("Your saved connection has not been changed."));
});

test("Setup distinguishes an unavailable deployment and suppresses connection mutation controls", () => {
  assert.ok(setup.includes('| "unavailable">("loading")'));
  assert.ok(setup.includes("integrationAvailable?: boolean"));
  assert.ok(setup.includes("integrationUnavailable?: boolean"));
  assert.ok(statusRoute.includes("integrationAvailable: isGoogleCalendarIntegrationAvailable()"));
  assert.ok(setup.indexOf("if (status.integrationAvailable === false)") < setup.indexOf("if (!status.connected && !status.pendingSelection)"));
  assert.ok(setup.includes('setCalendarStatus("unavailable")'));
  assert.ok(setup.includes('"Unavailable on this deployment"'));
  assert.ok(setup.includes('{calendarStatus !== "unavailable" && ('));
});
