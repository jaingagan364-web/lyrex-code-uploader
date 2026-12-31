import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

const read = (path) => readFileSync(new URL(path, import.meta.url), "utf8");

const googleCalendarServer = read("../src/lib/google-calendar-server.ts");
const calendarTools = read("../src/lib/vapi-calendar-tools.ts");
const calendarListRoute = read("../src/routes/api/calendar/google/calendars.ts");
const calendarReconciliationRoute = read("../src/routes/api/calendar/google/reconcile-booking.ts");
const calendarSelectRoute = read("../src/routes/api/calendar/google/select.ts");
const setupRoute = read("../src/routes/setup.tsx");
const privacyPolicy = read("../src/routes/privacy.tsx");
const googleCalendarCallback = read("../src/routes/api/calendar/google/callback.ts");
const calendarConnectionMigration = read("../supabase/migrations/20261231170000_google_calendar_app_created_appointments_calendar.sql");

test("Google account switching cannot overwrite an undisconnected stored refresh token", () => {
  const helper = read("../src/lib/google-calendar-disconnect.ts");
  assert.ok(helper.includes("export function requiresGoogleAccountDisconnectBeforeSwitch("));
  assert.ok(googleCalendarCallback.includes("requiresGoogleAccountDisconnectBeforeSwitch("));
  const guardIndex = googleCalendarCallback.indexOf("requiresGoogleAccountDisconnectBeforeSwitch(");
  const saveIndex = googleCalendarCallback.indexOf('rpc(\n            "save_business_google_calendar_connection_with_appointments_cale"', guardIndex);
  assert.ok(guardIndex >= 0 && saveIndex > guardIndex);
  assert.ok(googleCalendarCallback.includes('"existing_google_account_must_be_disconnected"'));
  assert.ok(setupRoute.includes("A different Google account is already connected. Disconnect the existing Google Calendar connection first"));
});

test("Google Calendar availability uses free/busy only and writes exact booking events to Febily's own calendar", () => {
  assert.ok(calendarTools.includes('    "/freeBusy",'));
  assert.ok(calendarTools.includes("items: calendarIds.map((id) => ({ id }))"));
  assert.ok(calendarTools.includes("[calendarAccess.calendarId, calendarAccess.appointmentsCalendarId]"));
  assert.ok(calendarTools.includes('GOOGLE_EVENTS_BASE + encodeURIComponent(calendarAccess.appointmentsCalendarId) + "/events"'));
  assert.ok(calendarTools.includes('encodeURIComponent(calendarAccess.appointmentsCalendarId) + "/events/" + encodeURIComponent(idempotencyKey)'));
  assert.ok(calendarTools.includes('privateProperties?.["febilyBusinessId"] !== business.id'));
  assert.ok(calendarTools.includes('privateProperties?.["customerName"] !== customerName'));
  assert.ok(!calendarTools.includes("listEvents("));
  assert.ok(!calendarTools.includes("GOOGLE_CALENDAR_EVENTS_FIELDS"));
  assert.ok(googleCalendarServer.includes("findOrCreateFebilyAppointmentsCalendar"));
  assert.ok(googleCalendarServer.includes('description: marker'));
  assert.ok(googleCalendarServer.includes("appointments_calendar_id"));
  assert.ok(calendarConnectionMigration.includes("appointments_calendar_id text"));
  assert.ok(calendarConnectionMigration.includes("save_business_google_calendar_connection_with_appointments_calendar"));
  assert.ok(calendarConnectionMigration.includes("to service_role"));
});

test("Google Calendar list requests are limited to metadata used by setup", () => {
  assert.ok(googleCalendarServer.includes(
    '  "items(id,summary,description,primary,timeZone,accessRole),nextPageToken";',
  ));
  assert.ok(googleCalendarServer.includes(
    '  "items(id,description,accessRole,primary),nextPageToken";',
  ));
  assert.ok(googleCalendarServer.includes("export async function listGoogleCalendarItems<T>("));
  assert.ok(googleCalendarServer.includes("fields,"));
  assert.ok(googleCalendarServer.includes('maxResults: "250"'));
  assert.ok(googleCalendarServer.includes("GOOGLE_CALENDAR_LIST_MAX_PAGES = 20"));

  // Both setup routes must use the same bounded paginator and retain their
  // least-data field masks instead of issuing a truncated first-page request.
  assert.ok(calendarListRoute.includes("GOOGLE_CALENDAR_LIST_FIELDS"));
  assert.ok(calendarListRoute.includes("getBusinessCalendarSelectionAccess"));
  assert.ok(googleCalendarServer.includes("getBusinessCalendarSelectionAccess"));
  assert.ok(googleCalendarServer.includes("appointments_calendar_not_ready"));
  assert.ok(calendarListRoute.includes("listGoogleCalendarItems<"));
  assert.ok(calendarListRoute.includes(">(accessToken, GOOGLE_CALENDAR_LIST_FIELDS)"));
  assert.ok(!calendarListRoute.includes("googleCalendarRequest<"));

  assert.ok(calendarSelectRoute.includes("GOOGLE_CALENDAR_SELECT_FIELDS"));
  assert.ok(calendarSelectRoute.includes("listGoogleCalendarItems<"));
  assert.ok(calendarSelectRoute.includes(">(accessToken, GOOGLE_CALENDAR_SELECT_FIELDS)"));
  assert.ok(!calendarSelectRoute.includes("googleCalendarRequest<"));
});

test("Google Calendar OAuth has an in-context disclosure and affirmative consent gate", () => {
  const normalizedSetupRoute = setupRoute.replace(/\s+/g, " ");
  assert.ok(normalizedSetupRoute.includes("calendarConsentAcknowledged, setCalendarConsentAcknowledged"));
  assert.ok(normalizedSetupRoute.includes("Google Calendar access"));
  assert.ok(normalizedSetupRoute.includes("email and calendar-list metadata"));
  assert.ok(normalizedSetupRoute.includes("busy time ranges from the salon calendar you select"));
  assert.ok(normalizedSetupRoute.includes("separate secondary calendar created by Febily"));
  assert.ok(normalizedSetupRoute.includes("<code>calendar.events.freebusy</code>"));
  assert.ok(normalizedSetupRoute.includes("<code>calendar.app.created</code>"));
  assert.ok(normalizedSetupRoute.includes("Febily does not write appointments into your existing salon calendar"));
  assert.ok(!normalizedSetupRoute.includes("<code>calendar.events</code> permission can view and edit events across all"));
  assert.ok(normalizedSetupRoute.includes("requested service/date and availability"));
  assert.ok(normalizedSetupRoute.includes("not Google credentials or your salon-calendar event content"));
  assert.ok(normalizedSetupRoute.includes("encrypted refresh token"));
  assert.ok(normalizedSetupRoute.includes("not used for advertising, sale, credit or lending decisions"));
  assert.ok(normalizedSetupRoute.includes("I authorize Febily to use this Google Calendar data"));
  assert.ok(normalizedSetupRoute.includes("checked={calendarConsentAcknowledged}"));
  assert.ok(normalizedSetupRoute.includes("if (!calendarConsentAcknowledged)"));
  assert.ok(normalizedSetupRoute.includes('disabled={!businessId || legalAcceptanceRequired || calendarBusy || calendarStatus === "loading" || !calendarConsentAcknowledged || profileDirty || calendarDisconnectPending}'));
  assert.ok(normalizedSetupRoute.includes('href="/privacy"'));
});

test("Privacy Policy documents Google data use, sharing, safeguards, deletion and Limited Use", () => {
  assert.ok(privacyPolicy.includes("verified connected Google account email"));
  assert.ok(privacyPolicy.includes("<code>calendar.events.freebusy</code>"));
  assert.ok(privacyPolicy.includes("<code>calendar.app.created</code>"));
  assert.ok(privacyPolicy.includes("the exact Febily-created appointment event identified by its deterministic booking key"));
  assert.ok(privacyPolicy.includes("It does not retrieve event resources, titles, descriptions, attendees, or locations"));
  assert.ok(privacyPolicy.includes("separate secondary calendar created by"));
  assert.ok(privacyPolicy.includes("Febily Appointments"));
  assert.ok(privacyPolicy.includes("free/busy time ranges from the"));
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

test("Calendar reconciliation promotes expired creating holds before looking up uncertain holds", () => {
  const promotionIndex = calendarReconciliationRoute.indexOf(
    '"list_business_uncertain_calendar_bookings"',
  );
  const holdLookupIndex = calendarReconciliationRoute.indexOf(
    '.from("business_calendar_booking_holds")',
  );

  assert.ok(promotionIndex >= 0, "reconciliation must promote expired creating holds");
  assert.ok(holdLookupIndex > promotionIndex,
    "expired creating holds must be promoted before the route filters for uncertain status");
});

test("uncertain Calendar release requires an exact 404, settling window, and current connection generation", () => {
  const eventLookup = calendarReconciliationRoute.indexOf(
    "`/calendars/${encodeURIComponent(calendarAccess.appointmentsCalendarId)}/events/${encodeURIComponent(hold.idempotency_key)}?${eventQuery.toString()}`",
  );
  const notFoundOnly = calendarReconciliationRoute.indexOf(
    "googleStatus(error) !== 404",
    eventLookup,
  );
  const settlingWindow = calendarReconciliationRoute.indexOf(
    "uncertainSince + 120_000",
    notFoundOnly,
  );
  const releaseRpc = calendarReconciliationRoute.indexOf(
    '"release_business_calendar_booking_uncertain"',
    settlingWindow,
  );

  assert.ok(eventLookup >= 0, "reconciliation must fetch the exact deterministic event ID");
  assert.ok(notFoundOnly > eventLookup, "only a provider 404 may enter the absence path");
  assert.ok(settlingWindow > notFoundOnly, "an exact 404 must pass the settling window before release");
  assert.ok(releaseRpc > settlingWindow, "the hold release must happen only after the settling window");
  assert.ok(calendarReconciliationRoute.includes(
    "p_expected_connection_generation: calendarAccess.connectionGeneration",
  ), "release must be fenced by the connection generation captured before the provider lookup");

  for (const marker of [
    'event.id === hold.idempotency_key',
    'event.status === "confirmed"',
    'privateProperties?.["febilyBookingKey"] === hold.idempotency_key',
    'privateProperties?.["febilyBusinessId"] === business.id',
    'privateProperties?.["febilyBookingId"] === hold.id',
    'privateProperties?.["customerName"] === hold.customer_name',
    'privateProperties?.["customerPhoneE164"] === hold.customer_phone_e164',
  ]) {
    assert.ok(calendarReconciliationRoute.includes(marker), `missing exact Calendar event check: ${marker}`);
  }
});

test("uncertain Calendar confirmation is attempted only after exact private booking markers match", () => {
  const exactMatch = calendarReconciliationRoute.indexOf("const exactMatch =");
  const completionRpc = calendarReconciliationRoute.indexOf(
    '"complete_business_calendar_booking"',
  );

  assert.ok(exactMatch >= 0);
  assert.ok(completionRpc > exactMatch);
  assert.ok(calendarReconciliationRoute.includes("if (!exactMatch) {"));
});


 
test("first-time Google OAuth stages an encrypted pending grant instead of assuming the Primary calendar", () => {
  const callback = googleCalendarCallback;
  const pendingBranch = callback.indexOf("if (!existingConnection)");
  const chooseRedirect = callback.indexOf('return appRedirect("choose")', pendingBranch);
  const selectedCalendar = callback.indexOf("const selectedCalendarId", pendingBranch);
  assert.ok(pendingBranch >= 0);
  assert.ok(chooseRedirect > pendingBranch && selectedCalendar > chooseRedirect);
  assert.ok(callback.includes('from("business_calendar_pending_connections")'));
  assert.ok(callback.includes("refresh_token_encrypted: encryptedRefreshToken"));
});

test("pending Calendar selection is owner-scoped and exposes only writable unassigned calendars", () => {
  const migration = read("../supabase/migrations/20261228092816_google_calendar_pending_selection.sql");
  assert.ok(migration.includes("business_calendar_pending_connections"));
  assert.ok(migration.includes("refresh_token_encrypted"));
  assert.ok(migration.includes("expires_at"));
  assert.ok(migration.includes("force row level security"));
  assert.ok(migration.includes("grant select, insert, update, delete"));
  assert.ok(calendarListRoute.includes('from("business_calendar_pending_connections")'));
  assert.ok(calendarListRoute.includes("refreshGoogleAccessToken"));
  assert.ok(calendarListRoute.includes("available: !assigned.has(resourceKey)"));
  assert.ok(calendarSelectRoute.includes('from("business_calendar_pending_connections")'));
  const appointmentsCalendarRpcName = "save_business_google_calendar_connection_with_appointments_cale";
  assert.equal(appointmentsCalendarRpcName.length, 63);
  assert.ok(calendarSelectRoute.includes(`"${appointmentsCalendarRpcName}"`));
  assert.ok(!calendarSelectRoute.includes("save_business_google_calendar_connection_with_appointments_calendar"));
  assert.ok(calendarSelectRoute.includes("pendingDeleteError"));
  assert.ok(setupRoute.includes('status.pendingSelection ? "pending_selection" : "connected"'));
  assert.ok(setupRoute.includes('calendarStatus === "pending_selection"'));
  assert.ok(setupRoute.includes("Already assigned to another Febily business"));
});

test("pending Calendar credentials expire or are invalidated by disconnect-generation changes", () => {
  const statusRoute = read("../src/routes/api/calendar/google/status.ts");
  const calendarList = read("../src/routes/api/calendar/google/calendars.ts");
  const calendarSelect = read("../src/routes/api/calendar/google/select.ts");
  assert.ok(statusRoute.includes("pending.expires_at"));
  assert.ok(statusRoute.includes("pending.connection_generation"));
  assert.ok(statusRoute.includes('from("business_calendar_pending_connections")'));
  assert.ok(calendarList.includes("pending.expires_at"));
  assert.ok(calendarList.includes("pending.connection_generation"));
  assert.ok(calendarSelect.includes("pending.expires_at"));
  assert.ok(calendarSelect.includes("pending.connection_generation"));
});
