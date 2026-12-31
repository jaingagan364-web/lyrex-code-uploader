import { getDeploymentEnvironment } from "./deployment-environment.ts";

export interface VapiTokenOriginConfig {
  vercelEnvironment: string | undefined;
  appDeploymentEnvironment: string | undefined;
  appBaseUrl: string | undefined;
  vercelBranchUrl: string | undefined;
  vercelUrl: string | undefined;
}

const PRODUCTION_ALLOWED_ORIGINS = [
  "https://www.febily.com",
  "https://febily.com",
];
const STAGING_ALLOWED_ORIGIN = "https://febily-staging-preview.hmmshut.workers.dev";

function trustedHttpsOrigin(value: string | undefined, suffix: string): string | null {
  if (!value) return null;
  try {
    const url = new URL(value.startsWith("https://") ? value : `https://${value}`);
    if (
      url.protocol !== "https:" ||
      !url.hostname.endsWith(suffix) ||
      url.port ||
      url.username ||
      url.password ||
      (url.pathname !== "/" && url.pathname !== "") ||
      url.search ||
      url.hash
    ) {
      return null;
    }
    return url.origin;
  } catch {
    return null;
  }
}

export function getAllowedVapiTokenOrigins(config: VapiTokenOriginConfig): string[] {
  const origins = new Set(PRODUCTION_ALLOWED_ORIGINS);
  const deploymentEnvironment = getDeploymentEnvironment(
    config.vercelEnvironment,
    config.appDeploymentEnvironment,
  );

  if (deploymentEnvironment === "staging") {
    // Cloudflare Staging is a separate, fixed origin. Do not trust an
    // arbitrary workers.dev URL from a runtime variable.
    origins.add(STAGING_ALLOWED_ORIGIN);
    return [...origins];
  }

  if (deploymentEnvironment !== "preview") return [...origins];

  // Preserve the existing, fixed Vercel Preview custom domain.
  origins.add("https://calendar-staging.febily.com");

  // Trust the configured Netlify site origin only when it is a canonical
  // HTTPS Netlify hostname. Never accept an arbitrary request Origin header.
  const netlifyOrigin = trustedHttpsOrigin(config.appBaseUrl, ".netlify.app");
  if (netlifyOrigin) origins.add(netlifyOrigin);

  // Preserve the existing Vercel Preview branch/deployment hosts.
  for (const hostname of [config.vercelBranchUrl, config.vercelUrl]) {
    const vercelOrigin = trustedHttpsOrigin(hostname, ".vercel.app");
    if (vercelOrigin) origins.add(vercelOrigin);
  }

  return [...origins];
}
