const PRODUCTION_HOSTS = new Set(["febily.com", "www.febily.com"]);

export function isAllowedVapiWebhookBaseUrl(
  value: string,
  vercelEnvironment: string | undefined,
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
    ) {
      return false;
    }

    const hostname = url.hostname.toLowerCase();
    if (vercelEnvironment === "production") {
      return PRODUCTION_HOSTS.has(hostname);
    }

    return (
      hostname.endsWith(".vercel.app") ||
      PRODUCTION_HOSTS.has(hostname)
    );
  } catch {
    return false;
  }
}
