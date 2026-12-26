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
