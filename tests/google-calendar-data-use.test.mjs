import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

const read = (path) => readFileSync(new URL(path, import.meta.url), "utf8");

const googleCalendarServer = read("../src/lib/google-calendar-server.ts");
const calendarTools = read("../src/lib/vapi-calendar-tools.ts");
const calendarListRoute = read("../src/routes/api/calendar/google/calendars.ts");
const calendarSelectRoute = read("../src/routes/api/calendar/google/select.ts");
const setupRoute = read("../src/routes/setup.tsx");
const privacyPolicy = read("../src/routes/privacy.tsx");

test("Google Calendar event requests return only the fields needed for availability and idempotency", () => {
  assert.ok(googleCalendarServer.includes(
    '  "items(id,start,end,status,transparency,extendedProperties(private)),nextPageToken";',
  ));
  assert.ok(calendarTools.includes("fields: GOOGLE_CALENDAR_EVENTS_FIELDS"));
  assert.ok(calendarTools.includes('maxResults: "250"'));
  assert.ok(!calendarTools.includes('fields: "items(id,summary'));
});

test("Google Calendar list requests are limited to metadata used by setup", () => {
  assert.ok(googleCalendarServer.includes(
    '  "items(id,summary,primary,timeZone,accessRole),nextPageToken";',
  ));
  assert.ok(googleCalendarServer.includes(
    '  "items(id,accessRole,primary),nextPageToken";',
  ));
  assert.ok(googleCalendarServer.includes("export async function listGoogleCalendarItems<T>("));
  assert.ok(googleCalendarServer.includes("fields,"));
  assert.ok(googleCalendarServer.includes('maxResults: "250"'));
  assert.ok(googleCalendarServer.includes("GOOGLE_CALENDAR_LIST_MAX_PAGES = 20"));

  // Both setup routes must use the same bounded paginator and retain their
  // least-data field masks instead of issuing a truncated first-page request.
  assert.ok(calendarListRoute.includes("GOOGLE_CALENDAR_LIST_FIELDS"));
  assert.ok(calendarListRoute.includes("listGoogleCalendarItems<"));
  assert.ok(calendarListRoute.includes(">(accessToken, GOOGLE_CALENDAR_LIST_FIELDS)"));
  assert.ok(!calendarListRoute.includes("googleCalendarRequest<"));

  assert.ok(calendarSelectRoute.includes("GOOGLE_CALENDAR_SELECT_FIELDS"));
  assert.ok(calendarSelectRoute.includes("listGoogleCalendarItems<"));
  assert.ok(calendarSelectRoute.includes(">(accessToken, GOOGLE_CALENDAR_SELECT_FIELDS)"));
  assert.ok(!calendarSelectRoute.includes("googleCalendarRequest<"));
});

test("Google Calendar OAuth has an in-context disclosure and affirmative consent gate", () => {
  assert.ok(setupRoute.includes("calendarConsentAcknowledged, setCalendarConsentAcknowledged"));
  assert.ok(setupRoute.includes("Before you connect Google Calendar"));
  assert.ok(setupRoute.includes("<code>calendar.events</code> permission allows Febily to view"));
  assert.ok(setupRoute.includes("all calendars your connected Google account can access"));
  assert.ok(setupRoute.includes("single calendar you select for this business"));
  assert.ok(setupRoute.includes("event start and end times"));
  assert.ok(setupRoute.includes("resulting availability or available time slots"));
  assert.ok(setupRoute.includes("I understand and authorize Febily"));
  assert.ok(setupRoute.includes("if (!calendarConsentAcknowledged)"));
  assert.ok(setupRoute.includes(
    'disabled={legalAcceptanceRequired || calendarBusy || calendarStatus === "loading" || !calendarConsentAcknowledged || profileDirty}',
  ));
  assert.ok(setupRoute.includes('href="/privacy"'));
});

test("Privacy Policy documents Google data use, sharing, safeguards, deletion and Limited Use", () => {
  assert.ok(privacyPolicy.includes("verified connected Google account email"));
  assert.ok(privacyPolicy.includes("<code>calendar.events</code>"));
  assert.ok(privacyPolicy.includes("allows an app to view and edit events on all"));
  assert.ok(privacyPolicy.includes("calendars the connected Google account can access"));
  assert.match(privacyPolicy, /event\s+titles, descriptions, attendees, or locations/);
  assert.ok(privacyPolicy.includes("availability or available-time-slot information to Vapi"));
  assert.ok(privacyPolicy.includes("refresh token encrypted on its server"));
  assert.ok(privacyPolicy.includes("Disconnecting stops Febily from using that"));
  assert.ok(privacyPolicy.includes(
    "The use of information received from Google Workspace scopes will adhere to the",
  ));
  assert.ok(privacyPolicy.includes("including the Limited Use requirements"));
  assert.ok(privacyPolicy.includes("not sold, used for"));
  assert.ok(privacyPolicy.includes("creditworthiness or lending decisions"));
  assert.match(privacyPolicy, /develop,\s+train,\s+or improve generalized, non-personalized AI/);
  assert.match(privacyPolicy, /specific support action for which you have given explicit, documented agreement/);
  assert.match(privacyPolicy, /Aggregated and anonymised information may be\s+used for internal operations/);
});
