type JsonRecord = Record<string, unknown>;

export type VapiPhoneIdentity =
  | {
      ok: true;
      phoneNumberId: string;
      phoneNumber: string;
    }
  | { ok: false };

function isRecord(value: unknown): value is JsonRecord {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function safeString(value: unknown, maxLength: number): string | null {
  if (typeof value !== "string") return null;
  const trimmed = value.trim();
  return trimmed.length > 0 && trimmed.length <= maxLength ? trimmed : null;
}

/**
 * Resolve the phone identity from every Vapi payload location that may carry it.
 * Conflicting provider IDs or phone numbers fail closed; the database RPC then
 * maps the single verified identity to exactly one active Febily business.
 */
export function resolveVapiPhoneIdentity(
  payload: unknown,
  message: unknown,
  call: unknown,
): VapiPhoneIdentity {
  if (!isRecord(payload) || !isRecord(message) || !isRecord(call)) {
    return { ok: false };
  }

  const topLevelPhone = isRecord(payload["phoneNumber"]) ? payload["phoneNumber"] : null;
  const messagePhone = isRecord(message["phoneNumber"]) ? message["phoneNumber"] : null;
  const callPhone = isRecord(call["phoneNumber"]) ? call["phoneNumber"] : null;

  const ids = [
    safeString(call["phoneNumberId"], 200),
    safeString(callPhone?.["id"], 200),
    safeString(messagePhone?.["id"], 200),
    safeString(topLevelPhone?.["id"], 200),
  ].filter((value): value is string => Boolean(value));

  const uniqueIds = [...new Set(ids)];
  if (uniqueIds.length > 1) return { ok: false };

  const numbers = [
    safeString(callPhone?.["number"], 40),
    safeString(messagePhone?.["number"], 40),
    safeString(topLevelPhone?.["number"], 40),
  ].filter((value): value is string => Boolean(value));

  const uniqueNumbers = [...new Set(numbers)];
  if (uniqueNumbers.length > 1) return { ok: false };

  const phoneNumberId = uniqueIds[0];
  const phoneNumber = uniqueNumbers[0];
  // The inbound reservation RPC must match both the Vapi-owned number ID
  // and its E.164 number to a single active business. A partial identity is
  // insufficient and must fail closed before any billing reservation.
  if (!phoneNumberId || !phoneNumber) return { ok: false };

  return { ok: true, phoneNumberId, phoneNumber };
}
