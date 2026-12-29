export const CLOUDFLARE_RESERVATION_RECONCILIATION_CRON = "*/30 * * * *";
export const CLOUDFLARE_RESERVATION_RECONCILIATION_PATH =
  "/api/cron/reconcile-vapi-reservations";

export type CloudflareCronController = {
  cron: string;
  scheduledTime: number;
};

export type CloudflareCronEnvironment = {
  APP_DEPLOYMENT_ENV?: string;
  CRON_SECRET?: string;
};

export type ReservationReconciliationSummary = {
  dryRun: boolean;
  scanned: number;
  settled: number;
  alreadySettled: number;
  terminationRequested: number;
  wouldSettle: number;
  wouldTerminate: number;
  skipped: number;
  failed: number;
  googleGrantStatesCleaned: number;
  googleGrantCleanupFailed: boolean;
};

export type CloudflareCronResult =
  | { status: "ignored"; reason: "different_schedule" | "non_production" }
  | { status: "completed"; summary: ReservationReconciliationSummary };

/**
 * Run the existing authenticated reservation-reconciliation route from a
 * Cloudflare Cron Trigger. The route remains the single implementation of
 * reservation claiming, Vapi inspection, settlement, and grant cleanup.
 *
 * Staging/Preview Workers deliberately do nothing, even when the trigger is
 * present in their generated Wrangler configuration. Production requires an
 * explicit deployment marker and CRON_SECRET.
 */
export async function runCloudflareReservationReconciliation(
  controller: CloudflareCronController,
  env: CloudflareCronEnvironment,
  internalFetch: (request: Request) => Response | Promise<Response>,
): Promise<CloudflareCronResult> {
  if (controller.cron !== CLOUDFLARE_RESERVATION_RECONCILIATION_CRON) {
    return { status: "ignored", reason: "different_schedule" };
  }

  if (env.APP_DEPLOYMENT_ENV?.trim().toLowerCase() !== "production") {
    return { status: "ignored", reason: "non_production" };
  }

  const cronSecret = env.CRON_SECRET?.trim();
  if (!cronSecret) {
    throw new Error(
      "Cloudflare reservation reconciliation is marked production but CRON_SECRET is missing.",
    );
  }

  const request = new Request(
    `https://febily.internal${CLOUDFLARE_RESERVATION_RECONCILIATION_PATH}`,
    {
      method: "GET",
      headers: {
        authorization: `Bearer ${cronSecret}`,
        "cache-control": "no-store",
      },
    },
  );

  const response = await internalFetch(request);
  if (!response.ok) {
    throw new Error(
      `Cloudflare reservation reconciliation endpoint returned HTTP ${response.status}.`,
    );
  }

  const summary = await response.json().catch(() => null) as
    | ReservationReconciliationSummary
    | null;

  if (
    !summary ||
    typeof summary !== "object" ||
    !Number.isSafeInteger(summary.failed) ||
    typeof summary.googleGrantCleanupFailed !== "boolean"
  ) {
    throw new Error("Cloudflare reservation reconciliation returned an invalid summary.");
  }

  if (summary.failed !== 0 || summary.googleGrantCleanupFailed) {
    throw new Error(
      "Cloudflare reservation reconciliation completed with one or more failures.",
    );
  }

  return { status: "completed", summary };
}
