/**
 * Bounded read of the authoritative Vapi assistant. Kept dependency-free so
 * webhook handlers and direct Node tests do not load application/Vite aliases.
 */
export async function fetchVapiAssistant(assistantId: string, timeoutMs = 8_000) {
  const privateKey = process.env["VAPI_PRIVATE_KEY"];
  const orgId = process.env["VAPI_ORG_ID"];
  if (!privateKey || !orgId) throw new Error("Vapi server configuration is incomplete.");

  const response = await fetch(
    "https://api.vapi.ai/assistant/" + encodeURIComponent(assistantId),
    {
      headers: { authorization: "Bearer " + privateKey },
      signal: AbortSignal.timeout(Math.max(1_000, Math.min(timeoutMs, 8_000))),
    },
  );
  if (!response.ok) throw new Error("Could not verify the Vapi assistant.");
  const assistantValue = await response.json() as unknown;
  if (
    typeof assistantValue !== "object" ||
    assistantValue === null ||
    Array.isArray(assistantValue)
  ) {
    throw new Error("The Vapi assistant organization check failed.");
  }
  const assistantRecord = assistantValue as Record<string, unknown>;
  if (assistantRecord["id"] !== assistantId || assistantRecord["orgId"] !== orgId) {
    throw new Error("The Vapi assistant organization check failed.");
  }
  const metadata = assistantRecord["metadata"];
  const metadataRecord = typeof metadata === "object" &&
    metadata !== null &&
    !Array.isArray(metadata)
    ? metadata as Record<string, unknown>
    : {};
  const rawBusinessId = metadataRecord["febilyBusinessId"];
  const businessId = typeof rawBusinessId === "string" &&
    rawBusinessId.trim().length > 0 &&
    rawBusinessId.length <= 80
    ? rawBusinessId.trim()
    : null;
  if (!businessId) throw new Error("The Vapi assistant is not linked to a Febily business.");
  return { assistant: assistantRecord, businessId };
}
