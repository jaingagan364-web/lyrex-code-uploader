import { createFileRoute } from "@tanstack/react-router";
import { isNetlifyExternalCallbackAllowed } from "@/lib/deployment-environment";
import { handleVapiAssistantRequest } from "@/lib/vapi-inbound-phone";
import { authorizeCalendarToolRequest } from "@/lib/vapi-calendar-tools";
import { readRequestTextLimited, RequestBodyTooLargeError } from "@/lib/request-body";

export const Route = createFileRoute("/api/vapi/assistant-request")({
  server: {
    handlers: {
      POST: async ({ request }) => {
        if (!isNetlifyExternalCallbackAllowed(process.env, "VAPI_NETLIFY_CALLBACKS_ENABLED")) {
          return Response.json(
            { error: "Vapi assistant callbacks are not enabled for this Netlify deployment." },
            { status: 503, headers: { "cache-control": "no-store" } },
          );
        }
        if (!authorizeCalendarToolRequest(request)) {
          return Response.json(
            { error: "Unauthorized Vapi assistant request." },
            { status: 401, headers: { "cache-control": "no-store" } },
          );
        }

        let rawBody: string;
        try {
          rawBody = await readRequestTextLimited(request, 1024 * 1024);
        } catch (error) {
          const status = error instanceof RequestBodyTooLargeError ? 413 : 400;
          return Response.json(
            { error: status === 413 ? "Vapi assistant request payload is too large." : "Could not read Vapi assistant request payload." },
            { status, headers: { "cache-control": "no-store" } },
          );
        }

        const boundedRequest = new Request(request.url, {
          method: "POST",
          headers: request.headers,
          body: rawBody,
        });
        const response = await handleVapiAssistantRequest(boundedRequest);
        return response ?? new Response(null, {
          status: 204,
          headers: { "cache-control": "no-store" },
        });
      },
    },
  },
});
