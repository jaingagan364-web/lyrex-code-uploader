import { createFileRoute } from "@tanstack/react-router";
import { readRequestTextLimited, RequestBodyTooLargeError } from "@/lib/request-body";
import {
  createServerSupabase,
  getBusinessCalendarAccess,
  getSingleOwnedBusiness,
  googleCalendarRequest,
  requireUser,
} from "@/lib/google-calendar-server";

type JsonRecord = Record<string, unknown>;
type CalendarEvent = {
  id?: string;
  status?: string;
  start?: { dateTime?: string };
  end?: { dateTime?: string };
  extendedProperties?: { private?: Record<string, string> };
};

function json(body: JsonRecord, status = 200) {
  return Response.json(body, {
    status,
    headers: { "cache-control": "no-store" },
  });
}

function googleStatus(error: unknown) {
  if (typeof error !== "object" || error === null || !("status" in error)) return null;
  const status = (error as { status?: unknown }).status;
  return Number.isInteger(status) ? Number(status) : null;
}

export const Route = createFileRoute("/api/calendar/google/reconcile-booking")({
  server: {
    handlers: {
      POST: async ({ request }) => {
        try {
          const supabase = createServerSupabase();
          const user = await requireUser(supabase, request);
          if (!user) return json({ error: "Sign in to review this booking." }, 401);

          const { business } = await getSingleOwnedBusiness(supabase, user.id);
          if (!business) return json({ error: "A single owned business profile is required." }, 409);

          let rawBody: string;
          try {
            rawBody = await readRequestTextLimited(request, 8 * 1024);
          } catch (error) {
            if (error instanceof RequestBodyTooLargeError) {
              return json({ error: "Booking review request is too large." }, 413);
            }
            return json({ error: "Could not read the booking review request." }, 400);
          }

          let payload: unknown;
          try {
            payload = JSON.parse(rawBody);
          } catch {
            return json({ error: "The booking review request is invalid." }, 400);
          }
          if (typeof payload !== "object" || payload === null || Array.isArray(payload)) {
            return json({ error: "The booking review request is invalid." }, 400);
          }
          const bookingId = (payload as Record<string, unknown>).bookingId;
          if (
            typeof bookingId !== "string" ||
            !/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(bookingId)
          ) {
            return json({ error: "A valid booking identifier is required." }, 400);
          }

          // This also promotes expired creating leases to uncertain, covering
          // requests whose process stopped before it could mark the hold itself.
          const { error: promotionError } = await supabase.rpc(
            "list_business_uncertain_calendar_bookings",
            { p_business_id: business.id, p_owner_id: user.id },
          );
          if (promotionError) throw promotionError;

          const { data: hold, error: holdError } = await supabase
            .from("business_calendar_booking_holds")
            .select("id,idempotency_key,starts_at,ends_at,status,updated_at,customer_name,customer_phone_e164,google_calendar_id,google_calendar_account_email")
            .eq("id", bookingId)
            .eq("business_id", business.id)
            .eq("status", "uncertain")
            .maybeSingle();

          if (holdError) throw holdError;
          if (!hold) {
            return json({ error: "This booking is no longer awaiting reconciliation. Refresh the dashboard." }, 409);
          }
          if (!/^[0-9a-f]{64}$/.test(hold.idempotency_key)) {
            return json({ error: "The booking key is invalid. Its time remains protected; contact support." }, 409);
          }

          let calendarAccess: Awaited<ReturnType<typeof getBusinessCalendarAccess>>;
          try {
            calendarAccess = await getBusinessCalendarAccess(supabase, business.id);
          } catch {
            return json({
              error: "Reconnect the selected Google Calendar before reviewing this booking. Its time remains protected.",
            }, 409);
          }

          const activeCalendarEmail = typeof calendarAccess.accountEmail === "string"
            ? calendarAccess.accountEmail.trim().toLowerCase()
            : "";
          if (
            typeof hold.google_calendar_id !== "string" ||
            typeof hold.google_calendar_account_email !== "string" ||
            !activeCalendarEmail ||
            hold.google_calendar_id !== calendarAccess.calendarId ||
            hold.google_calendar_account_email !== activeCalendarEmail
          ) {
            return json({
              error: "This booking belongs to a different or older Google Calendar connection. Its time remains protected; reconnect the original account/calendar or contact support.",
            }, 409);
          }

          // A 404 is meaningful only for the same account/calendar identity
          // captured atomically when this booking hold was created.
          let selectedCalendar: { id?: string; accessRole?: string };
          try {
            selectedCalendar = await googleCalendarRequest(
              `/users/me/calendarList/${encodeURIComponent(hold.google_calendar_id)}?fields=id,accessRole`,
              calendarAccess.accessToken,
            );
          } catch {
            return json({
              error: "Google Calendar access could not be verified. No booking hold was changed.",
            }, 503);
          }
          if (
            selectedCalendar.id !== calendarAccess.calendarId ||
            !["owner", "writer"].includes(selectedCalendar.accessRole ?? "")
          ) {
            return json({
              error: "The selected Google Calendar is no longer writable. No booking hold was changed.",
            }, 409);
          }

          const eventQuery = new URLSearchParams({
            fields: "id,status,start,end,extendedProperties(private)",
          });
          let event: CalendarEvent;
          try {
            event = await googleCalendarRequest<CalendarEvent>(
              `/calendars/${encodeURIComponent(hold.google_calendar_id)}/events/${encodeURIComponent(hold.idempotency_key)}?${eventQuery.toString()}`,
              calendarAccess.accessToken,
            );
          } catch (error) {
            if (googleStatus(error) !== 404) {
              return json({
                error: "Google Calendar could not verify the exact event. The booking time remains protected; try again later.",
              }, 503);
            }

            // The original Calendar create request has a 15-second client
            // timeout. Keep a further two-minute settling window after an
            // uncertain transition before treating an exact event 404 as safe
            // evidence to release the overlap lock.
            const uncertainSince = Date.parse(hold.updated_at);
            if (!Number.isFinite(uncertainSince)) {
              return json({
                error: "Febily could not verify when this booking became uncertain. Its time remains protected; contact support.",
              }, 503);
            }
            if (Date.now() < uncertainSince + 120_000) {
              return json({
                error: "Google Calendar does not show the event yet. For safety, wait two minutes after the booking became uncertain, then check again. Its time remains protected.",
              }, 409);
            }

            const { data: released, error: releaseError } = await supabase.rpc(
              "release_business_calendar_booking_uncertain",
              {
                p_business_id: business.id,
                p_owner_id: user.id,
                p_booking_id: hold.id,
                p_idempotency_key: hold.idempotency_key,
                p_expected_connection_generation: calendarAccess.connectionGeneration,
              },
            );
            if (releaseError) throw releaseError;
            if (released !== true) {
              return json({ error: "The booking changed while it was being reviewed. Refresh the dashboard." }, 409);
            }
            return json({ state: "released" });
          }

          const privateProperties = event.extendedProperties?.private;
          const eventStart = event.start?.dateTime ? Date.parse(event.start.dateTime) : Number.NaN;
          const eventEnd = event.end?.dateTime ? Date.parse(event.end.dateTime) : Number.NaN;
          const holdStart = Date.parse(hold.starts_at);
          const holdEnd = Date.parse(hold.ends_at);
          const exactMatch =
            event.id === hold.idempotency_key &&
            event.status === "confirmed" &&
            eventStart === holdStart &&
            eventEnd === holdEnd &&
            privateProperties?.["febilyBookingKey"] === hold.idempotency_key &&
            privateProperties?.["febilyBusinessId"] === business.id &&
            privateProperties?.["febilyBookingId"] === hold.id &&
            privateProperties?.["customerName"] === hold.customer_name &&
            privateProperties?.["customerPhoneE164"] === hold.customer_phone_e164;

          if (!exactMatch) {
            return json({
              error: "Google Calendar contains an event with this ID, but its booking details do not match Febily's record. The time remains protected; contact support before changing it.",
            }, 409);
          }

          const { data: completed, error: completionError } = await supabase.rpc(
            "complete_business_calendar_booking",
            {
              p_business_id: business.id,
              p_owner_id: user.id,
              p_booking_id: hold.id,
              p_google_event_id: event.id,
              p_expected_connection_generation: calendarAccess.connectionGeneration,
            },
          );
          if (completionError) throw completionError;
          if (completed !== true) {
            return json({
              error: "The Calendar event was verified, but Febily could not update its booking record. Its time remains protected.",
            }, 503);
          }

          return json({ state: "confirmed" });
        } catch (error) {
          console.error(
            "[calendar-booking-reconcile] Owner reconciliation failed",
            error instanceof Error ? error.message : "Unknown error",
          );
          return json({ error: "The booking could not be reconciled safely. Its time remains protected." }, 500);
        }
      },
    },
  },
});
