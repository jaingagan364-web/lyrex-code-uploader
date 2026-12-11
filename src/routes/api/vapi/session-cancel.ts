import { createFileRoute } from "@tanstack/react-router";
import { createServerSupabase, requireUser } from "@/lib/google-calendar-server";

const json = (body: Record<string, unknown>, status = 200) =>
  Response.json(body, { status, headers: { "cache-control": "no-store" } });

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export const Route = createFileRoute("/api/vapi/session-cancel")({
  server: {
    handlers: {
      POST: async ({ request }) => {
        const supabase = createServerSupabase();
        const user = await requireUser(supabase, request);
        if (!user) return json({ error: "A signed-in session is required." }, 401);

        let payload: unknown;
        try {
          payload = await request.json();
        } catch {
          return json({ error: "Invalid session cancellation request." }, 400);
        }

        if (
          typeof payload !== "object" ||
          payload === null ||
          Array.isArray(payload) ||
          typeof (payload as Record<string, unknown>)["sessionId"] !== "string"
        ) {
          return json({ error: "A valid session ID is required." }, 400);
        }

        const sessionId = (payload as Record<string, string>)["sessionId"];
        if (!UUID_RE.test(sessionId)) {
          return json({ error: "A valid session ID is required." }, 400);
        }

        const { data, error } = await supabase.rpc("cancel_vapi_browser_session", {
          p_session_id: sessionId,
          p_user_id: user.id,
        });
        if (error) {
          console.error("[vapi-session-cancel] Could not release browser reservation", error.message);
          return json({ error: "Could not release the unused voice session." }, 503);
        }

        return json({ success: true, released: data === true });
      },
    },
  },
});
