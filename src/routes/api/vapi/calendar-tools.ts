import { createFileRoute } from "@tanstack/react-router";
import { isNetlifyExternalCallbackAllowed } from "@/lib/deployment-environment";
import { createServerSupabase } from "@/lib/google-calendar-server";
import { userHasCurrentLegalAcceptance } from "@/lib/legal-acceptance-server";
import { readRequestTextLimited, RequestBodyTooLargeError } from "@/lib/request-body";
import { createVapiCalendarToolCallFailure, createVapiToolCallFailure, createVapiToolCallSuccess, getVapiToolCallId, hasInvalidVapiToolCallBatch, hasUnsafeBookingToolBatch } from "@/lib/vapi-tool-response";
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

function getToolCallName(value: unknown): string {
  if (!isRecord(value)) return "";
  const fn = value["function"];
  if (isRecord(fn) && typeof fn["name"] === "string") return fn["name"];
  return typeof value["name"] === "string" ? value["name"] : "";
}

function toolErrorResponse(toolCalls: unknown, message: string) {
  const calls = Array.isArray(toolCalls) ? toolCalls.slice(0, 5) : [];
  return json({
    results: calls.map((call) => {
      const isBooking = getToolCallName(call) === "calendar_set_appointment";
      return createVapiCalendarToolCallFailure(
        getVapiToolCallId(call),
        getToolCallName(call),
        message,
        isBooking
          ? "I couldn't safely process your appointment request, so I cannot confirm a booking. Please contact the business directly. Goodbye."
          : undefined,
      );
    }),
  });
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
            let terminalMessageAssigned = false;
            const results = toolCalls.map((toolCall) => {
              const toolCallId = getVapiToolCallId(toolCall);
              const terminalCallerMessage =
                !terminalMessageAssigned &&
                (() => {
                  if (!isRecord(toolCall)) return false;
                  const fn = toolCall["function"];
                  const name = isRecord(fn) && typeof fn["name"] === "string"
                    ? fn["name"]
                    : toolCall["name"];
                  if (name !== "calendar_set_appointment") return false;
                  terminalMessageAssigned = true;
                  return true;
                })();

              return createVapiCalendarToolCallFailure(
                toolCallId,
                getToolCallName(toolCall),
                "Febily rejected this mixed or multiple booking tool batch. No appointment was created. Retry only one booking operation at a time.",
                terminalCallerMessage
                  ? "I couldn't safely process multiple appointment actions together, so I have not created an appointment. Please try one appointment request at a time. Goodbye."
                  : undefined,
              );
            });
            return json({ results });
          }

          const results = [];
          for (const toolCall of toolCalls) {
            const toolCallId = getVapiToolCallId(toolCall);
            // Current Vapi ServerMessageToolCalls uses function.name and
            // function.arguments. Accept the older flattened variant too so
            // deployments during the schema transition remain compatible.
            const toolFunction = toolCall.function;
            const name = typeof toolFunction?.name === "string"
              ? toolFunction.name
              : typeof toolCall.name === "string"
                ? toolCall.name
                : "";
            const rawArguments = toolFunction?.arguments ?? toolCall.arguments;
            if (!toolCallId || !name) {
              results.push({
                toolCallId: toolCallId || "unknown",
                error: "The tool call identifier or function name was missing.",
              });
              continue;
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

              results.push(
                createVapiCalendarToolCallFailure(
                  toolCallId,
                  name,
                  outcome.message,
                  hasTerminalCallerMessage ? callerMessage : undefined,
                ),
              );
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
              const isBooking = getToolCallName(toolCall) === "calendar_set_appointment";
              return createVapiCalendarToolCallFailure(
                getVapiToolCallId(toolCall),
                getToolCallName(toolCall),
                "Febily could not safely complete this calendar request. Do not claim an appointment was booked.",
                isBooking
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
