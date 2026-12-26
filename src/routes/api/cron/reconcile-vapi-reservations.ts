import { createHash, timingSafeEqual } from "node:crypto";
import { createFileRoute } from "@tanstack/react-router";
import { createServerSupabase } from "@/lib/google-calendar-server";
import { isCronReconciliationModeAllowed, isCronRequestAuthorized, isProductionCleanupRuntime, shouldSkipAutomaticVercelSchedule } from "@/lib/cron-auth";
import { getReservationReconciliationResponseStatus } from "@/lib/cron-reconciliation-response";
import { fetchVapiCall } from "@/lib/vapi-calendar-tools";
import { getTrustedVapiCallControlUrl } from "@/lib/vapi-call-control";
import {
  classifyVapiReservationCall,
  type VapiReservationForReconciliation,
} from "@/lib/vapi-reservation-reconciliation";

type JsonRecord = Record<string, unknown>;

type ReservationRow = VapiReservationForReconciliation & {
  expires_at: string;
  updated_at: string;
};

function json(body: JsonRecord, status = 200) {
  return Response.json(body, {
    status,
    headers: { "cache-control": "no-store" },
  });
}

function isRecord(value: unknown): value is JsonRecord {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

async function reconcileReservation(
  supabase: ReturnType<typeof createServerSupabase>,
  reservation: ReservationRow,
  expectedOrgId: string,
  dryRun = false,
) {
  const { data: business, error: businessError } = await supabase
    .from("businesses")
    .select("id,vapi_assistant_id")
    .eq("id", reservation.business_id)
    .maybeSingle();

  if (businessError) throw businessError;
  if (
    !business ||
    typeof business.vapi_assistant_id !== "string" ||
    !business.vapi_assistant_id.trim()
  ) {
    return { outcome: "skipped", reason: "business_assistant_mapping_missing" };
  }

  if (!reservation.vapi_call_id) {
    return { outcome: "skipped", reason: "reservation_call_id_missing" };
  }

  // fetchVapiCall verifies both the provider-issued call ID and Vapi org ID.
  const { call, assistantId } = await fetchVapiCall(reservation.vapi_call_id, 2500);
  if (assistantId !== business.vapi_assistant_id) {
    return { outcome: "skipped", reason: "call_assistant_does_not_match_business" };
  }

  const decision = classifyVapiReservationCall(
    call,
    reservation,
    expectedOrgId,
    business.vapi_assistant_id,
  );

  if (decision.action === "skip") {
    return { outcome: "skipped", reason: decision.reason };
  }

  if (decision.action === "terminate") {
    const controlUrl = getTrustedVapiCallControlUrl(call, reservation.vapi_call_id);
    if (!controlUrl) {
      throw new Error("The overdue Vapi call has no trusted live-call control URL.");
    }
    if (dryRun) {
      return { outcome: "would_terminate", reason: decision.reason };
    }

    const response = await fetch(controlUrl, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        type: "say",
        content: "This receptionist has reached its maximum session length. Please call again if you need more help. Goodbye.",
        endCallAfterSpoken: true,
        interruptAssistantEnabled: true,
        interruptionsEnabled: false,
      }),
      signal: AbortSignal.timeout(2500),
    });

    if (!response.ok) {
      throw new Error("Vapi did not accept the overdue-call termination command.");
    }

    // Keep the reservation active. A later run must observe the authoritative
    // ended call and settle its actual usage before releasing reserved minutes.
    return { outcome: "termination_requested", reason: decision.reason };
  }

  const { data: subscription, error: subscriptionError } = await supabase
    .from("subscriptions")
    .select("id,business_id")
    .eq("id", reservation.subscription_id)
    .eq("business_id", reservation.business_id)
    .maybeSingle();

  if (subscriptionError) throw subscriptionError;
  if (!subscription) {
    throw new Error("The reservation's original subscription/business link could not be verified.");
  }
  if (dryRun) {
    return {
      outcome: "would_settle",
      durationSeconds: decision.durationSeconds,
    };
  }

  const { data: settlement, error: settlementError } = await supabase.rpc(
    "record_vapi_call_usage_and_settle",
    {
      p_reservation_id: reservation.id,
      p_vapi_call_id: reservation.vapi_call_id,
      p_business_id: reservation.business_id,
      p_subscription_id: reservation.subscription_id,
      p_billing_period_start: reservation.billing_period_start,
      p_billing_period_end: reservation.billing_period_end,
      p_started_at: decision.startedAt,
      p_ended_at: decision.endedAt,
      p_duration_seconds: decision.durationSeconds,
      p_provider_cost_usd: decision.providerCostUsd,
      p_call_type: decision.callType,
    },
  );

  if (settlementError) throw settlementError;
  if (
    !isRecord(settlement) ||
    (settlement["state"] !== "recorded" && settlement["state"] !== "duplicate") ||
    settlement["reservation_settled"] !== true
  ) {
    throw new Error("Atomic Vapi usage settlement did not confirm the reservation.");
  }

  return {
    outcome: settlement["state"] === "recorded" ? "settled" : "already_settled",
    durationSeconds: decision.durationSeconds,
  };
}

export const Route = createFileRoute("/api/cron/reconcile-vapi-reservations")({
  server: {
    handlers: {
      GET: async ({ request }) => {
        const rawCronSecret = process.env["CRON_SECRET"] ?? "";
        const cronSecret = rawCronSecret.trim();
        const requestUrl = new URL(request.url);

        // Vercel Schedules are deployed to Preview as well as Production. Do
        // not let automatic Preview schedule deliveries touch staging data or
        // control Vapi calls; manual authenticated Preview dry-runs stay usable.
        if (shouldSkipAutomaticVercelSchedule(request.headers, process.env["VERCEL_ENV"])) {
          return new Response(null, {
            status: 204,
            headers: { "cache-control": "no-store" },
          });
        }

        // Preview-only fingerprint diagnostic. It compares a SHA-256 digest
        // supplied by the tester without ever returning or logging either
        // secret. Vercel Deployment Protection still guards the Preview URL.
        if (
          process.env["VERCEL_ENV"] === "preview" &&
          requestUrl.searchParams.get("diagnoseAuth") === "true"
        ) {
          const suppliedFingerprint = request.headers
            .get("x-febily-cron-secret-sha256")
            ?.trim()
            .toLowerCase() ?? "";
          if (!/^[a-f0-9]{64}$/.test(suppliedFingerprint)) {
            return json({ error: "A SHA-256 fingerprint header is required." }, 400);
          }

          const suppliedBytes = Buffer.from(suppliedFingerprint, "hex");
          const rawFingerprint = createHash("sha256").update(rawCronSecret, "utf8").digest();
          const trimmedFingerprint = createHash("sha256").update(cronSecret, "utf8").digest();
          return json({
            diagnostic: "preview-only",
            cronSecretConfigured: rawCronSecret.length > 0,
            configuredLength: rawCronSecret.length,
            hasOuterWhitespace: rawCronSecret !== cronSecret,
            matchesConfiguredValue: timingSafeEqual(suppliedBytes, rawFingerprint),
            matchesTrimmedValue: timingSafeEqual(suppliedBytes, trimmedFingerprint),
          });
        }

        if (!isCronRequestAuthorized(request.headers, cronSecret)) {
          return json({ error: "Unauthorized." }, 401);
        }

        const dryRun = requestUrl.searchParams.get("dryRun") === "true";
        const isProductionRuntime = isProductionCleanupRuntime(
          process.env["VERCEL_ENV"],
          process.env["APP_DEPLOYMENT_ENV"],
          Boolean(process.env["SITE_ID"]?.trim()),
        );
        if (!isCronReconciliationModeAllowed(isProductionRuntime, dryRun)) {
          return json(
            { error: "Non-production reservation reconciliation requires dryRun=true." },
            403,
          );
        }

        const expectedOrgId = process.env["VAPI_ORG_ID"];
        if (!expectedOrgId || !process.env["VAPI_PRIVATE_KEY"]) {
          console.error("[vapi-reservation-reconcile] Vapi server configuration is missing");
          return json({ error: "Reservation reconciliation is not configured." }, 503);
        }

        try {
          const supabase = createServerSupabase();
          const now = new Date();
          const nowIso = now.toISOString();
          const staleLeaseBefore = new Date(now.getTime() - 5 * 60 * 1000).toISOString();

          const { data: candidates, error: queryError } = await supabase
            .from("vapi_call_reservations")
            .select("id,vapi_call_id,business_id,subscription_id,billing_period_start,billing_period_end,started_at,reserved_seconds,expires_at,updated_at")
            .eq("status", "active")
            .not("vapi_call_id", "is", null)
            .lte("expires_at", nowIso)
            .lte("updated_at", staleLeaseBefore)
            .order("expires_at", { ascending: true })
            .limit(10);

          if (queryError) throw queryError;

          const summary = {
            dryRun,
            scanned: candidates?.length ?? 0,
            settled: 0,
            alreadySettled: 0,
            terminationRequested: 0,
            wouldSettle: 0,
            wouldTerminate: 0,
            skipped: 0,
            failed: 0,
            googleGrantStatesCleaned: 0,
            googleGrantCleanupFailed: false,
          };

          // Remove idle Google grant-coordination records only in the real
          // Production cron. Preview dry-runs never perform this mutation.
          // The database function retains records through OAuth expiry grace
          // and refuses cleanup while any business connection row exists.
          if (!dryRun && isProductionRuntime) {
            try {
              const { data: cleanedCount, error: cleanupError } = await supabase.rpc(
                "cleanup_stale_google_calendar_account_grant_states",
              );
              if (cleanupError) throw cleanupError;
              if (
                typeof cleanedCount !== "number" ||
                !Number.isSafeInteger(cleanedCount) ||
                cleanedCount < 0
              ) {
                throw new Error("Google grant-state cleanup returned an invalid row count.");
              }
              summary.googleGrantStatesCleaned = cleanedCount;
            } catch (error) {
              // Cleanup is best-effort and must not interrupt Vapi reservation
              // settlement or live-call safety controls.
              summary.googleGrantCleanupFailed = true;
              console.error(
                "[google-grant-state-cleanup] Production cleanup failed",
                error instanceof Error ? error.message : "Unknown error",
              );
            }
          }

          // Process a small batch concurrently. Every row is claimed with a
          // compare-and-set lease first, so duplicate cron deliveries cannot
          // send multiple live-call commands for the same reservation.
          const results = await Promise.all(
            ((candidates ?? []) as ReservationRow[]).map(async (candidate) => {
              if (dryRun) {
                // A dry run only reads the reservation/business/subscription
                // and authoritative Vapi call. It does not acquire a lease,
                // settle usage, or send a live-call command.
                try {
                  return await reconcileReservation(
                    supabase,
                    candidate,
                    expectedOrgId,
                    true,
                  );
                } catch (error) {
                  console.error("[vapi-reservation-reconcile] Dry-run inspection failed", {
                    reservationId: candidate.id,
                    error: error instanceof Error ? error.message : "Unknown error",
                  });
                  return { outcome: "failed" as const };
                }
              }

              const claimTimestamp = new Date().toISOString();
              const { data: claimed, error: claimError } = await supabase
                .from("vapi_call_reservations")
                .update({ updated_at: claimTimestamp })
                .eq("id", candidate.id)
                .eq("status", "active")
                .eq("updated_at", candidate.updated_at)
                .lte("expires_at", nowIso)
                .select("id")
                .maybeSingle();

              if (claimError) {
                console.error("[vapi-reservation-reconcile] Could not claim stale reservation", {
                  reservationId: candidate.id,
                  error: claimError.message,
                });
                return { outcome: "failed" as const };
              }
              if (!claimed) return { outcome: "skipped" as const };

              try {
                const result = await reconcileReservation(
                  supabase,
                  candidate,
                  expectedOrgId,
                  false,
                );
                if (result.outcome === "skipped") {
                  console.warn("[vapi-reservation-reconcile] Reservation remains reserved", {
                    reservationId: candidate.id,
                    reason: result.reason,
                  });
                }
                return result;
              } catch (error) {
                console.error("[vapi-reservation-reconcile] Reservation remains reserved after recovery failure", {
                  reservationId: candidate.id,
                  error: error instanceof Error ? error.message : "Unknown error",
                });
                return { outcome: "failed" as const };
              }
            }),
          );

          for (const result of results) {
            if (result.outcome === "settled") summary.settled += 1;
            else if (result.outcome === "already_settled") summary.alreadySettled += 1;
            else if (result.outcome === "termination_requested") summary.terminationRequested += 1;
            else if (result.outcome === "would_settle") summary.wouldSettle += 1;
            else if (result.outcome === "would_terminate") summary.wouldTerminate += 1;
            else if (result.outcome === "failed") summary.failed += 1;
            else summary.skipped += 1;
          }

          console.info("[vapi-reservation-reconcile] Run completed", summary);
          return json(summary, getReservationReconciliationResponseStatus(summary));
        } catch (error) {
          console.error(
            "[vapi-reservation-reconcile] Reconciliation run failed",
            error instanceof Error ? error.message : "Unknown error",
          );
          return json({ error: "Reservation reconciliation failed." }, 503);
        }
      },
    },
  },
});
