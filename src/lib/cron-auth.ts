import { timingSafeEqual } from "node:crypto";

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
 * Identify the production host without allowing a stale variable from one
 * hosting provider to override another provider's environment.
 *
 * Vercel always supplies VERCEL_ENV in deployed functions, so it is
 * authoritative there. Netlify Functions use APP_DEPLOYMENT_ENV instead.
 */
export function isProductionCleanupRuntime(
  vercelEnv: string | undefined,
  appDeploymentEnv: string | undefined,
): boolean {
  const vercel = vercelEnv?.trim().toLowerCase();
  if (vercel) return vercel === "production";
  return appDeploymentEnv?.trim().toLowerCase() === "production";
}
