import {
  createServerSupabase,
  GOOGLE_CALENDAR_SELECT_FIELDS,
  getBusinessCalendarAccess,
  getSingleOwnedBusiness,
  listGoogleCalendarItems,
  requireOneActiveSubscription,
  requireUser,
} from "@/lib/google-calendar-server";
import { createFileRoute } from "@tanstack/react-router";
import { userHasCurrentLegalAcceptance } from "@/lib/legal-acceptance-server";
import { readRequestTextLimited, RequestBodyTooLargeError } from "@/lib/request-body";

function json(body: Record<string, unknown>, status = 200) {
  return Response.json(body, { status, headers: { "cache-control": "no-store" } });
}

export const Route = createFileRoute("/api/calendar/google/select")({
  server: {
    handlers: {
      POST: async ({ request }) => {
        try {
          const supabase = createServerSupabase();
          const user = await requireUser(supabase, request);
          if (!user) return json({ error: "Sign in to select a calendar." }, 401);
          if (!(await userHasCurrentLegalAcceptance(supabase, user.id))) {
            return json({ error: "Review and accept the current Terms of Service and Privacy Policy before selecting a calendar." }, 403);
          }
          let rawBody: string;
          try {
            rawBody = await readRequestTextLimited(request, 2048);
          } catch (error) {
            return json(
              {
                error: error instanceof RequestBodyTooLargeError
                  ? "Calendar selection request is too large."
                  : "Could not read calendar selection request.",
              },
              error instanceof RequestBodyTooLargeError ? 413 : 400,
            );
          }

          let body: { calendarId?: unknown } | null;
          try {
            body = JSON.parse(rawBody) as { calendarId?: unknown };
          } catch {
            body = null;
          }
          if (!body || typeof body.calendarId !== "string" || body.calendarId.length < 1 || body.calendarId.length > 512) {
            return json({ error: "Select a valid Google Calendar." }, 400);
          }

          const { business } = await getSingleOwnedBusiness(supabase, user.id);
          if (!business) return json({ error: "A single business profile is required." }, 409);
          if (!(await requireOneActiveSubscription(supabase, user.id, business.id))) {
            return json({ error: "An active subscription linked to this business is required." }, 403);
          }

          const calendarAccess = await getBusinessCalendarAccess(supabase, business.id);
          const { accessToken } = calendarAccess;
          const calendarItems = await listGoogleCalendarItems<{
            id: string;
            accessRole?: string;
            primary?: boolean;
          }>(accessToken, GOOGLE_CALENDAR_SELECT_FIELDS);
          const chosen = calendarItems.find((item) =>
            item.id === body.calendarId &&
            (item.accessRole === "owner" || item.accessRole === "writer" || item.primary === true)
          );
          if (!chosen) return json({ error: "That calendar is not writable by the connected Google account." }, 403);

          const { data: selectionResult, error: selectionError } = await supabase.rpc(
            "select_business_google_calendar_calendar",
            {
              p_business_id: business.id,
              p_owner_id: user.id,
              p_expected_generation: calendarAccess.connectionGeneration,
              p_calendar_id: chosen.id,
            },
          );
          if (selectionError) throw selectionError;
          const selectionState = selectionResult && typeof selectionResult === "object"
            ? (selectionResult as Record<string, unknown>).result
            : null;
          if (selectionState === "calendar_already_assigned") {
            return json({
              error: "This Google Calendar is already assigned to another Febily business. Choose a different calendar for this business.",
            }, 409);
          }
          if (selectionState === "connection_attempt_superseded") {
            return json({
              error: "The Google Calendar connection changed while you were selecting a calendar. Refresh and try again.",
            }, 409);
          }
          if (selectionState === "not_connected") {
            return json({ error: "Reconnect Google Calendar to continue.", reconnectRequired: true }, 409);
          }
          if (selectionState !== "selected") {
            return json({ error: "The selected Google Calendar could not be saved safely. Refresh and try again." }, 409);
          }
          return json({ success: true, calendarId: chosen.id });
        } catch (error) {
          const code = error instanceof Error && "code" in error ? String(error.code) : "calendar_select_failed";
          if (code === "reconnect_required") return json({ error: "Reconnect Google Calendar to continue.", reconnectRequired: true }, 409);
          if (code === "23505") {
            return json({
              error: "This Google Calendar is already assigned to another Febily business. Choose a different calendar for this business.",
            }, 409);
          }
          console.error("[google-calendar-select] Failed", error instanceof Error ? error.message : "unknown");
          return json({ error: "Could not save the selected calendar." }, 500);
        }
      },
    },
  },
});
