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
 * Refresh an existing phone webhook across branch deployments of this exact
 * Febily Vercel project. Branch aliases intentionally have different origins;
 * hostname equality would prevent an owner from moving the phone from an
 * older feature deployment to the current integrated Preview.
 *
 * Safety constraints:
 * - both URLs must be HTTPS, without userinfo, port, fragment or arbitrary query;
 * - both must be branch aliases for the exact febily-code-uploader Vercel project;
 * - both must use the same Febily usage endpoint path;
 * - the Vapi credential ID must remain identical.
 *
 * The caller writes the current canonical URL only after all other ownership,
 * subscription, assistant and phone-number checks have passed.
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

  const projectHost = /^febily-code-uploader-git-[a-z0-9-]+-febily\\.vercel\\.app$/i;
  const sameFebilyProject =
    projectHost.test(previousUrl.hostname) &&
    projectHost.test(expectedUrl.hostname);
  const sameCredential =
    !previousCredentialId || previousCredentialId === expectedCredentialId;

  return (
    sameFebilyProject &&
    previousUrl.pathname === expectedUrl.pathname &&
    sameCredential
  );
}
