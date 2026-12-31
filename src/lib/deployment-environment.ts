export type DeploymentEnvironment = "production" | "preview" | "development" | "staging";

/**
 * Resolve deployment context without allowing a stale variable from another
 * hosting provider to override the runtime host's environment.
 *
 * Netlify Functions identify themselves with SITE_ID and use
 * APP_DEPLOYMENT_ENV. Vercel supplies VERCEL_ENV, which is authoritative there.
 * Other runtimes use VERCEL_ENV when present and APP_DEPLOYMENT_ENV as fallback.
 */
export function getDeploymentEnvironment(
  vercelEnvironment: string | undefined,
  appDeploymentEnvironment: string | undefined,
  isNetlifyRuntime = false,
): DeploymentEnvironment | undefined {
  const vercel = vercelEnvironment?.trim().toLowerCase();
  const app = appDeploymentEnvironment?.trim().toLowerCase();
  const candidate = isNetlifyRuntime ? app : (vercel || app);

  if (candidate === "production") return "production";
  if (candidate === "staging") return "staging";
  if (candidate === "preview" || candidate === "deploy-preview") return "preview";
  if (candidate === "development" || candidate === "dev") return "development";
  return undefined;
}

export type NetlifyExternalCallbackOptIn =
  | "VAPI_NETLIFY_CALLBACKS_ENABLED"
  | "PADDLE_NETLIFY_CALLBACKS_ENABLED"
  | "GOOGLE_NETLIFY_CALLBACKS_ENABLED";

/**
 * Netlify private-site protection is an access gate, not webhook
 * authentication. Require a second, explicit provider opt-in before a
 * callback handler accepts traffic on a Netlify deployment.
 *
 * NETLIFY is build-only. SITE_ID is a read-only variable available to
 * deployed Netlify Functions, so use it to identify the runtime host.
 * Vercel and local development retain their existing behavior.
 */
export function isNetlifyExternalCallbackAllowed(
  env: Record<string, string | undefined>,
  optIn: NetlifyExternalCallbackOptIn,
): boolean {
  const isNetlifyFunction = Boolean(env["SITE_ID"]?.trim());
  return !isNetlifyFunction || env[optIn] === "true";
}
