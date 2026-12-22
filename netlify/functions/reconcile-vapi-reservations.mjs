// Netlify Scheduled Functions use this config export and run in UTC.
// Keep the handler inert until the approved hosting cutover is complete.
export const config = {
  schedule: "*/30 * * * *",
};

export default async function handler() {
  // Netlify is also used for the private Preview/Staging trial. Require both
  // an explicit enable switch and the Production application context so an
  // accidental Preview toggle can never settle Staging reservations.
  const deploymentContext = process.env["APP_DEPLOYMENT_ENV"]?.trim().toLowerCase();
  if (deploymentContext !== "production") {
    console.info("[vapi-reservation-reconcile] Netlify schedule skipped outside Production.");
    return new Response(null, { status: 204 });
  }

  // Avoid duplicate reconciliation while the Vercel Production schedule is active.
  if (process.env["APP_NETLIFY_CRON_ENABLED"] !== "true") {
    console.info("[vapi-reservation-reconcile] Netlify schedule is disabled.");
    return new Response(null, { status: 204 });
  }

  const cronSecret = process.env["CRON_SECRET"]?.trim() ?? "";
  const siteUrl = process.env["URL"] ?? "";
  if (!cronSecret || !siteUrl) {
    throw new Error("Netlify reservation reconciliation is missing URL or CRON_SECRET.");
  }

  let siteOrigin;
  try {
    const parsed = new URL(siteUrl);
    if (parsed.protocol !== "https:" || parsed.username || parsed.password || parsed.port) {
      throw new Error("The configured Netlify site URL is not a canonical HTTPS origin.");
    }
    siteOrigin = new URL(parsed.origin);
  } catch {
    throw new Error("The configured Netlify site URL is invalid.");
  }

  const endpoint = new URL("/api/cron/reconcile-vapi-reservations", siteOrigin);
  const response = await fetch(endpoint, {
    method: "GET",
    headers: {
      authorization: "Bearer " + cronSecret,
      accept: "application/json",
    },
    redirect: "manual",
    signal: AbortSignal.timeout(25_000),
  });

  if (!response.ok) {
    throw new Error("Febily reservation reconciliation failed with HTTP " + response.status + ".");
  }

  const payload = await response.json().catch(() => null);
  if (payload && typeof payload === "object" && !Array.isArray(payload)) {
    console.info("[vapi-reservation-reconcile] Completed.", {
      scanned: payload.scanned,
      settled: payload.settled,
      alreadySettled: payload.alreadySettled,
      skipped: payload.skipped,
      failed: payload.failed,
    });
  } else {
    console.info("[vapi-reservation-reconcile] Completed successfully.");
  }

  return new Response(null, { status: 204 });
}
