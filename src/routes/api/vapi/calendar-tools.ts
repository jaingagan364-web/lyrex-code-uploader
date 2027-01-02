import { createFileRoute } from "@tanstack/react-router";
import { isNetlifyExternalCallbackAllowed } from "@/lib/deployment-environment";
import { createServerSupabase } from "@/lib/google-calendar-server";
import { userHasCurrentLegalAcceptance } from "@/lib/legal-acceptance-server";
import { readRequestTextLimited, RequestBodyTooLargeError } from "@/lib/request-body";
import { createVapiCalendarToolCallFailure, createVapiToolCallFailure, createVapiToolCallFailures, createVapiToolCallSuccess, getVapiToolCallId, getVapiToolCallName, hasInvalidVapiToolCallBatch, hasUnsafeBookingToolBatch } from "@/lib/vapi-tool-response";
import {
  authorizeCalendarToolRequest,
  dispatchCalendarTool,
  fetchVapiAssistant,
  getCalendarBusiness,
} from "@/lib/vapi-calendar-tools";

type ToolCall = {
  id?: unknown;
  name?: unknown;
  arguments?: unknown;
  function?: {
    name?: unknown;
    arguments?: unknown;
  };
};

type JsonRecord = Record<string, unknown>;

function json(body: JsonRecord, status = 200) {
  return Response.json(body, {
    status,
    headers: { "cache-control": "no-store" },
  });
}

function parseArguments(value: unknown) {
  if (typeof value === "string") {
    try {
      return JSON.parse(value) as unknown;
    } catch {
      return null;
    }
  }
  return value;
}

function isRecord(value: unknown): value is JsonRecord {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function toolErrorResponse(toolCalls: unknown, message: string) {
  // Vapi requires one result for every call, including when the complete batch
  // exceeds our processing limit and is rejected before dispatch.
  return json({ results: createVapiToolCallFailures(toolCalls, message) });
}

export const Route = createFileRoute("/api/vapi/calendar-tools")({
  server: {
    handlers: {
      POST: async ({ request }) => {
        if (!isNetlifyExternalCallbackAllowed(process.env, "VAPI_NETLIFY_CALLBACKS_ENABLED")) {
          return json({ error: "Vapi calendar callbacks are not enabled for this Netlify deployment.", results: [] }, 503);
        }
        let rawBody: string;
        try {
          // The live transcript artifact accompanies booking tool calls; allow
          // room for it but cap the body so an unauthenticated stream cannot
          // consume unbounded memory before request authorization.
          rawBody = await readRequestTextLimited(request, 2 * 1024 * 1024);
        } catch (error) {
          if (error instanceof RequestBodyTooLargeError) {
            return json({ error: "Vapi calendar tool payload is too large." }, 413);
          }
          return json({ error: "Could not read Vapi calendar tool payload." }, 400);
        }

        let payload: unknown;
        try {
          payload = JSON.parse(rawBody) as unknown;
        } catch {
          // Function-tool webhooks must receive HTTP 200 with a matching error
          // result; a non-2xx response is treated as a failed webhook delivery.
          return json({ results: [] });
        }

        if (!isRecord(payload)) return json({ results: [] });

        const root = payload;
        const message = root["message"];
        const messageRecord = isRecord(message) ? message : null;
        const calls = messageRecord?.["toolCallList"];

        if (!authorizeCalendarToolRequest(request)) {
          return toolErrorResponse(calls, "Unauthorized calendar tool request.");
        }

        if (process.env["VAPI_CALENDAR_TOOLS_ENABLED"] !== "true") {
          return toolErrorResponse(calls, "Calendar tools are not enabled for this environment.");
        }

        const orgId = process.env["VAPI_ORG_ID"];
        if (!orgId) {
          return toolErrorResponse(calls, "Calendar tool server configuration is incomplete.");
        }

        if (!messageRecord) {
          return json({ results: [] });
        }

        if (messageRecord["type"] !== "tool-calls" || !Array.isArray(calls)) {
          return toolErrorResponse(calls, "Unsupported Vapi tool message.");
        }

        const call = messageRecord["call"];
        if (!isRecord(call)) {
          return toolErrorResponse(calls, "Missing Vapi call context.");
        }

        const callRecord = call as JsonRecord;
        const assistantId = typeof callRecord["assistantId"] === "string"
          ? callRecord["assistantId"]
          : null;
        const callOrgId = typeof callRecord["orgId"] === "string"
          ? callRecord["orgId"]
          : null;
        const callId = typeof callRecord["id"] === "string"
          ? callRecord["id"]
          : null;

        if (!assistantId || !callId || callOrgId !== orgId) {
          return toolErrorResponse(calls, "Vapi call identity could not be verified.");
        }

        // A route-level failure before dispatch cannot have created a Calendar event.
        // Once booking dispatch starts, any thrown error may follow an external write
        // and must retain the conservative owner-review instruction.
        let bookingDispatchStarted = false;

        try {
          // Verify that this assistant still belongs to the configured Vapi
          // organization and carries a Febily business ownership marker.
          const { businessId } = await fetchVapiAssistant(assistantId);
          const supabase = createServerSupabase();
          const business = await getCalendarBusiness(supabase, businessId, assistantId);
          if (!(await userHasCurrentLegalAcceptance(supabase, business.owner_id))) {
            return toolErrorResponse(calls, "The business owner must review the current Terms of Service and Privacy Policy before using receptionist booking tools.");
          }

          const toolCalls = calls as ToolCall[];
          if (toolCalls.length < 1 || toolCalls.length > 5) {
            return toolErrorResponse(calls, "Invalid number of tool calls.");
          }

          // Validate every entry and ID before dispatching any member of the
          // batch. Never process a partial batch or return ambiguous duplicate
          // tool-call IDs that Vapi cannot map back to a single invocation.
          if (hasInvalidVapiToolCallBatch(toolCalls)) {
            return toolErrorResponse(calls, "The Vapi tool batch contains malformed or duplicate tool calls. No calendar action was processed.");
          }

          // A booking changes external state. Reject the entire Vapi batch
          // before dispatch if a booking is combined with any other tool call;
          // the server must not guess ordering or create conflicting bookings.
          if (hasUnsafeBookingToolBatch(toolCalls)) {
            const terminalMessage =
              "I couldn't safely process those appointment actions together, so no booking has been confirmed. Please contact the business directly. Goodbye.";
            const results = toolCalls.map((toolCall) =>
              createVapiCalendarToolCallFailure(
                getVapiToolCallId(toolCall),
                getVapiToolCallName(toolCall),
                "Febily rejected this mixed or multiple booking tool batch. No appointment was created. Retry only one booking operation at a time.",
                terminalMessage,
              ),
            );
            return json({ results });
          }

          const results = [];
          for (const toolCall of toolCalls) {
            const toolCallId = getVapiToolCallId(toolCall);
            // Current Vapi ServerMessageToolCalls uses function.name and
            // function.arguments. Accept the older flattened variant too so
            // deployments during the schema transition remain compatible.
            const toolFunction = toolCall.function;
            const name = getVapiToolCallName(toolCall);
            const rawArguments = toolFunction?.arguments ?? toolCall.arguments;
            if (!toolCallId || !name) {
              results.push({
                toolCallId: toolCallId || "unknown",
                error: "The tool call identifier or function name was missing.",
              });
              continue;
            }

            if (name === "calendar_set_appointment") {
              bookingDispatchStarted = true;
            }

            const outcome = await dispatchCalendarTool(
              supabase,
              business,
              {
                id: toolCallId,
                name,
                arguments: parseArguments(rawArguments),
              },
              callId,
              messageRecord["artifact"],
            );

            if (!outcome.ok) {
              const retryCallerMessage =
                "retryCallerMessage" in outcome &&
                typeof outcome.retryCallerMessage === "string" &&
                outcome.retryCallerMessage.trim().length > 0
                  ? outcome.retryCallerMessage
                  : null;
              const hasTerminalCallerMessage =
                "callerMessage" in outcome &&
                typeof outcome.callerMessage === "string" &&
                outcome.callerMessage.trim().length > 0;
              const callerMessage =
                "callerMessage" in outcome &&
                typeof outcome.callerMessage === "string" &&
                outcome.callerMessage.trim().length > 0
                  ? outcome.callerMessage
                  : name === "calendar_set_appointment"
                    ? "I couldn't complete that appointment request, so no booking has been confirmed. Would you like me to check a different time?"
                    : undefined;

              if (name === "calendar_set_appointment" && retryCallerMessage) {
                // Invalid caller details are recoverable: speak the precise
                // correction request, keep the call open, and let the caller
                // supply a corrected number. No booking hold or Calendar write
                // has happened at this point.
                results.push(
                  createVapiToolCallFailure(
                    toolCallId,
                    outcome.message,
                    retryCallerMessage,
                    false,
                  ),
                );
              } else {
                results.push(
                  createVapiCalendarToolCallFailure(
                    toolCallId,
                    name,
                    outcome.message,
                    hasTerminalCallerMessage ? callerMessage : undefined,
                  ),
                );
              }
            } else {
              results.push(
                createVapiToolCallSuccess(toolCallId, outcome.message, outcome.data),
              );
            }
          }

          return json({ results });
        } catch (error) {
          console.error(
            "[vapi-calendar-tools] Tool request failed",
            error instanceof Error ? error.message : "Unknown error",
          );
          const failedCalls = Array.isArray(calls) ? calls as ToolCall[] : [];
          return json({
            results: failedCalls.map((toolCall) => {
              const isBooking = getVapiToolCallName(toolCall) === "calendar_set_appointment";
              return createVapiCalendarToolCallFailure(
                getVapiToolCallId(toolCall),
                getVapiToolCallName(toolCall),
                "Febily could not safely complete this calendar request. Do not claim an appointment was booked.",
                isBooking && bookingDispatchStarted
                  ? "I can't verify whether that appointment was created. Please don't submit another booking. The business needs to check its calendar before confirming. Goodbye."
                  : undefined,
              );
            }),
          });
        }
      },
    },
  },
});
