import { createFileRoute } from "@tanstack/react-router";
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

/**
 * Fail-closed inbound phone gate.
 *
 * Until inbound calls can reserve the owning customer's included minutes before
 * an assistant starts, every Vapi assistant-request must be rejected. A phone
 * number with a fixed assistantId bypasses this event, so phone numbers must not
 * be assigned directly to a Febily assistant while phone metering is disabled.
 */
export const Route = createFileRoute("/api/vapi/assistant-request")({
  server: {
    handlers: {
      POST: async ({ request }) => {
        if (!authorizeCalendarToolRequest(request)) {
          return json({ error: "Unauthorized Vapi assistant request." }, 401);
        }

        let payload: unknown;
        try {
          payload = await request.json();
        } catch {
          return json({ error: "Invalid Vapi assistant request payload." }, 400);
        }

        if (!isRecord(payload) || !isRecord(payload["message"])) {
          return json({ error: "Missing Vapi assistant request message." }, 400);
        }

        const message = payload["message"];
        if (message["type"] !== "assistant-request") {
          return new Response(null, {
            status: 204,
            headers: { "cache-control": "no-store" },
          });
        }

        // Vapi speaks this error to the caller and ends setup before selecting
        // an assistant. Do not return an assistantId or transient assistant.
        return json({
          error: "This Febily phone receptionist is not active yet. Please contact the business directly.",
        });
      },
    },
  },
});
