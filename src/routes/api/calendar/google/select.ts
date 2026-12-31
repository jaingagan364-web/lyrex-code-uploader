import {
  canUseCalendarForFreeBusy,
  isFebilyAppointmentsCalendar,
  createServerSupabase,
  decryptRefreshToken,
  GOOGLE_CALENDAR_SELECT_FIELDS,
  getBusinessCalendarAccess,
  findOrCreateFebilyAppointmentsCalendar,
  refreshGoogleAccessToken,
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

          const { data: pending, error: pendingError } = await supabase
            .from("business_calendar_pending_connections")
            .select("owner_id,connection_generation,oauth_state_created_at,account_email,refresh_token_encrypted,granted_scopes,expires_at")
            .eq("business_id", business.id)
            .eq("owner_id", user.id)
            .maybeSingle();
          if (pendingError) throw pendingError;

          if (pending) {
            const { data: generation, error: generationError } = await supabase
              .from("business_calendar_connection_generations")
              .select("generation")
              .eq("business_id", business.id)
              .maybeSingle();
            if (generationError) throw generationError;
            if (new Date(pending.expires_at).getTime() <= Date.now()
              || generation?.generation !== pending.connection_generation) {
              const { error: cleanupError } = await supabase
                .from("business_calendar_pending_connections")
                .delete()
                .eq("business_id", business.id)
                .eq("owner_id", user.id);
              if (cleanupError) throw cleanupError;
              return json({ error: "This Google Calendar selection expired. Connect Google Calendar again." }, 409);
            }
            const accessToken = await refreshGoogleAccessToken(decryptRefreshToken(pending.refresh_token_encrypted));
            const calendarItems = await listGoogleCalendarItems<{
              id: string; accessRole?: string; primary?: boolean; description?: string;
            }>(accessToken, GOOGLE_CALENDAR_SELECT_FIELDS);
            const chosen = calendarItems.find((item) =>
              item.id === body.calendarId &&
              (!isFebilyAppointmentsCalendar(item.description) && (canUseCalendarForFreeBusy(item.accessRole) || item.primary === true))
            );
            if (!chosen) return json({ error: "That calendar cannot be used for availability checks by the connected Google account." }, 403);

            const appointmentsCalendarId = await findOrCreateFebilyAppointmentsCalendar(
              accessToken,
              business.id,
              business.business_name,
              business.timezone ?? "UTC",
            );
            const { data: saveResult, error: saveError } = await supabase.rpc(
              "save_business_google_calendar_connection_with_appointments_calendar",
              {
                p_business_id: business.id,
                p_owner_id: user.id,
                p_expected_generation: pending.connection_generation,
                p_oauth_state_created_at: pending.oauth_state_created_at,
                p_calendar_id: chosen.id,
                p_appointments_calendar_id: appointmentsCalendarId,
                p_account_email: pending.account_email,
                p_refresh_token_encrypted: pending.refresh_token_encrypted,
                p_granted_scopes: pending.granted_scopes,
              },
            );
            if (saveError) throw saveError;
            const saveState = saveResult && typeof saveResult === "object" && !Array.isArray(saveResult)
              ? (saveResult as Record<string, unknown>).result
              : null;
            if (saveState === "booking_operation_in_progress") {
              return json({
                error: "A customer appointment is currently being created. Let that booking finish before changing Google Calendar. No connection change was made.",
              }, 409);
            }
            if (saveState === "calendar_already_assigned") {
              return json({ error: "This Google Calendar is already assigned to another Febily business. Choose a different calendar for this business." }, 409);
            }
            if (saveState === "google_account_grant_revocation_pending") {
              return json({ error: "Google access is being disconnected by another business. Retry after that disconnect finishes." }, 409);
            }
            if (saveState === "google_account_grant_attempt_superseded") {
              return json({ error: "This Google connection attempt expired when the account's previous access was revoked. Connect Google Calendar again." }, 409);
            }
            if (saveState === "existing_google_account_must_be_disconnected") {
              return json({ error: "Disconnect the existing Google account from this business before switching accounts." }, 409);
            }
            if (saveState !== "saved") {
              return json({ error: "The selected Google Calendar could not be saved safely. Connect again and retry." }, 409);
            }
            const { error: pendingDeleteError } = await supabase
              .from("business_calendar_pending_connections")
              .delete()
              .eq("business_id", business.id)
              .eq("owner_id", user.id)
              .eq("oauth_state_created_at", pending.oauth_state_created_at);
            if (pendingDeleteError) {
              console.error("[google-calendar-select] Saved connection but pending credential cleanup failed", pendingDeleteError.code ?? "unknown");
            }
            return json({ success: true, calendarId: chosen.id, connected: true });
          }

          const calendarAccess = await getBusinessCalendarAccess(supabase, business.id);
          const { accessToken } = calendarAccess;
          const calendarItems = await listGoogleCalendarItems<{
            id: string;
            accessRole?: string;
            primary?: boolean;
            description?: string;
          }>(accessToken, GOOGLE_CALENDAR_SELECT_FIELDS);
          const chosen = calendarItems.find((item) =>
            item.id === body.calendarId &&
            (!isFebilyAppointmentsCalendar(item.description) && (canUseCalendarForFreeBusy(item.accessRole) || item.primary === true))
          );
          if (!chosen) return json({ error: "That calendar cannot be used for availability checks by the connected Google account." }, 403);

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
          if (selectionState === "booking_operation_in_progress") {
            return json({
              error: "A customer appointment is currently being created. Let that booking finish before changing Google Calendar. No connection change was made.",
            }, 409);
          }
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
