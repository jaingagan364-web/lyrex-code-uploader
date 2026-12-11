import { createFileRoute } from "@tanstack/react-router";
import { handleVapiAssistantRequest } from "@/lib/vapi-inbound-phone";

export const Route = createFileRoute("/api/vapi/assistant-request")({
  server: {
    handlers: {
      POST: async ({ request }) => {
        const response = await handleVapiAssistantRequest(request);
        return response ?? new Response(null, {
          status: 204,
          headers: { "cache-control": "no-store" },
        });
      },
    },
  },
});
