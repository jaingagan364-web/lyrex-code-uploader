export type VapiToolCallResult = {
  toolCallId: string;
  result?: string;
  error?: string;
  message?: {
    type: "request-failed";
    content: string;
    endCallAfterSpokenEnabled: boolean;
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
  endCallAfterSpokenEnabled = true,
): VapiToolCallResult {
  return {
    toolCallId,
    error,
    ...(typeof callerMessage === "string" && callerMessage.trim()
      ? {
          message: {
            type: "request-failed" as const,
            content: callerMessage,
            endCallAfterSpokenEnabled,
          },
        }
      : {}),
  };
}

/**
 * Read the function name from either the current nested Vapi shape or the
 * legacy flattened shape. Normalize it once so failure handling and dispatch
 * apply the same booking-specific caller message.
 */
export function getVapiToolCallName(value: unknown): string {
  if (typeof value !== "object" || value === null || Array.isArray(value)) return "";
  const call = value as Record<string, unknown>;
  const fn = call["function"];
  if (typeof fn === "object" && fn !== null && !Array.isArray(fn)) {
    const name = (fn as Record<string, unknown>)["name"];
    if (typeof name === "string") return name.trim();
  }
  return typeof call["name"] === "string" ? call["name"].trim() : "";
}

/**
 * Vapi expects one result for every toolCallId in a tool-calls response.
 * Preserve the complete batch even when it exceeds our processing limit, so
 * rejected calls receive explicit failures rather than being left unresolved.
 */
export function createVapiToolCallFailures(
  toolCalls: unknown,
  error: string,
): VapiToolCallResult[] {
  const calls = Array.isArray(toolCalls) ? toolCalls : [];
  return calls.map((call) => {
    const toolName = getVapiToolCallName(call);
    return createVapiCalendarToolCallFailure(
      getVapiToolCallId(call),
      toolName,
      error,
      toolName === "calendar_set_appointment"
        ? "I couldn't safely process your appointment request, so I cannot confirm a booking. Please contact the business directly. Goodbye."
        : undefined,
    );
  });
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

/**
 * Validate the complete batch before any tool is dispatched. A malformed
 * sibling must not be able to turn a multi-tool request into a partial write,
 * and duplicate IDs make Vapi's result-to-call matching ambiguous.
 */
export function hasInvalidVapiToolCallBatch(toolCalls: unknown[]): boolean {
  const seenIds = new Set<string>();

  for (const entry of toolCalls) {
    if (typeof entry !== "object" || entry === null || Array.isArray(entry)) return true;
    const call = entry as Record<string, unknown>;
    const id = call["id"];
    if (
      typeof id !== "string" ||
      !id.trim() ||
      id.trim() !== id ||
      id.length > 200 ||
      seenIds.has(id)
    ) {
      return true;
    }
    seenIds.add(id);

    const fn = call["function"];
    const nestedName =
      typeof fn === "object" && fn !== null && !Array.isArray(fn)
        ? (fn as Record<string, unknown>)["name"]
        : undefined;
    const name = typeof nestedName === "string" ? nestedName : call["name"];
    // Dispatch trims function names. Reject padded names here rather than
    // allowing the booking-batch detector to see a different spelling from
    // the dispatcher and accidentally miss a second booking operation.
    if (typeof name !== "string" || !name.trim() || name.trim() !== name) return true;
  }

  return false;
}

/**
 * Booking failures always use a server-authored caller message. Recoverable
 * failures keep the call open; uncertain or unsafe outcomes pass a terminal
 * message so the model cannot reinterpret an error as a confirmed booking.
 */
export function createVapiCalendarToolCallFailure(
  toolCallId: string,
  toolName: string,
  error: string,
  terminalCallerMessage?: string,
): VapiToolCallResult {
  if (typeof terminalCallerMessage === "string" && terminalCallerMessage.trim()) {
    return createVapiToolCallFailure(toolCallId, error, terminalCallerMessage, true);
  }

  if (toolName === "calendar_set_appointment") {
    return createVapiToolCallFailure(
      toolCallId,
      error,
      "I couldn't complete that appointment request, so no booking has been confirmed. Would you like me to check a different time?",
      false,
    );
  }

  return createVapiToolCallFailure(toolCallId, error);
}
