const PRODUCTION_HOSTS = new Set(["febily.com", "www.febily.com"]);
const STAGING_HOST = "febily-staging-preview.hmmshut.workers.dev";

export function isAllowedVapiWebhookBaseUrl(
  value: string,
  deploymentEnvironment: "production" | "preview" | "development" | "staging" | undefined,
): boolean {
  try {
    const url = new URL(value);
    if (
      url.protocol !== "https:" ||
      url.username ||
      url.password ||
      url.port ||
      url.pathname !== "/" ||
      url.search ||
      url.hash
    ) return false;

    const hostname = url.hostname.toLowerCase();
    if (deploymentEnvironment === "production") return PRODUCTION_HOSTS.has(hostname);
    if (deploymentEnvironment === "staging") return hostname === STAGING_HOST;
    if (deploymentEnvironment === "preview" || deploymentEnvironment === "development") {
      return hostname.endsWith(".vercel.app") ||
        hostname.endsWith(".netlify.app") ||
        PRODUCTION_HOSTS.has(hostname);
    }
    return false;
  } catch {
    return false;
  }
}
