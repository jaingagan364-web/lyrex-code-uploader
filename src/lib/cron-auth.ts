import { timingSafeEqual } from "node:crypto";
import { getDeploymentEnvironment } from "./deployment-environment.ts";

/**
 * Accept the standard Vercel Cron Bearer token and a dedicated header for
 * manually authenticated Preview requests. The dedicated header is useful
 * when an intermediary handles Authorization headers before app routing.
 */
export function isCronRequestAuthorized(
  headers: Headers,
  configuredSecret: string,
): boolean {
  const expected = Buffer.from(configuredSecret.trim(), "utf8");
  if (expected.length === 0) return false;

  const authorization = headers.get("authorization") ?? "";
  const bearerMatch = authorization.match(/^Bearer\s+(.+)$/i);
  const bearerCandidate = bearerMatch?.[1] ?? "";
  const dedicatedCandidate = headers.get("x-febily-cron-secret") ?? "";

  for (const candidate of [bearerCandidate, dedicatedCandidate]) {
    if (!candidate) continue;
    const provided = Buffer.from(candidate.trim(), "utf8");
    if (provided.length === expected.length && timingSafeEqual(provided, expected)) {
      return true;
    }
  }

  return false;
}


/**
 * Static Vercel Schedules are registered for Preview and Production
 * environments. The reservation reconciler may mutate billing records or
 * terminate a live call, so automatic schedule deliveries must run only in
 * Production. Manually authenticated Preview dry-runs have no schedule event
 * header and remain available for staging verification.
 */
export function shouldSkipAutomaticVercelSchedule(
  headers: Headers,
  vercelEnv: string | undefined,
): boolean {
  return (
    headers.get("ce-type") === "com.vercel.schedule.v1beta" &&
    vercelEnv !== "production"
  );
}

/**
 * Only a Production runtime may mutate reservation/usage state or control a
 * live Vapi call. Preview and local requests are read-only unless explicitly
 * marked as dry runs.
 */
export function isCronReconciliationModeAllowed(
  isProductionRuntime: boolean,
  dryRun: boolean,
): boolean {
  return isProductionRuntime || dryRun;
}

/**
 * Identify Production using the actual hosting runtime's environment.
 * Vercel's VERCEL_ENV is authoritative on Vercel; Netlify Functions are
 * identified by SITE_ID and use APP_DEPLOYMENT_ENV, even if a stale Vercel
 * value is present in their environment.
 */
export function isProductionCleanupRuntime(
  vercelEnv: string | undefined,
  appDeploymentEnv: string | undefined,
  isNetlifyRuntime = false,
): boolean {
  return getDeploymentEnvironment(
    vercelEnv,
    appDeploymentEnv,
    isNetlifyRuntime,
  ) === "production";
}
