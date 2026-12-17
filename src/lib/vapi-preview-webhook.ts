const WEBHOOK_PATH = "/api/vapi/usage";
const BYPASS_QUERY_KEY = "x-vercel-protection-bypass";

function parseWebhookUrl(value: string): URL | null {
  try {
    const url = new URL(value);
    if (
      url.protocol !== "https:" ||
      url.username ||
      url.password ||
      url.port ||
      url.hash ||
      url.pathname !== WEBHOOK_PATH
    ) {
      return null;
    }
    const queryKeys = [...url.searchParams.keys()];
    if (
      queryKeys.length > 1 ||
      queryKeys.some((key) => key !== BYPASS_QUERY_KEY)
    ) {
      return null;
    }
    return url;
  } catch {
    return null;
  }
}

/**
 * An already-configured phone webhook may be refreshed when it targets the
 * exact same HTTPS origin and Febily usage path. The only accepted query key
 * is Vercel's deployment protection bypass; its token can rotate between
 * Preview deployments, so compare the endpoint rather than the token value.
 * The caller independently verifies the Vapi credential ID before updating
 * the phone number, and the PATCH writes the current canonical URL.
 *
 * Do not accept another host, path, protocol, or arbitrary query parameter.
 */
export function isCompatibleVapiPreviewWebhook(
  previousUrlValue: string,
  expectedUrlValue: string,
): boolean {
  const previousUrl = parseWebhookUrl(previousUrlValue);
  const expectedUrl = parseWebhookUrl(expectedUrlValue);
  if (!previousUrl || !expectedUrl) return false;

  return (
    previousUrl.origin === expectedUrl.origin &&
    previousUrl.pathname === expectedUrl.pathname
  );
}
