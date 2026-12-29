import assert from "node:assert/strict";
import test from "node:test";

import {
  businessLocalDate,
  dayBounds,
  findService,
  resolveService,
  isPastBusinessLocalDate,
  isWithinBookingHorizon,
  MAX_BOOKING_DAYS_AHEAD,
  openingHoursForDate,
  resolveLocalDateTime,
  formatAvailableSlotLabels,
  serviceFromText,
  slotFitsOpeningHours,
} from "../src/lib/calendar-time.ts";

test("resolves a normal business-local time in Los Angeles", () => {
  const result = resolveLocalDateTime("2026-07-01", "09:00", "America/Los_Angeles");

  assert.equal(result.reason, null);
  assert.equal(result.instant?.toISOString(), "2026-07-01T16:00:00.000Z");
});

test("rejects a nonexistent local time during the spring DST jump", () => {
  const result = resolveLocalDateTime("2026-03-08", "02:30", "America/Los_Angeles");

  assert.equal(result.instant, null);
  assert.equal(result.reason, "nonexistent_local_time");
});

test("rejects an ambiguous local time during the fall DST repeat", () => {
  const result = resolveLocalDateTime("2026-11-01", "01:30", "America/Los_Angeles");

  assert.equal(result.instant, null);
  assert.equal(result.reason, "ambiguous_local_time");
});

test("resolves a timezone with a non-hour UTC offset", () => {
  const result = resolveLocalDateTime("2026-01-15", "09:00", "Asia/Kathmandu");

  assert.equal(result.reason, null);
  assert.equal(result.instant?.toISOString(), "2026-01-15T03:15:00.000Z");
});

test("rejects malformed dates and unknown timezones", () => {
  assert.equal(
    resolveLocalDateTime("2026-02-30", "09:00", "America/Los_Angeles").reason,
    "invalid_format",
  );
  assert.equal(
    resolveLocalDateTime("2026-02-28", "09:00", "Mars/Olympus_Mons").reason,
    "invalid_timezone",
  );
});

test("business-local date follows the configured timezone, including UTC date boundaries", () => {
  const instant = new Date("2026-12-16T07:30:00.000Z");

  assert.equal(businessLocalDate(instant, "America/Los_Angeles"), "2026-12-15");
  assert.equal(businessLocalDate(instant, "Asia/Kolkata"), "2026-12-16");
  assert.equal(isPastBusinessLocalDate("2026-12-14", "America/Los_Angeles", instant), true);
  assert.equal(isPastBusinessLocalDate("2026-12-15", "America/Los_Angeles", instant), false);
});

test("availability and booking share an inclusive 120-day future appointment horizon", () => {
  const now = new Date("2026-12-16T17:00:00.000Z");
  const horizon = new Date(now.getTime() + MAX_BOOKING_DAYS_AHEAD * 24 * 60 * 60_000);

  assert.equal(MAX_BOOKING_DAYS_AHEAD, 120);
  assert.equal(isWithinBookingHorizon(new Date(now.getTime() - 1), now), false);
  assert.equal(isWithinBookingHorizon(now, now), false);
  assert.equal(isWithinBookingHorizon(new Date(now.getTime() + 119 * 24 * 60 * 60_000), now), true);
  assert.equal(isWithinBookingHorizon(horizon, now), true);
  assert.equal(isWithinBookingHorizon(new Date(horizon.getTime() + 1), now), false);
});

test("business-local day bounds follow 23-hour and 25-hour DST days", () => {
  const spring = dayBounds("2026-03-08", "America/Los_Angeles");
  const autumn = dayBounds("2026-11-01", "America/Los_Angeles");

  assert.equal(spring.end.getTime() - spring.start.getTime(), 23 * 60 * 60 * 1000);
  assert.equal(autumn.end.getTime() - autumn.start.getTime(), 25 * 60 * 60 * 1000);
});

test("service names retain internal hyphens and trailing prices are removed", () => {
  assert.deepEqual(serviceFromText("Wash & Blow-Dry - $25 - 60 minutes"), {
    name: "Wash & Blow-Dry",
    durationMinutes: 60,
  });
  assert.deepEqual(serviceFromText("Men's Cut - Long Hair | ₹250 | 30 mins"), {
    name: "Men's Cut - Long Hair",
    durationMinutes: 30,
  });
  assert.deepEqual(serviceFromText("Haircut - 30 minutes"), {
    name: "Haircut",
    durationMinutes: 30,
  });
});

test("service lookup uses the same complete configured name a caller requests", () => {
  const service = findService(
    ["Wash & Blow-Dry - $25 - 60 minutes", "Beard trim - $15 - 15 minutes"],
    "wash & blow-dry",
  );

  assert.deepEqual(service, { name: "Wash & Blow-Dry", durationMinutes: 60 });
});

test("service lines without a valid explicit duration are not bookable", () => {
  assert.equal(serviceFromText("Haircut - $25"), null);
  assert.equal(serviceFromText("Haircut - 4 minutes"), null);
  assert.equal(serviceFromText("Haircut - 500 minutes"), null);
});

test("availability text and structured slot labels contain the same complete list", () => {
  const labels = Array.from({ length: 32 }, (_, index) => `slot-${index + 1}`);
  const formatted = formatAvailableSlotLabels(labels);

  assert.equal(formatted.slots.length, 32);
  assert.deepEqual(formatted.slots, labels);
  assert.equal(formatted.message, "Available times: " + labels.join(", ") + ".");
  assert.equal(formatted.message.includes("slot-32"), true);
});

test("availability with no matching slots returns an empty list and matching message", () => {
  assert.deepEqual(formatAvailableSlotLabels([]), {
    message: "No available appointment times were found for that date and service.",
    slots: [],
  });
});

test("opening hours are read using the date's weekday and slots must finish before closing", () => {
  const hours = {
    Monday: "9 AM - 5 PM",
    Tuesday: "9 AM - 5 PM",
    Wednesday: "Closed",
  };

  assert.deepEqual(openingHoursForDate(hours, "2026-06-01"), {
    open: 9 * 60,
    close: 17 * 60,
  });
  assert.equal(slotFitsOpeningHours("2026-06-01", "16:30", 30, "America/Los_Angeles", hours), true);
  assert.equal(slotFitsOpeningHours("2026-06-01", "16:45", 30, "America/Los_Angeles", hours), false);
  assert.equal(slotFitsOpeningHours("2026-06-03", "10:00", 30, "America/Los_Angeles", hours), false);
});

test("supports weekday ranges and Unicode dash separators in saved opening hours", () => {
  const hours = { "Monday–Friday": "9 AM–5 PM" };

  assert.deepEqual(openingHoursForDate(hours, "2026-12-28"), {
    open: 9 * 60,
    close: 17 * 60,
  });
  assert.equal(
    slotFitsOpeningHours("2026-12-28", "10:00", 30, "America/Los_Angeles", hours),
    true,
  );
  assert.equal(
    slotFitsOpeningHours("2026-12-28", "16:45", 30, "America/Los_Angeles", hours),
    false,
  );
  assert.equal(openingHoursForDate(hours, "2026-12-26"), null);
});

test("parses the test profile service format with both a price and explicit duration", () => {
  assert.deepEqual(serviceFromText("Test haircut - $1 - 30 minutes"), {
    name: "Test haircut",
    durationMinutes: 30,
  });
});

test("maps a unique spoken service shorthand to the saved service", () => {
  const result = resolveService(
    ["Test haircut - $1 - 30 minutes", "Test consultation - $1 - 15 minutes"],
    "haircut?",
  );

  assert.deepEqual(result, {
    service: { name: "Test haircut", durationMinutes: 30 },
    ambiguous: [],
  });
});

test("matches the full displayed service label returned by the voice tool", () => {
  const result = resolveService(
    ["Test haircut - ₹1 - 30 minutes"],
    "Test haircut - ₹1 - 30 minutes",
  );

  assert.deepEqual(result, {
    service: { name: "Test haircut", durationMinutes: 30 },
    ambiguous: [],
  });
});

test("rejects a duration in the requested service label that differs from the saved duration", () => {
  const result = resolveService(
    ["Test haircut - ₹1 - 30 minutes"],
    "Test haircut - ₹1 - 45 minutes",
  );

  assert.deepEqual(result, {
    service: null,
    ambiguous: [],
  });
});

test("refuses ambiguous service shorthand instead of choosing one", () => {
  const result = resolveService(
    ["Men's haircut - $20 - 30 minutes", "Women's haircut - $30 - 45 minutes"],
    "haircut",
  );

  assert.equal(result.service, null);
  assert.deepEqual(result.ambiguous.map((item) => item.name), [
    "Men's haircut",
    "Women's haircut",
  ]);
  assert.equal(findService(
    ["Men's haircut - $20 - 30 minutes", "Women's haircut - $30 - 45 minutes"],
    "haircut",
  ), null);
});

test("accepts a complete configured service name with trailing speech punctuation", () => {
  assert.deepEqual(findService(
    ["Test haircut - $1 - 30 minutes"],
    "Test haircut?",
  ), { name: "Test haircut", durationMinutes: 30 });
});
