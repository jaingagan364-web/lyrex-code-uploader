import { createClient } from "@supabase/supabase-js";
import { createFileRoute } from "@tanstack/react-router";
import { SignJWT } from "jose";
import { userHasCurrentLegalAcceptance } from "@/lib/legal-acceptance-server";
import { getCurrentSubscriptionUsage } from "@/lib/vapi-usage";
import { getAllowedVapiTokenOrigins } from "@/lib/vapi-token-origins.ts";
import { fetchVapiAssistant } from "@/lib/vapi-assistant-runtime";
import { hasFebilyRuntimeAssistantConfig } from "@/lib/vapi-assistant-prompt";
import { formatBusinessLocalClock } from "@/lib/business-local-clock";

const RESPONSE_HEADERS = { "cache-control": "no-store" };
function json(body: Record<string, unknown>, status: number) {
  return Response.json(body, { status, headers: RESPONSE_HEADERS });
}

export const Route = createFileRoute("/api/vapi/token")({
  server: {
    handlers: {
      POST: async ({ request }) => {
        let cleanupReservation: (() => Promise<void>) | null = null;

        const authorization = request.headers.get("authorization");
        const bearerMatch = authorization?.match(/^Bearer\s+(\S+)$/i);
        const accessToken = bearerMatch?.[1];
        if (!accessToken) {
          return json({ error: "A valid sign-in session is required." }, 401);
        }

        const supabaseUrl = process.env["SUPABASE_URL"];
        const supabaseSecretKey = process.env["SUPABASE_SECRET_KEY"];
        if (!supabaseUrl || !supabaseSecretKey) {
          console.error("[vapi-token] Supabase server configuration is missing");
          return json({ error: "Receptionist access is temporarily unavailable." }, 503);
        }

        // Safe diagnostic: this public project reference lets us verify that
        // the Preview server and the Supabase dashboard point to the same
        // project without exposing any credentials.
        let databaseProjectRef: string | null = null;
        try {
          databaseProjectRef = new URL(supabaseUrl).hostname.split(".")[0] || null;
        } catch {
          databaseProjectRef = null;
        }

        try {
          const supabase = createClient(supabaseUrl, supabaseSecretKey, {
            auth: {
              persistSession: false,
              autoRefreshToken: false,
              detectSessionInUrl: false,
            },
          });

          const { data: authData, error: authError } = await supabase.auth.getUser(accessToken);
          if (authError || !authData.user) {
            return json({ error: "Your sign-in session is invalid or expired." }, 401);
          }
          if (!(await userHasCurrentLegalAcceptance(supabase, authData.user.id))) {
            return json({ error: "Review and accept the current Terms of Service and Privacy Policy before starting the receptionist." }, 403);
          }

          const userId = authData.user.id;
          const { data: businesses, error: businessError } = await supabase
            .from("businesses")
            .select("id,business_name,timezone,vapi_assistant_id,vapi_provisioning_status")
            .eq("owner_id", userId)
            .limit(2);

          if (businessError) {
            console.error("[vapi-token] Could not verify business ownership", businessError.message);
            return json({ error: "Could not verify receptionist access." }, 500);
          }

          if (!businesses?.length) {
            return json({ error: "Complete your business setup to continue." }, 403);
          }

          if (businesses.length !== 1) {
            return json({ error: "A single business profile is required for receptionist access." }, 403);
          }

          const usageResult = await getCurrentSubscriptionUsage(
            supabase,
            userId,
            businesses[0].id,
          );
          if (!usageResult.ok) {
            return json({ error: usageResult.message }, usageResult.status);
          }

          const business = businesses[0];
          let businessClock: ReturnType<typeof formatBusinessLocalClock>;
          try {
            if (typeof business.timezone !== "string" || !business.timezone.trim()) {
              throw new Error("The business timezone is not configured.");
            }
            businessClock = formatBusinessLocalClock(new Date(), business.timezone);
          } catch {
            return json(
              { error: "Set a valid business timezone in Setup before starting the receptionist." },
              409,
            );
          }

          if (
            business.vapi_provisioning_status !== "provisioned" ||
            typeof business.vapi_assistant_id !== "string" ||
            !business.vapi_assistant_id.trim()
          ) {
            return json(
              {
                error: "Your receptionist is not provisioned yet. Your subscription and business setup are saved; activation is pending.",
                provisioningStatus: business.vapi_provisioning_status ?? "pending",
              },
              503,
            );
          }

          if (process.env["VAPI_LAUNCH_ENABLED"] !== "true") {
            return json(
              { error: "Your receptionist is provisioned, but voice launch is not enabled yet." },
              503,
            );
          }

          const vapiPrivateKey = process.env["VAPI_PRIVATE_KEY"];
          const orgId = process.env["VAPI_ORG_ID"];
          if (!vapiPrivateKey || !orgId) {
            console.error("[vapi-token] Vapi server configuration is missing");
            return json({ error: "Receptionist access is temporarily unavailable." }, 503);
          }

          const assistantId = business.vapi_assistant_id;
          if (typeof assistantId !== "string" || !assistantId.trim() ||
              typeof business.business_name !== "string" || !business.business_name.trim()) {
            return json({ error: "The receptionist configuration is incomplete. Sync the receptionist profile and try again." }, 503);
          }

          let liveAssistant: { assistant: unknown; businessId: string };
          try {
            liveAssistant = await fetchVapiAssistant(assistantId, 5_000);
          } catch (error) {
            console.error(
              "[vapi-token] Could not verify the live assistant configuration",
              error instanceof Error ? error.message : "Unknown error",
            );
            return json({ error: "The receptionist configuration could not be verified. Sync the receptionist profile and try again." }, 503);
          }
          if (!hasFebilyRuntimeAssistantConfig(liveAssistant.assistant, {
            assistantId,
            orgId,
            businessId: business.id,
            businessName: business.business_name,
          }) || liveAssistant.businessId !== business.id) {
            console.error("[vapi-token] Live assistant configuration does not match the saved Febily business profile", {
              businessId: business.id,
              assistantId,
            });
            return json({ error: "The receptionist configuration has changed. Sync the receptionist profile before starting a session." }, 503);
          }

          const { data: reservationResult, error: reservationError } = await supabase.rpc(
            "reserve_vapi_call_minutes",
            {
              p_subscription_id: usageResult.usage.subscriptionId,
              p_business_id: business.id,
              p_billing_period_start: usageResult.usage.billingPeriodStart,
              p_billing_period_end: usageResult.usage.billingPeriodEnd,
              p_included_minutes: usageResult.usage.includedMinutes,
            },
          );

          if (reservationError) {
            console.error("[vapi-token] Could not reserve customer minutes", reservationError.message);
            return json(
              { error: "Your included minutes could not be reserved. No voice session was started." },
              503,
            );
          }

          const reservation = reservationResult as {
            state?: string;
            reservation_id?: string;
            max_duration_seconds?: number;
            remaining_seconds?: number;
          } | null;

          if (
            reservation?.state === "reserved" &&
            typeof reservation.reservation_id === "string" &&
            /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(reservation.reservation_id)
          ) {
            const reservationId = reservation.reservation_id;
            cleanupReservation = async () => {
              const { error: releaseError } = await supabase.rpc(
                "release_vapi_call_reservation",
                {
                  p_reservation_id: reservationId,
                  p_owner_id: userId,
                },
              );
              if (releaseError) {
                console.error(
                  "[vapi-token] Could not release an unused reservation",
                  releaseError.message,
                );
              }
            };
          }

          if (
            !reservation ||
            reservation.state !== "reserved" ||
            typeof reservation.reservation_id !== "string" ||
            reservation.max_duration_seconds !== 600
          ) {
            const exhausted = reservation?.state === "exhausted";
            if (cleanupReservation) {
              await cleanupReservation();
              cleanupReservation = null;
            }
            return json(
              {
                error: exhausted
                  ? "A browser voice session requires at least 10 unused Febily minutes. Your remaining balance is below that minimum; it resets when your subscription renews."
                  : "Your customer-minute reservation could not be completed. No voice session was started.",
                includedMinutes: usageResult.usage.includedMinutes,
                remainingSeconds: reservation?.remaining_seconds ?? usageResult.usage.remainingSeconds,
              },
              exhausted ? 403 : 503,
            );
          }

          const token = await new SignJWT({
            orgId,
            token: {
              tag: "public",
              restrictions: {
                enabled: true,
                allowedOrigins: getAllowedVapiTokenOrigins({
                  vercelEnvironment: process.env["VERCEL_ENV"],
                  appDeploymentEnvironment: process.env["APP_DEPLOYMENT_ENV"],
                  appBaseUrl: process.env["APP_BASE_URL"],
                  vercelBranchUrl: process.env["VERCEL_BRANCH_URL"],
                  vercelUrl: process.env["VERCEL_URL"],
                }),
                allowedAssistantIds: [assistantId],
                allowTransientAssistant: false,
              },
            },
          })
            .setProtectedHeader({ alg: "HS256" })
            .setIssuedAt()
            .setExpirationTime("5m")
            .sign(new TextEncoder().encode(vapiPrivateKey));

          // The caller now owns the reservation ID and releases it if the SDK
          // fails before call-start. Clear server-side cleanup only after the
          // token has been created successfully.
          cleanupReservation = null;

          return json({
            token,
            assistantId,
            maxDurationSeconds: reservation.max_duration_seconds,
            reservationId: reservation.reservation_id,
            businessLocalDate: businessClock.date,
            businessLocalDateTime: businessClock.dateTime,
            includedMinutes: usageResult.usage.includedMinutes,
            remainingSeconds: reservation.remaining_seconds ?? 0,
          }, 200);
        } catch (error) {
          if (cleanupReservation) {
            try {
              await cleanupReservation();
            } catch (releaseError) {
              console.error(
                "[vapi-token] Reservation cleanup failed",
                releaseError instanceof Error ? releaseError.message : "Unknown error",
              );
            }
          }
          console.error("[vapi-token] Request failed", error);
          return json({ error: "Could not verify receptionist access." }, 500);
        }
      },
    },
  },
});