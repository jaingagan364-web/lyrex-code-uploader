type JsonRecord = Record<string, unknown>;

function isRecord(value: unknown): value is JsonRecord {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function safeString(value: unknown, maxLength = 2000): string | null {
  if (typeof value !== "string") return null;
  const trimmed = value.trim();
  return trimmed.length > 0 && trimmed.length <= maxLength ? trimmed : null;
}

/**
 * Accept only the provider-issued control URL for this exact call. Vapi uses
 * region-specific hosts, so validate the HTTPS scheme, Vapi domain, call-ID
 * path segment, and terminal /control path instead of constructing a URL.
 */
export function getTrustedVapiCallControlUrl(
  call: unknown,
  callId: string,
): string | null {
  if (!isRecord(call) || !isRecord(call["monitor"])) return null;
  const rawUrl = safeString(call["monitor"]["controlUrl"]);
  if (!rawUrl) return null;

  try {
    const url = new URL(rawUrl);
    const hostname = url.hostname.toLowerCase();
    const segments = url.pathname.split("/").filter(Boolean).map((part) => decodeURIComponent(part));

    if (
      url.protocol !== "https:" ||
      (hostname !== "vapi.ai" && !hostname.endsWith(".vapi.ai")) ||
      url.username ||
      url.password ||
      url.port ||
      url.hash ||
      segments.length !== 2 ||
      segments[0] !== callId ||
      segments[1] !== "control"
    ) {
      return null;
    }

    return url.toString();
  } catch {
    return null;
  }
}

/**
 * Replace the assistant's current response with a server-authored message and
 * end this exact active Vapi call. The authoritative call record supplies the
 * control URL; never build it from a call ID or trust a URL from a webhook.
 */
export async function speakAndEndVapiCall(
  callId: string,
  assistantId: string,
  spokenMessage: string,
): Promise<void> {
  const privateKey = process.env["VAPI_PRIVATE_KEY"];
  const orgId = process.env["VAPI_ORG_ID"];
  if (!privateKey || !orgId) {
    throw new Error("Vapi call-control configuration is incomplete.");
  }

  // Always read the authoritative call record first. A valid-looking URL
  // from an event body is not sufficient to prove that the call is still
  // active or belongs to this Vapi organization and assistant.
  const callResponse = await fetch(
    "https://api.vapi.ai/call/" + encodeURIComponent(callId),
    {
      headers: { authorization: "Bearer " + privateKey },
      signal: AbortSignal.timeout(3500),
    },
  );
  if (!callResponse.ok) {
    throw new Error("Could not retrieve the active Vapi call-control URL.");
  }

  const call = await callResponse.json() as unknown;
  if (
    !isRecord(call) ||
    call["id"] !== callId ||
    call["orgId"] !== orgId ||
    call["assistantId"] !== assistantId
  ) {
    throw new Error("Vapi call ownership could not be verified for call termination.");
  }

  if (call["status"] === "ended") {
    // The call has already ended; there is nothing left to terminate.
    return;
  }
  if (call["status"] !== "in-progress") {
    // A transient or unknown provider state is not proof that the call ended.
    // Return a retryable error instead of acknowledging an unmetered session.
    throw new Error("Vapi call is not yet in a controllable active state.");
  }

  const controlUrl = getTrustedVapiCallControlUrl(call, callId);
  if (!controlUrl) {
    throw new Error("Vapi did not provide a trusted control URL for the active call.");
  }

  let spokenRefusalAccepted = false;
  try {
    const response = await fetch(controlUrl, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        type: "say",
        content: spokenMessage,
        endCallAfterSpoken: true,
        interruptAssistantEnabled: true,
        interruptionsEnabled: false,
      }),
      signal: AbortSignal.timeout(3500),
    });
    spokenRefusalAccepted = response.ok;
  } catch {
    // The request may have timed out after Vapi received it. Still attempt the
    // independent end-call command; it is safe if the first command already
    // ended the call.
  }

  if (spokenRefusalAccepted) return;

  // If Vapi cannot accept the server-authored refusal (or the request times
  // out), do not return to the model and let it continue speaking. Attempt
  // the provider's independent end-call command as a fail-closed fallback.
  let fallbackError: unknown = null;
  try {
    const endResponse = await fetch(controlUrl, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ type: "end-call" }),
      signal: AbortSignal.timeout(3500),
    });
    if (endResponse.ok) {
      console.warn(
        "[vapi-call-control] Server-authored refusal was not accepted; the active call was ended without the spoken message.",
        { callId },
      );
      return;
    }
    fallbackError = new Error("Vapi rejected the fallback end-call command.");
  } catch (error) {
    fallbackError = error;
  }

  throw new Error(
    fallbackError instanceof Error
      ? "Vapi rejected both the server-authored refusal and the fallback end-call command."
      : "Vapi could not confirm either call-control command.",
  );
}


// Retain the original name for the assistant.started reservation guard.
export const endUnmeteredVapiCall = speakAndEndVapiCall;
