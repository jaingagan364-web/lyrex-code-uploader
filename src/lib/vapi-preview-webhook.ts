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
 * Reuse an already-configured Febily webhook only when its address and
 * credential are unchanged. Vercel branch URLs contain both a branch slug
 * and a scope slug, which can both contain hyphens; their hostname alone is
 * not sufficient proof that two different URLs belong to the same project
 * and team. A different existing URL must be reviewed explicitly rather than
 * being overwritten automatically. New/unconfigured phone numbers are
 * handled separately by the caller and can still be connected normally.
 */
export function isCompatibleVapiPreviewWebhook(
  previousUrlValue: string,
  expectedUrlValue: string,
  previousCredentialId: string | null,
  expectedCredentialId: string,
): boolean {
  const previousUrl = parseWebhookUrl(previousUrlValue);
  const expectedUrl = parseWebhookUrl(expectedUrlValue);
  if (!previousUrl || !expectedUrl) return false;

  const sameAddress =
    previousUrl.origin === expectedUrl.origin &&
    previousUrl.pathname === expectedUrl.pathname &&
    previousUrl.search === expectedUrl.search;

  return (
    sameAddress &&
    (!previousCredentialId || previousCredentialId === expectedCredentialId)
  );
}
