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
