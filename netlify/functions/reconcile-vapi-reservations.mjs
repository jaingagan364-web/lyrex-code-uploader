import { schedule } from "@netlify/functions";

const scheduleExpression = "*/30 * * * *";

export const handler = schedule(scheduleExpression, async () => {
  // Keep both the Vercel and Netlify schedules safe during the hosting trial.
  // Enable this only after the Production domain cutover and after the Vercel
  // schedule has been disabled, to avoid duplicate reconciliation runs.
  if (process.env["APP_NETLIFY_CRON_ENABLED"] !== "true") {
    console.info("[vapi-reservation-reconcile] Netlify schedule is disabled.");
    return;
  }

  const cronSecret = process.env["CRON_SECRET"]?.trim() ?? "";
  const siteUrl = process.env["URL"] ?? "";
  if (!cronSecret || !siteUrl) {
    throw new Error("Netlify reservation reconciliation is missing URL or CRON_SECRET.");
  }

  let siteOrigin: URL;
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

  const payload: unknown = await response.json().catch(() => null);
  if (typeof payload === "object" && payload !== null && !Array.isArray(payload)) {
    const summary = payload as Record<string, unknown>;
    console.info("[vapi-reservation-reconcile] Completed.", {
      scanned: summary["scanned"],
      settled: summary["settled"],
      alreadySettled: summary["alreadySettled"],
      skipped: summary["skipped"],
      failed: summary["failed"],
    });
  } else {
    console.info("[vapi-reservation-reconcile] Completed successfully.");
  }
});
