const WEBHOOK_PATH = "/api/vapi/usage";
const VERCEL_SUFFIX = ".vercel.app";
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

function parseVercelBranchIdentity(url: URL): {
  projectSlug: string;
  scopeSlug: string;
} | null {
  const hostname = url.hostname.toLowerCase();
  if (!hostname.endsWith(VERCEL_SUFFIX)) return null;

  const hostLabel = hostname.slice(0, -VERCEL_SUFFIX.length);
  const marker = hostLabel.indexOf("-git-");
  if (marker <= 0) return null;

  const projectSlug = hostLabel.slice(0, marker);
  const branchAndScope = hostLabel.slice(marker + "-git-".length);
  const scopeSeparator = branchAndScope.lastIndexOf("-");
  if (scopeSeparator <= 0) return null;

  const branchSlug = branchAndScope.slice(0, scopeSeparator);
  const scopeSlug = branchAndScope.slice(scopeSeparator + 1);
  if (
    !projectSlug ||
    !branchSlug ||
    !scopeSlug ||
    !/^[a-z0-9-]+$/.test(projectSlug) ||
    !/^[a-z0-9-]+$/.test(branchSlug) ||
    !/^[a-z0-9-]+$/.test(scopeSlug) ||
    projectSlug.startsWith("-") ||
    projectSlug.endsWith("-") ||
    branchSlug.startsWith("-") ||
    branchSlug.endsWith("-") ||
    scopeSlug.startsWith("-") ||
    scopeSlug.endsWith("-")
  ) {
    return null;
  }

  return { projectSlug, scopeSlug };
}

/**
 * A business may already have this exact Febily usage webhook on an earlier
 * branch Preview. Permit the app to refresh that URL only when both endpoints
 * are generated branch URLs for the same Vercel project and team, the route is
 * unchanged, and the existing Febily custom credential is retained.
 *
 * This intentionally does not allow cross-domain takeovers, Production/custom
 * domains, a different webhook path, a different credential, or arbitrary
 * query parameters. The caller invokes this only from the Preview-only route.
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
  if (sameAddress) {
    return !previousCredentialId || previousCredentialId === expectedCredentialId;
  }

  if (
    !previousCredentialId ||
    !expectedCredentialId ||
    previousCredentialId !== expectedCredentialId
  ) {
    return false;
  }

  const previousIdentity = parseVercelBranchIdentity(previousUrl);
  const expectedIdentity = parseVercelBranchIdentity(expectedUrl);
  return Boolean(
    previousIdentity &&
    expectedIdentity &&
    previousIdentity.projectSlug === expectedIdentity.projectSlug &&
    previousIdentity.scopeSlug === expectedIdentity.scopeSlug
  );
}
