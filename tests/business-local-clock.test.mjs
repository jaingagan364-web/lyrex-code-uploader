import assert from "node:assert/strict";
import test from "node:test";

import { formatBusinessLocalClock } from "../src/lib/business-local-clock.ts";

test("formats a timestamp using the saved business timezone across a UTC date boundary", () => {
  const clock = formatBusinessLocalClock(
    new Date("2026-12-26T06:41:36.000Z"),
    "America/Los_Angeles",
  );

  assert.deepEqual(clock, {
    date: "2026-12-25",
    dateTime: "Friday, December 25, 2026, 10:41 PM",
  });
});

test("advances the business-local date at its own midnight, not UTC midnight", () => {
  const clock = formatBusinessLocalClock(
    new Date("2026-12-26T08:05:00.000Z"),
    "America/Los_Angeles",
  );

  assert.deepEqual(clock, {
    date: "2026-12-26",
    dateTime: "Saturday, December 26, 2026, 12:05 AM",
  });
});

test("applies daylight-saving time for the requested business timezone", () => {
  const winter = formatBusinessLocalClock(
    new Date("2026-12-26T20:00:00.000Z"),
    "America/Los_Angeles",
  );
  const summer = formatBusinessLocalClock(
    new Date("2026-07-01T19:00:00.000Z"),
    "America/Los_Angeles",
  );

  assert.equal(winter.dateTime, "Saturday, December 26, 2026, 12:00 PM");
  assert.equal(summer.dateTime, "Wednesday, July 1, 2026, 12:00 PM");
});

test("rejects invalid timestamps and invalid or missing business timezones", () => {
  assert.throws(
    () => formatBusinessLocalClock(new Date(Number.NaN), "America/Los_Angeles"),
    /valid server timestamp/i,
  );
  assert.throws(
    () => formatBusinessLocalClock(new Date("2026-12-26T00:00:00Z"), ""),
    /timezone is not configured/i,
  );
  assert.throws(
    () => formatBusinessLocalClock(new Date("2026-12-26T00:00:00Z"), "Not/A_Timezone"),
    RangeError,
  );
});
