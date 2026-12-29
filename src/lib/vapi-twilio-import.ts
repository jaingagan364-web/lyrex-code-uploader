export type TwilioPhoneNumberImportInput = {
  number: string;
  accountSid: string;
  apiKey: string;
  apiSecret: string;
};

export type TwilioPhoneNumberImportPayload = {
  provider: "twilio";
  number: string;
  twilioAccountSid: string;
  twilioApiKey: string;
  twilioApiSecret: string;
  smsEnabled: false;
  name: string;
  server: {
    url: string;
    credentialId: string;
    timeoutSeconds?: number;
    backoffPlan?: Record<string, unknown>;
  };
};

export function normalizeTwilioImportNumber(value: unknown): string | null {
  if (typeof value !== "string") return null;
  const normalized = value.trim().replace(/[\s().-]/g, "");
  return /^\+[1-9]\d{7,14}$/.test(normalized) ? normalized : null;
}

export function isValidTwilioAccountSid(value: unknown): value is string {
  return typeof value === "string" && /^AC[0-9a-fA-F]{32}$/.test(value.trim());
}

export function isValidTwilioApiKeySid(value: unknown): value is string {
  return typeof value === "string" && /^SK[0-9a-fA-F]{32}$/.test(value.trim());
}

export function isValidTwilioApiSecret(value: unknown): value is string {
  return (
    typeof value === "string" &&
    value.length >= 16 &&
    value.length <= 256 &&
    value === value.trim() &&
    !/\s/.test(value)
  );
}

/**
 * Construct the exact Vapi import payload. SMS is deliberately disabled so
 * Vapi leaves the Twilio Messaging webhook alone; the authenticated caller
 * separately confirms that Vapi may configure the number's incoming voice URL.
 *
 * API key material is deliberately not retained in this module or any Febily
 * database record. Vapi stores the provider credential as part of the imported
 * number resource.
 */
export function buildTwilioPhoneNumberImportPayload(
  input: TwilioPhoneNumberImportInput,
  name: string,
  server: TwilioPhoneNumberImportPayload["server"],
): TwilioPhoneNumberImportPayload {
  const number = normalizeTwilioImportNumber(input.number);
  if (
    !number ||
    !isValidTwilioAccountSid(input.accountSid) ||
    !isValidTwilioApiKeySid(input.apiKey) ||
    !isValidTwilioApiSecret(input.apiSecret)
  ) {
    throw new Error("Twilio import details are invalid.");
  }

  const trimmedName = name.trim().slice(0, 40);
  if (!trimmedName || !server.url.trim() || !server.credentialId.trim()) {
    throw new Error("Twilio import routing configuration is incomplete.");
  }

  return {
    provider: "twilio",
    number,
    twilioAccountSid: input.accountSid.trim(),
    twilioApiKey: input.apiKey.trim(),
    twilioApiSecret: input.apiSecret,
    smsEnabled: false,
    name: trimmedName,
    server,
  };
}
