export type VapiToolCallResult = {
  toolCallId: string;
  result?: string;
  error?: string;
  message?: {
    type: "request-failed";
    content: string;
    endCallAfterSpokenEnabled: true;
  };
};

/**
 * Build the documented Vapi function-tool result for a failed operation.
 * A terminal caller message is optional; when present, Vapi speaks it instead
 * of asking the model to interpret the error and ends the call afterwards.
 */
export function createVapiToolCallFailure(
  toolCallId: string,
  error: string,
  callerMessage?: string,
): VapiToolCallResult {
  return {
    toolCallId,
    error,
    ...(typeof callerMessage === "string" && callerMessage.trim()
      ? {
          message: {
            type: "request-failed" as const,
            content: callerMessage,
            endCallAfterSpokenEnabled: true as const,
          },
        }
      : {}),
  };
}

/** Serialize a successful calendar-tool outcome into Vapi's flat result string. */
export function createVapiToolCallSuccess(
  toolCallId: string,
  message: string,
  data?: unknown,
): VapiToolCallResult {
  return {
    toolCallId,
    result: JSON.stringify({
      message,
      ...(data ? { data } : {}),
    }),
  };
}

/**
 * Vapi can batch several function calls in one server-tool webhook. Booking is
 * a side effect, so never execute it alongside another tool call: the batch
 * may contain conflicting booking attempts or read/write operations whose
 * order the caller did not explicitly approve.
 */
export function hasUnsafeBookingToolBatch(toolCalls: unknown[]): boolean {
  const names = toolCalls.map((entry) => {
    if (typeof entry !== "object" || entry === null || Array.isArray(entry)) return "";
    const call = entry as Record<string, unknown>;
    const fn = call["function"];
    if (typeof fn === "object" && fn !== null && !Array.isArray(fn)) {
      const name = (fn as Record<string, unknown>)["name"];
      if (typeof name === "string") return name;
    }
    return typeof call["name"] === "string" ? call["name"] as string : "";
  });

  return toolCalls.length > 1 && names.includes("calendar_set_appointment");
}

/** Return the stable Vapi tool-call ID, or a safe fallback for malformed input. */
export function getVapiToolCallId(value: unknown): string {
  if (typeof value !== "object" || value === null || Array.isArray(value)) return "unknown";
  const id = (value as Record<string, unknown>)["id"];
  return typeof id === "string" && id.trim() ? id : "unknown";
}
