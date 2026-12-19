import assert from "node:assert/strict";
import test from "node:test";

import {
  GOOGLE_CALENDAR_REQUIRED_SCOPES,
  GOOGLE_CALENDAR_SCOPES,
} from "../src/lib/google-calendar-server.ts";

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
