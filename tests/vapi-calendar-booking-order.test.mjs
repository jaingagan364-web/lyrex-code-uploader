import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

const booking = readFileSync(
  new URL("../src/lib/vapi-calendar-tools.ts", import.meta.url),
  "utf8",
);

const indexOf = (source, marker, label) => {
  const index = source.indexOf(marker);
  assert.ok(index >= 0, "missing booking safeguard: " + label);
  return index;
};

test("caller consent and booking read-back are verified before any booking write", () => {
  const consentGate = indexOf(
    booking,
    "const consentEvidence = verifySpokenCallbackConsent(",
    "spoken transcript verification",
  );
  const reservation = indexOf(
    booking,
    '"reserve_business_calendar_booking"',
    "atomic booking reservation",
  );
  const contact = indexOf(
    booking,
    '"set_business_calendar_booking_contact"',
    "consented customer contact persistence",
  );
  const eventCreate = indexOf(
    booking,
    "createdEvent = await googleCalendarRequest<CalendarEvent>(",
    "Google Calendar event creation",
  );

  assert.ok(consentGate < reservation, "consent must be verified before reserving a slot");
  assert.ok(reservation < contact, "the database hold must exist before customer contact is written");
  assert.ok(contact < eventCreate, "contact consent must be persisted before the external Calendar write");

  const earlyConsentGate = indexOf(
    booking,
    "hasConfirmedCallbackStorageConsent(conversationArtifact, stagingTestPhoneEnabled)",
    "early consent gate",
  );
  const calendarAccess = indexOf(
    booking,
    "calendarAccess = await getBusinessCalendarAccess(",
    "Google Calendar access",
  );
  assert.ok(earlyConsentGate < calendarAccess, "missing consent must stop before Google token refresh or Calendar lookup");
});

test("a created Calendar event is fully verified before Febily marks the booking confirmed", () => {
  const eventCreate = indexOf(
    booking,
    "createdEvent = await googleCalendarRequest<CalendarEvent>(",
    "Google Calendar event creation",
  );
  const eventVerification = indexOf(
    booking,
    "const createdProperties = createdEvent.extendedProperties?.private;",
    "private event marker verification",
  );
  const completion = booking.lastIndexOf('"complete_business_calendar_booking"');
  const confirmation = indexOf(
    booking,
    'message: "The appointment is confirmed in the business\'s Google Calendar',
    "confirmed response",
  );

  assert.ok(eventCreate < eventVerification, "the returned event must be checked after creation");
  assert.ok(eventVerification < completion, "an unverified event must never complete the booking hold");
  assert.ok(completion < confirmation, "Febily must confirm only after the completion RPC succeeds");

  for (const requiredMarker of [
    'createdEvent.id !== idempotencyKey',
    'createdEvent.status !== "confirmed"',
    'createdProperties?.["febilyBookingKey"] !== idempotencyKey',
    'createdProperties?.["febilyBusinessId"] !== business.id',
    'createdProperties?.["febilyBookingId"] !== bookingId',
    'createdProperties?.["customerName"] !== customerName',
    'createdProperties?.["customerPhoneE164"] !== customerPhone',
  ]) {
    assert.ok(booking.includes(requiredMarker), "missing exact event ownership check: " + requiredMarker);
  }
});

test("ambiguous external Calendar writes preserve the hold and end the booking attempt", () => {
  const ambiguous = indexOf(
    booking,
    '"calendar_create_outcome_ambiguous"',
    "ambiguous Calendar-write marker",
  );
  const markUncertain = booking.lastIndexOf("await markBookingUncertain(", ambiguous);
  const review = booking.indexOf(
    "Google Calendar may have accepted this appointment, but its response could not be verified.",
    ambiguous,
  );
  const uncertainPath = booking.slice(markUncertain, review > markUncertain ? review : undefined);
  assert.ok(markUncertain >= 0, "ambiguous write must explicitly retain an uncertain booking hold");
  assert.ok(uncertainPath.includes('"calendar_create_outcome_ambiguous"'));
  assert.ok(!uncertainPath.includes('"release_business_calendar_booking"'));
  assert.ok(review > ambiguous, "ambiguous outcomes must speak the fixed owner-review message");
  assert.ok(booking.includes("Do not create another appointment."));
});
