import { createFileRoute } from "@tanstack/react-router";
import { createServerSupabase } from "@/lib/google-calendar-server";
import { authorizeCalendarToolRequest } from "@/lib/vapi-calendar-tools";

type JsonRecord = Record<string, unknown>;

function isRecord(value: unknown): value is JsonRecord {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function json(body: JsonRecord, status = 200) {
  return Response.json(body, {
    status,
    headers: { "cache-control": "no-store" },
  });
}

function parseDate(value: unknown): string | null {
  if (typeof value !== "string" || !value.trim()) return null;
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? null : date.toISOString();
}

export const Route = createFileRoute("/api/vapi/call-report")({
  server: {
    handlers: {
      POST: async ({ request }) => {
        if (!authorizeCalendarToolRequest(request)) {
          return json({ error: "Unauthorized Vapi call report." }, 401);
        }

        let payload: unknown;
        try {
          payload = await request.json();
        } catch {
          return json({ error: "Invalid Vapi report payload." }, 400);
        }

        if (!isRecord(payload) || !isRecord(payload["message"])) {
          return json({ error: "Invalid Vapi report message." }, 400);
        }

        const message = payload["message"];
        if (message["type"] !== "end-of-call-report") {
          // The assistant server URL may receive other enabled informational
          // messages in future; they do not affect the usage ledger.
          return json({ received: true, ignored: true });
        }

        const call = isRecord(message["call"]) ? message["call"] : null;
        const assistant = isRecord(message["assistant"]) ? message["assistant"] : null;
        const callId = typeof call?.["id"] === "string" ? call["id"] : null;
        const assistantId =
          (typeof call?.["assistantId"] === "string" ? call["assistantId"] : null) ??
          (typeof assistant?.["id"] === "string" ? assistant["id"] : null);
        const startedAt = parseDate(message["startedAt"]);
        const endedAt = parseDate(message["endedAt"]);
        const artifact = isRecord(message["artifact"]) ? message["artifact"] : null;
        const variableValues = isRecord(artifact?.["variableValues"])
          ? artifact["variableValues"]
          : isRecord(message["variableValues"])
            ? message["variableValues"]
            : null;
        const reportedSessionId =
          typeof variableValues?.["febilySessionId"] === "string"
            ? variableValues["febilySessionId"]
            : null;
        const cost = typeof message["cost"] === "number" &&
          Number.isFinite(message["cost"]) &&
          message["cost"] >= 0
          ? message["cost"]
          : null;

        if (!callId || !assistantId || !startedAt || !endedAt) {
          console.error("[vapi-call-report] Required call identity or timestamps are missing", {
            hasCallId: Boolean(callId),
            hasAssistantId: Boolean(assistantId),
            hasStartedAt: Boolean(startedAt),
            hasEndedAt: Boolean(endedAt),
          });
          return json({ error: "Vapi call report is missing its call ID or timestamps." }, 400);
        }

        if (new Date(endedAt).getTime() < new Date(startedAt).getTime()) {
          return json({ error: "Vapi call report timestamps are invalid." }, 400);
        }

        try {
          const supabase = createServerSupabase();
          const { data: businesses, error: businessError } = await supabase
            .from("businesses")
            .select("id,vapi_assistant_id")
            .eq("vapi_assistant_id", assistantId)
            .eq("vapi_provisioning_status", "provisioned")
            .limit(2);

          if (businessError) throw businessError;
          if (!businesses || businesses.length !== 1) {
            console.error("[vapi-call-report] Assistant is not linked to one active Febily business.");
            return json({ received: true, ignored: true });
          }

          const businessId = businesses[0].id;
          let sessionId = reportedSessionId;

          if (!sessionId) {
            // Vapi artifacts can omit variable values for calls that fail before
            // the conversation is initialized. There is only one outstanding
            // browser reservation per subscription, so use it only when the
            // assistant has exactly one active reservation.
            const { data: activeSessions, error: sessionError } = await supabase
              .from("vapi_browser_sessions")
              .select("id")
              .eq("business_id", businessId)
              .eq("status", "reserved")
              .gt("expires_at", new Date().toISOString())
              .limit(2);

            if (sessionError) throw sessionError;
            if (activeSessions?.length === 1) sessionId = activeSessions[0].id;
          }

          if (!sessionId) {
            // This endpoint currently meters the browser voice sessions shown
            // in the Febily dashboard. Phone-call metering and inbound quota
            // enforcement must be enabled before customer phone launch.
            return json({ received: true, ignored: true });
          }

          const { data: outcome, error: usageError } = await supabase.rpc(
            "record_vapi_browser_call_usage",
            {
              p_session_id: sessionId,
              p_call_id: callId,
              p_assistant_id: assistantId,
              p_started_at: startedAt,
              p_ended_at: endedAt,
              p_vapi_cost_usd: cost,
            },
          );

          if (usageError) throw usageError;
          if (!isRecord(outcome) || outcome["accepted"] !== true) {
            console.error("[vapi-call-report] Usage report was rejected", {
              callId,
              reason: isRecord(outcome) ? outcome["reason"] : "invalid_result",
            });
            // The report is authenticated but cannot be associated safely.
            // Acknowledge it to avoid repeated writes; the expired reservation
            // remains visible for operational review.
            return json({ received: true, recorded: false });
          }

          return json({
            received: true,
            recorded: true,
            duplicate: outcome["duplicate"] === true,
            billedMinutes: typeof outcome["billed_minutes"] === "number"
              ? outcome["billed_minutes"]
              : 0,
          });
        } catch (error) {
          console.error(
            "[vapi-call-report] Could not persist call usage",
            error instanceof Error ? error.message : "Unknown error",
          );
          // Vapi retries this endpoint according to the assistant's backoff plan.
          return json({ error: "Could not save Vapi call usage." }, 503);
        }
      },
    },
  },
});
