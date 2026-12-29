import { createServerSupabase, getSingleOwnedBusiness, isGoogleCalendarIntegrationAvailable, requireUser } from "@/lib/google-calendar-server";
import { createFileRoute } from "@tanstack/react-router";

function json(body: Record<string, unknown>, status = 200) {
  return Response.json(body, { status, headers: { "cache-control": "no-store" } });
}

export const Route = createFileRoute("/api/calendar/google/status")({
  server: {
    handlers: {
      GET: async ({ request }) => {
        try {
          const supabase = createServerSupabase();
          const user = await requireUser(supabase, request);
          if (!user) return json({ error: "Sign in to view calendar status." }, 401);
          const { business, reason } = await getSingleOwnedBusiness(supabase, user.id);
          if (!business) return json({ error: reason === "multiple" ? "Multiple business profiles need review." : "Business profile not found." }, 409);
          // Owners must be able to inspect and disconnect stored OAuth access even after billing ends.
          const { data, error } = await supabase
            .from("business_calendar_connections")
            .select("account_email,calendar_id,connection_status,connected_at,last_verified_at,last_error_code")
            .eq("business_id", business.id)
            .maybeSingle();
          if (error) throw error;
          const connected = Boolean(data && data.connection_status === "connected");
          let pendingSelection = false;
          let pendingAccountEmail: string | null = null;
          if (!connected && data?.connection_status !== "revoked" && data?.connection_status !== "reconnect_required") {
            const { data: pending, error: pendingError } = await supabase
              .from("business_calendar_pending_connections")
              .select("owner_id,connection_generation,account_email,expires_at")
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
              if (new Date(pending.expires_at).getTime() > Date.now()
                && generation?.generation === pending.connection_generation) {
                pendingSelection = true;
                pendingAccountEmail = pending.account_email;
              } else {
                const { error: cleanupError } = await supabase
                  .from("business_calendar_pending_connections")
                  .delete()
                  .eq("business_id", business.id)
                  .eq("owner_id", user.id);
                if (cleanupError) throw cleanupError;
              }
            }
          }
          return json({
            connected,
            pendingSelection,
            accountEmail: connected ? data?.account_email ?? null : pendingAccountEmail,
            calendarId: data?.calendar_id ?? null,
            connectionStatus: data?.connection_status ?? "not_connected",
            connectedAt: data?.connected_at ?? null,
            lastVerifiedAt: data?.last_verified_at ?? null,
            reconnectRequired: data?.connection_status === "reconnect_required",
            integrationAvailable: isGoogleCalendarIntegrationAvailable(),
          });
        } catch (error) {
          console.error("[google-calendar-status] Failed", error instanceof Error ? error.message : "unknown");
          return json({ error: "Could not load Google Calendar connection status." }, 500);
        }
      },
    },
  },
});
