import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

const migration = readFileSync(
  new URL("../supabase/migrations/20261229160000_calendar_booking_connection_generation_fencing.sql", import.meta.url),
  "utf8",
);
const vapiBooking = readFileSync(
  new URL("../src/lib/vapi-calendar-tools.ts", import.meta.url),
  "utf8",
);
const ownerReconcile = readFileSync(
  new URL("../src/routes/api/calendar/google/reconcile-booking.ts", import.meta.url),
  "utf8",
);
const bookingSqlTest = readFileSync(
  new URL("../supabase/tests/20261229160000_calendar_booking_connection_generation_fencing_test.sql", import.meta.url),
  "utf8",
);

test("booking reservation and completion RPCs require a persistent Calendar connection generation", () => {
  assert.ok(migration.includes("p_expected_connection_generation bigint"));
  assert.ok(migration.includes("p_expected_connection_generation is null"));
  assert.ok(migration.includes("v_current_generation is distinct from p_expected_connection_generation"));
  assert.ok(migration.includes("drop function public.reserve_business_calendar_booking("));
  assert.ok(migration.includes("drop function public.complete_business_calendar_booking("));
  assert.ok(migration.includes("for share;"));
  assert.ok(migration.includes("business -> connection generation -> connection -> booking hold"));
  assert.ok(migration.toLowerCase().includes("service-role only"));
  assert.ok(bookingSqlTest.includes("Stale connection generation reserved or confirmed a booking"));
  assert.ok(bookingSqlTest.includes("An idempotent response from an older connection generation was accepted"));
  assert.equal(
    bookingSqlTest.split("public.select_business_google_calendar_calendar(").length - 1,
    2,
  );
  assert.equal(
    bookingSqlTest.split("public.save_business_google_calendar_connection(").length - 1,
    3,
  );
  assert.ok(bookingSqlTest.includes("generation-fenced-calendar-temporary"));
  assert.ok(bookingSqlTest.includes("synthetic-encrypted-refresh-token-reauthorized"));
});

test("every Vapi Calendar booking reservation and completion uses the captured generation", () => {
  const generationArgument = "p_expected_connection_generation: calendarAccess.connectionGeneration";
  assert.equal(vapiBooking.split(generationArgument).length - 1, 3);
  assert.ok(vapiBooking.includes('"reserve_business_calendar_booking"'));
  assert.equal(vapiBooking.split('"complete_business_calendar_booking"').length - 1, 2);

  const reserveCall = vapiBooking.indexOf('"reserve_business_calendar_booking"');
  const contactCall = vapiBooking.indexOf('"set_business_calendar_booking_contact"');
  assert.ok(reserveCall >= 0 && contactCall > reserveCall);
  assert.ok(vapiBooking.slice(reserveCall, contactCall).includes(generationArgument));
});

test("owner-side uncertain booking confirmation uses the same captured generation", () => {
  const completion = ownerReconcile.indexOf('"complete_business_calendar_booking"');
  assert.ok(completion >= 0);
  assert.ok(ownerReconcile.slice(completion, completion + 700).includes(
    "p_expected_connection_generation: calendarAccess.connectionGeneration",
  ));
});

test("the rollback-only SQL test checks stale rejection and current-generation success", () => {
  assert.ok(bookingSqlTest.includes("calendar_connection_changed"));
  assert.ok(bookingSqlTest.includes("v_stale_completion is not false"));
  assert.ok(bookingSqlTest.includes("v_fresh_completion is not true"));
  assert.ok(bookingSqlTest.includes("v_after_reconnect_completion is not false"));
  assert.ok(bookingSqlTest.includes("rollback;"));
});
