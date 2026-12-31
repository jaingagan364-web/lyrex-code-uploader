import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

const route = readFileSync(
  new URL("../src/routes/api/calendar/google/reconcile-booking.ts", import.meta.url),
  "utf8",
);

function indexOf(marker, label) {
  const index = route.indexOf(marker);
  assert.ok(index >= 0, "missing Calendar reconciliation safeguard: " + label);
  return index;
}

test("first owner review promotes expired creating leases before selecting uncertain holds", () => {
  const authentication = indexOf(
    "const user = await requireUser(supabase, request)",
    "authenticated owner check",
  );
  const businessOwnership = indexOf(
    "const { business } = await getSingleOwnedBusiness(supabase, user.id)",
    "single owned business check",
  );
  const promotion = indexOf(
    '"list_business_uncertain_calendar_bookings"',
    "expired creating-lease promotion",
  );
  const holdLookup = indexOf(
    '.from("business_calendar_booking_holds")',
    "uncertain booking lookup",
  );

  assert.ok(authentication < businessOwnership);
  assert.ok(businessOwnership < promotion);
  assert.ok(
    promotion < holdLookup,
    "the first review request must promote an expired creating lease before querying uncertain holds",
  );

  const promotionCall = route.slice(promotion - 120, holdLookup);
  assert.ok(promotionCall.includes("p_business_id: business.id"));
  assert.ok(promotionCall.includes("p_owner_id: user.id"));
  assert.ok(
    promotionCall.includes("if (promotionError) throw promotionError"),
    "a failed promotion must stop reconciliation rather than continue with a stale hold state",
  );
});

test("only an exact Calendar event 404 can release an uncertain hold after the settling window", () => {
  const eventLookup = indexOf(
    "`/calendars/${encodeURIComponent(calendarAccess.appointmentsCalendarId)}/events/${encodeURIComponent(hold.idempotency_key)}?",
    "exact deterministic Calendar event lookup",
  );
  const nonNotFoundGuard = indexOf(
    "if (googleStatus(error) !== 404)",
    "non-404 provider errors remain protected",
  );
  const uncertainTimestamp = indexOf(
    "const uncertainSince = Date.parse(hold.updated_at)",
    "uncertain transition timestamp",
  );
  const settlingWindow = indexOf(
    "if (Date.now() < uncertainSince + 120_000)",
    "two-minute settling window",
  );
  const release = indexOf(
    '"release_business_calendar_booking_uncertain"',
    "guarded uncertain-hold release",
  );

  assert.ok(eventLookup < nonNotFoundGuard);
  assert.ok(nonNotFoundGuard < uncertainTimestamp);
  assert.ok(uncertainTimestamp < settlingWindow);
  assert.ok(
    settlingWindow < release,
    "an exact event 404 must not release the overlap lock until the settling window has elapsed",
  );

  const nonNotFoundPath = route.slice(nonNotFoundGuard, uncertainTimestamp);
  assert.ok(nonNotFoundPath.includes("}, 503);"));
  const settlingPath = route.slice(settlingWindow, release);
  assert.ok(settlingPath.includes("}, 409);"));
});

test("uncertain-hold release is scoped to the original booking and Calendar connection generation", () => {
  const release = indexOf(
    '"release_business_calendar_booking_uncertain"',
    "uncertain-hold release RPC",
  );
  const completion = indexOf(
    '"complete_business_calendar_booking"',
    "verified booking completion RPC",
  );
  const releaseCall = route.slice(release, completion);

  for (const marker of [
    "p_business_id: business.id",
    "p_owner_id: user.id",
    "p_booking_id: hold.id",
    "p_idempotency_key: hold.idempotency_key",
    "p_expected_connection_generation: calendarAccess.connectionGeneration",
  ]) {
    assert.ok(
      releaseCall.includes(marker),
      "uncertain-hold release must preserve original ownership and generation: " + marker,
    );
  }
});

test("only a fully matching confirmed Calendar event can complete a booking hold", () => {
  const exactMatch = indexOf("const exactMatch =", "exact Calendar event match");
  const mismatchGuard = indexOf("if (!exactMatch)", "event mismatch fail-closed guard");
  const completion = indexOf(
    '"complete_business_calendar_booking"',
    "booking completion RPC",
  );
  const confirmedResponse = indexOf(
    'return json({ state: "confirmed" })',
    "confirmed response",
  );

  assert.ok(exactMatch < mismatchGuard);
  assert.ok(
    mismatchGuard < completion,
    "a mismatched event must be rejected before the booking completion RPC",
  );
  assert.ok(completion < confirmedResponse);

  for (const marker of [
    'event.id === hold.idempotency_key',
    'event.status === "confirmed"',
    'privateProperties?.["febilyBookingKey"] === hold.idempotency_key',
    'privateProperties?.["febilyBusinessId"] === business.id',
    'privateProperties?.["febilyBookingId"] === hold.id',
    'privateProperties?.["customerName"] === hold.customer_name',
    'privateProperties?.["customerPhoneE164"] === hold.customer_phone_e164',
  ]) {
    assert.ok(route.includes(marker), "missing exact event verification: " + marker);
  }
});
