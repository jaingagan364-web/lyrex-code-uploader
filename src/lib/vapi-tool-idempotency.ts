import { createHash } from "node:crypto";

/**
 * Stable identity for one Vapi tool invocation. Replayed delivery of the same
 * call/tool pair maps to the same Google Calendar event; a different tool call
 * within the same conversation gets a different key.
 */
export function vapiToolCallIdempotency(callId: unknown, toolCallId: unknown): string | null {
  if (
    typeof callId !== "string" ||
    typeof toolCallId !== "string"
  ) {
    return null;
  }

  const call = callId.trim();
  const tool = toolCallId.trim();
  if (!call || !tool || call.length > 200 || tool.length > 200) return null;

  return createHash("sha256").update(call + ":" + tool).digest("hex");
}
