import { createFileRoute } from "@tanstack/react-router";
import { handleVapiAssistantRequest } from "@/lib/vapi-inbound-phone";
import { authorizeCalendarToolRequest } from "@/lib/vapi-calendar-tools";

export const Route = createFileRoute("/api/vapi/assistant-request")({
  server: {
    handlers: {
      POST: async ({ request }) => {
        if (!authorizeCalendarToolRequest(request)) {
          return Response.json(
            { error: "Unauthorized Vapi assistant request." },
            { status: 401, headers: { "cache-control": "no-store" } },
          );
        }

        const response = await handleVapiAssistantRequest(request);
        return response ?? new Response(null, {
          status: 204,
          headers: { "cache-control": "no-store" },
        });
      },
    },
  },
});
