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
      !segments.includes(callId) ||
      segments.at(-1) !== "control"
    ) {
      return null;
    }

    return url.toString();
  } catch {
    return null;
  }
}

/**
 * Fail closed when Vapi has started an assistant without a valid Febily
 * reservation. The call record supplies the control URL; never build it from
 * a call ID or accept a non-Vapi host from the webhook body.
 */
export async function endUnmeteredVapiCall(
  callId: string,
  assistantId: string,
  eventCall: unknown,
  spokenMessage: string,
): Promise<void> {
  const privateKey = process.env["VAPI_PRIVATE_KEY"];
  const orgId = process.env["VAPI_ORG_ID"];
  if (!privateKey || !orgId) {
    throw new Error("Vapi call-control configuration is incomplete.");
  }

  let call = isRecord(eventCall) ? eventCall : null;
  let controlUrl = getTrustedVapiCallControlUrl(call, callId);

  if (!controlUrl || (typeof call?.["status"] === "string" && call["status"] !== "in-progress")) {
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

    const authoritativeCall = await callResponse.json() as unknown;
    if (
      !isRecord(authoritativeCall) ||
      authoritativeCall["id"] !== callId ||
      authoritativeCall["orgId"] !== orgId ||
      authoritativeCall["assistantId"] !== assistantId
    ) {
      throw new Error("Vapi call ownership could not be verified for call termination.");
    }

    if (authoritativeCall["status"] !== "in-progress") {
      // The call has already ended; there is nothing left to terminate.
      return;
    }

    call = authoritativeCall;
    controlUrl = getTrustedVapiCallControlUrl(call, callId);
  }

  if (!controlUrl) {
    throw new Error("Vapi did not provide a trusted control URL for the active call.");
  }

  const response = await fetch(controlUrl, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({
      type: "say",
      content: spokenMessage,
      endCallAfterSpoken: true,
    }),
    signal: AbortSignal.timeout(3500),
  });

  if (!response.ok) {
    throw new Error("Vapi did not accept the fail-closed call termination command.");
  }
}
