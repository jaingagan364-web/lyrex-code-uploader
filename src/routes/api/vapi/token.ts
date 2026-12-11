import { randomUUID } from "node:crypto";
import { createClient } from "@supabase/supabase-js";
import { createFileRoute } from "@tanstack/react-router";
import { SignJWT } from "jose";
import { getIncludedMinutesForPrice, MAX_BROWSER_CALL_SECONDS } from "@/lib/vapi-usage";

const RESPONSE_HEADERS = { "cache-control": "no-store" };
const PRODUCTION_ALLOWED_ORIGINS = ["https://www.febily.com", "https://febily.com"];

function getAllowedOrigins(): string[] {
  const origins = new Set(PRODUCTION_ALLOWED_ORIGINS);

  // Vercel supplies the branch alias and unique deployment hostname at runtime.
  // Permit those exact HTTPS hosts only in Preview. Production JWTs never trust
  // arbitrary request Origin values or Vercel preview domains.
  if (process.env["VERCEL_ENV"] === "preview") {
    for (const hostname of [
      process.env["VERCEL_BRANCH_URL"],
      process.env["VERCEL_URL"],
    ]) {
      if (!hostname) continue;
      try {
        const url = new URL(hostname.startsWith("https://") ? hostname : `https://${hostname}`);
        if (
          url.protocol === "https:" &&
          url.hostname.endsWith(".vercel.app") &&
          !url.port &&
          url.pathname === "/" &&
          !url.search &&
          !url.hash
        ) {
          origins.add(url.origin);
        }
      } catch {
        // Ignore malformed system values; canonical production origins remain.
      }
    }
  }

  return [...origins];
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function json(body: Record<string, unknown>, status: number) {
  return Response.json(body, { status, headers: RESPONSE_HEADERS });
}

export const Route = createFileRoute("/api/vapi/token")({
  server: {
    handlers: {
      POST: async ({ request }) => {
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

          const userId = authData.user.id;
          const { data: businesses, error: businessError } = await supabase
            .from("businesses")
            .select("id,vapi_assistant_id,vapi_provisioning_status")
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

          const now = new Date().toISOString();
          const { data: subscriptions, error: subscriptionError } = await supabase
            .from("subscriptions")
            .select("id,paddle_subscription_id,price_id,current_period_start,current_period_end,business_id")
            .eq("user_id", userId)
            .eq("business_id", businesses[0].id)
            .eq("status", "active")
            .not("paddle_subscription_id", "is", null)
            .gt("current_period_end", now)
            .limit(2);

          if (subscriptionError) {
            console.error("[vapi-token] Could not verify subscription ownership", subscriptionError.message);
            return json({ error: "Could not verify receptionist access." }, 500);
          }

          if (!subscriptions?.length) {
            return json(
              { error: "A verified, unexpired Febily subscription linked to this business is required." },
              403,
            );
          }

          if (subscriptions.length !== 1) {
            return json(
              {
                error: `The connected database returned ${subscriptions.length} eligible active subscriptions for this business; exactly one is required.`,
                databaseProjectRef,
                subscriptionDiagnostics: subscriptions.map((subscription) => ({
                  paddleSubscriptionSuffix:
                    typeof subscription.paddle_subscription_id === "string"
                      ? subscription.paddle_subscription_id.slice(-6)
                      : null,
                  currentPeriodEnd: subscription.current_period_end,
                  businessLinkMatches: subscription.business_id === businesses[0].id,
                })),
              },
              403,
            );
          }

          const business = businesses[0];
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

          const subscription = subscriptions[0];
          const includedMinutes = getIncludedMinutesForPrice(subscription.price_id);
          if (!includedMinutes) {
            console.error("[vapi-token] Subscription price ID does not match a configured Febily plan.");
            return json({ error: "Your subscription's minute allowance could not be verified. Contact Febily support." }, 503);
          }

          const assistantId = business.vapi_assistant_id;
          const sessionId = randomUUID();
          const { data: reservation, error: reservationError } = await supabase.rpc(
            "reserve_vapi_browser_session",
            {
              p_session_id: sessionId,
              p_user_id: userId,
              p_business_id: business.id,
              p_subscription_id: subscription.id,
              p_plan_limit_minutes: includedMinutes,
            },
          );

          if (reservationError) {
            console.error("[vapi-token] Could not reserve a metered browser session", reservationError.message);
            return json({ error: "Usage tracking is not ready yet. Please try again shortly." }, 503);
          }

          if (!isRecord(reservation) || reservation["accepted"] !== true) {
            const reason = isRecord(reservation) && typeof reservation["reason"] === "string"
              ? reservation["reason"]
              : "reservation_failed";
            if (reason === "monthly_minutes_exhausted") {
              return json({
                error: "You've used all the AI minutes included in this billing period. Your receptionist will be available again when your plan renews.",
                includedMinutes,
                usedMinutes: isRecord(reservation) ? reservation["used_minutes"] : undefined,
                remainingMinutes: 0,
              }, 403);
            }
            if (reason === "session_already_active") {
              return json({ error: "A browser voice session is already reserved for this subscription. End that session before starting another." }, 409);
            }
            return json({ error: "Your active subscription could not reserve a voice session. Please try again." }, 403);
          }

          const remainingMinutes = typeof reservation["remaining_minutes"] === "number"
            ? reservation["remaining_minutes"]
            : 0;
          const usedMinutes = typeof reservation["used_minutes"] === "number"
            ? reservation["used_minutes"]
            : 0;
          const maxDurationSeconds = Math.max(
            1,
            Math.min(
              typeof reservation["max_duration_seconds"] === "number"
                ? reservation["max_duration_seconds"]
                : MAX_BROWSER_CALL_SECONDS,
              MAX_BROWSER_CALL_SECONDS,
            ),
          );

          try {
            // Preserve the template's own shorter call cap, but never allow a
            // browser session to run beyond the customer's remaining plan time.
            const assistantResponse = await fetch(
              "https://api.vapi.ai/assistant/" + encodeURIComponent(assistantId),
              {
                headers: { authorization: "Bearer " + vapiPrivateKey },
                signal: AbortSignal.timeout(12000),
              },
            );
            if (!assistantResponse.ok) {
              throw new Error("Could not verify the assistant call-duration settings.");
            }
            const assistant = await assistantResponse.json() as Record<string, unknown>;
            const metadata = isRecord(assistant["metadata"]) ? assistant["metadata"] : {};
            if (
              assistant["id"] !== assistantId ||
              assistant["orgId"] !== orgId ||
              metadata["febilyBusinessId"] !== business.id
            ) {
              throw new Error("The receptionist ownership check failed.");
            }

            const assistantMetadata = isRecord(assistant["metadata"]) ? assistant["metadata"] : {};
            const configuredDuration = assistantMetadata["febilyMaxDurationSeconds"];
            const existingDuration = assistant["maxDurationSeconds"];
            const originalLimit = typeof configuredDuration === "number" &&
              Number.isFinite(configuredDuration) &&
              configuredDuration > 0
              ? Math.floor(configuredDuration)
              : typeof existingDuration === "number" &&
                  Number.isFinite(existingDuration) &&
                  existingDuration > 0
                ? Math.floor(existingDuration)
                : MAX_BROWSER_CALL_SECONDS;
            // Leave a one-second margin so whole-minute rounding cannot bill
            // one extra minute beyond the available subscription balance.
            const effectiveMaxDuration = Math.max(
              1,
              Math.min(originalLimit, maxDurationSeconds, remainingMinutes * 60 - 1),
            );
            const updateResponse = await fetch(
              "https://api.vapi.ai/assistant/" + encodeURIComponent(assistantId),
              {
                method: "PATCH",
                headers: {
                  authorization: "Bearer " + vapiPrivateKey,
                  "content-type": "application/json",
                },
                body: JSON.stringify({ maxDurationSeconds: effectiveMaxDuration }),
                signal: AbortSignal.timeout(12000),
              },
            );
            if (!updateResponse.ok) {
              throw new Error("Could not apply the remaining-minute call limit.");
            }

            const token = await new SignJWT({
              orgId,
              token: {
                tag: "public",
                restrictions: {
                  enabled: true,
                  allowedOrigins: getAllowedOrigins(),
                  allowedAssistantIds: [assistantId],
                  allowTransientAssistant: false,
                },
              },
            })
              .setProtectedHeader({ alg: "HS256" })
              .setIssuedAt()
              .setExpirationTime("5m")
              .sign(new TextEncoder().encode(vapiPrivateKey));

            return json({
              token,
              assistantId,
              sessionId,
              includedMinutes,
              usedMinutes,
              remainingMinutes,
              maxDurationSeconds: effectiveMaxDuration,
            }, 200);
          } catch (error) {
            await supabase.rpc("cancel_vapi_browser_session", {
              p_session_id: sessionId,
              p_user_id: userId,
            });
            throw error;
          }
        } catch (error) {
          console.error("[vapi-token] Request failed", error);
          return json({ error: "Could not verify receptionist access." }, 500);
        }
      },
    },
  },
});