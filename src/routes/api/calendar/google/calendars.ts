import {
  canUseCalendarForFreeBusy,
  isFebilyAppointmentsCalendar,
  createServerSupabase,
  decryptRefreshToken,
  GOOGLE_CALENDAR_LIST_FIELDS,
  getBusinessCalendarSelectionAccess,
  refreshGoogleAccessToken,
  getSingleOwnedBusiness,
  isGoogleCalendarIntegrationAvailable,
  requireOneActiveSubscription,
  requireUser,
  listGoogleCalendarItems,
} from "@/lib/google-calendar-server";
import { createFileRoute } from "@tanstack/react-router";
import { userHasCurrentLegalAcceptance } from "@/lib/legal-acceptance-server";

function json(body: Record<string, unknown>, status = 200) {
  return Response.json(body, { status, headers: { "cache-control": "no-store" } });
}

export const Route = createFileRoute("/api/calendar/google/calendars")({
  server: {
    handlers: {
      GET: async ({ request }) => {
        try {
          const supabase = createServerSupabase();
          const user = await requireUser(supabase, request);
          if (!user) return json({ error: "Sign in to view calendars." }, 401);
          const { business } = await getSingleOwnedBusiness(supabase, user.id);
          if (!business) return json({ error: "A single business profile is required." }, 409);
          if (!(await userHasCurrentLegalAcceptance(supabase, user.id))) {
            return json({ error: "Review and accept the current Terms of Service and Privacy Policy before viewing calendars." }, 403);
          }
          if (!(await requireOneActiveSubscription(supabase, user.id, business.id))) {
            return json({ error: "An active subscription linked to this business is required." }, 403);
          }

          if (!isGoogleCalendarIntegrationAvailable()) {
            return json({
              error: "Google Calendar is not enabled on this Netlify deployment. Your saved connection has not been changed.",
              integrationUnavailable: true,
            }, 503);
          }

          const { data: connection, error: connectionError } = await supabase
            .from("business_calendar_connections")
            .select("connection_status")
            .eq("business_id", business.id)
            .maybeSingle();
          if (connectionError) throw connectionError;

          if (connection?.connection_status !== "connected") {
            const { data: pending, error: pendingError } = await supabase
              .from("business_calendar_pending_connections")
              .select("owner_id,connection_generation,account_email,refresh_token_encrypted,expires_at")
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
              const pendingItems = await listGoogleCalendarItems<{
                id: string; summary?: string; description?: string; primary?: boolean; timeZone?: string; accessRole?: string;
              }>(accessToken, GOOGLE_CALENDAR_LIST_FIELDS);
              const { data: assignedRows, error: assignedError } = await supabase
                .from("business_calendar_connections")
                .select("calendar_resource_key")
                .eq("connection_status", "connected")
                .neq("business_id", business.id);
              if (assignedError) throw assignedError;
              const assigned = new Set((assignedRows ?? [])
                .map((row) => row.calendar_resource_key)
                .filter((value): value is string => typeof value === "string" && value.length > 0));
              const accountEmail = pending.account_email.trim().toLowerCase();
              const calendars = pendingItems
                .filter((item) => !isFebilyAppointmentsCalendar(item.description) && (canUseCalendarForFreeBusy(item.accessRole) || item.primary === true))
                .map((item) => {
                  const resourceKey = item.primary === true ? accountEmail
                    : item.id.includes("@") ? item.id.trim().toLowerCase() : item.id.trim();
                  return {
                    id: item.id,
                    name: item.summary || item.id,
                    primary: item.primary === true,
                    timeZone: item.timeZone ?? null,
                    selected: false,
                    available: !assigned.has(resourceKey),
                  };
                });
              return json({ pendingSelection: true, calendars });
            }
          }

          const { accessToken, calendarId, appointmentsCalendarId } = await getBusinessCalendarSelectionAccess(supabase, business.id);
          const calendarItems = await listGoogleCalendarItems<{
            id: string;
            summary?: string;
            description?: string;
            primary?: boolean;
            timeZone?: string;
            accessRole?: string;
          }>(accessToken, GOOGLE_CALENDAR_LIST_FIELDS);
          const calendars = calendarItems
            .filter((item) => item.id !== appointmentsCalendarId && !isFebilyAppointmentsCalendar(item.description) && (canUseCalendarForFreeBusy(item.accessRole) || item.primary === true))
            .map((item) => ({
              id: item.id,
              name: item.summary || item.id,
              primary: item.primary === true,
              timeZone: item.timeZone ?? null,
              selected: item.id === calendarId,
              accessRole: item.accessRole ?? "freeBusyReader",
            }));
          return json({ calendars });
        } catch (error) {
          const code = error instanceof Error && "code" in error ? String(error.code) : "calendar_list_failed";
          if (code === "reconnect_required") return json({ error: "Reconnect Google Calendar to continue.", reconnectRequired: true }, 409);
          console.error("[google-calendar-calendars] Failed", error instanceof Error ? error.message : "unknown");
          return json({ error: "Could not load calendars for this business." }, 500);
        }
      },
    },
  },
});
