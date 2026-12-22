const CALLBACK_ONLY_HOST_METHODS: Record<string, string> = {
  "/api/paddle/webhook": "POST",
  "/api/calendar/google/callback": "GET",
  "/api/vapi/usage": "POST",
  "/api/vapi/calendar-tools": "POST",
  "/api/vapi/assistant-request": "POST",
};

export type CallbackOnlyHostAccess =
  | "unrestricted"
  | "allowed"
  | "not_found"
  | "misconfigured";

/**
 * Normalize a configured callback-only hostname. The setting accepts a bare
 * DNS hostname only; schemes, ports, paths, credentials, and malformed labels
 * are rejected so an accidental URL cannot broaden the host boundary.
 */
export function normalizeCallbackOnlyHost(value: string | undefined): string | null {
  const hostname = value?.trim().toLowerCase() ?? "";
  if (!hostname || hostname.length > 253 || hostname.endsWith(".") || !hostname.includes(".")) {
    return null;
  }

  const labels = hostname.split(".");
  if (
    labels.some((label) =>
      label.length > 63 || !/^[a-z0-9](?:[a-z0-9-]*[a-z0-9])?$/.test(label)
    )
  ) {
    return null;
  }

  return hostname;
}

/**
 * Vapi's generated webhook URLs must use the exact hostname protected by the
 * callback-only middleware. This prevents a typo or unrelated public origin
 * from silently becoming the destination for assistant callbacks.
 */
export function isValidCallbackOnlyBaseUrl(
  value: string | undefined,
  configuredHost: string | undefined,
): boolean {
  const expectedHost = normalizeCallbackOnlyHost(configuredHost);
  if (!expectedHost || !value?.trim()) return false;

  try {
    const parsed = new URL(value.trim());
    return (
      parsed.protocol === "https:" &&
      parsed.hostname.toLowerCase() === expectedHost &&
      !parsed.username &&
      !parsed.password &&
      !parsed.port &&
      parsed.pathname === "/" &&
      !parsed.search &&
      !parsed.hash
    );
  } catch {
    return false;
  }
}

/**
 * When CALLBACK_ONLY_HOST is configured, requests addressed to that hostname
 * can reach only the exact provider callback routes and methods below. Other
 * hostnames continue through the normal application unchanged.
 */
export function getCallbackOnlyHostAccess(
  request: Pick<Request, "url" | "method">,
  configuredHost: string | undefined,
): CallbackOnlyHostAccess {
  const rawConfiguredHost = configuredHost?.trim();
  if (!rawConfiguredHost) return "unrestricted";

  const expectedHost = normalizeCallbackOnlyHost(rawConfiguredHost);
  if (!expectedHost) return "misconfigured";

  let requestUrl: URL;
  try {
    requestUrl = new URL(request.url);
  } catch {
    return "not_found";
  }

  if (requestUrl.hostname.toLowerCase() !== expectedHost) return "unrestricted";
  if (requestUrl.port) return "not_found";

  const allowedMethod = CALLBACK_ONLY_HOST_METHODS[requestUrl.pathname];
  return allowedMethod === request.method.toUpperCase() ? "allowed" : "not_found";
}
