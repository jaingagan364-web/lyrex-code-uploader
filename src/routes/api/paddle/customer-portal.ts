import { createFileRoute } from "@tanstack/react-router";
import { readRequestTextLimited, RequestBodyTooLargeError } from "@/lib/request-body";
import {
  createServerSupabase,
  getSingleOwnedBusiness,
  requireUser,
} from "@/lib/google-calendar-server";
import {
  getPaddleApiBaseUrl,
  hasPaddleCustomerOwnerConflict,
  resolvePaddlePortalUrl,
  type PaddlePortalAction,
} from "@/lib/paddle-customer-portal";

type JsonRecord = Record<string, unknown>;

function json(body: JsonRecord, status = 200) {
  return Response.json(body, {
    status,
    headers: { "cache-control": "no-store" },
  });
}

function isRecord(value: unknown): value is JsonRecord {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

export const Route = createFileRoute("/api/paddle/customer-portal")({
  server: {
    handlers: {
      POST: async ({ request }) => {
        try {
          const supabase = createServerSupabase();
          const user = await requireUser(supabase, request);
          if (!user) return json({ error: "Sign in to manage your subscription." }, 401);

          let rawBody: string;
          try {
            rawBody = await readRequestTextLimited(request, 1024);
          } catch (error) {
            return json(
              { error: error instanceof RequestBodyTooLargeError ? "Billing request is too large." : "Invalid billing request." },
              error instanceof RequestBodyTooLargeError ? 413 : 400,
            );
          }

          let body: unknown;
          try {
            body = JSON.parse(rawBody) as unknown;
          } catch {
            return json({ error: "Invalid billing request." }, 400);
          }
          if (!isRecord(body) || (body["action"] !== "manage" && body["action"] !== "cancel")) {
            return json({ error: "Choose a valid billing action." }, 400);
          }
          const action = body["action"] as PaddlePortalAction;

          const apiKey = process.env["PADDLE_API_KEY"]?.trim();
          const apiBaseUrl = getPaddleApiBaseUrl(
            process.env["VERCEL_ENV"],
            process.env["VITE_PADDLE_ENVIRONMENT"],
            process.env["APP_DEPLOYMENT_ENV"],
            Boolean(process.env["SITE_ID"]?.trim()),
          );
          if (!apiKey || !apiBaseUrl) {
            console.error("[paddle-customer-portal] Server billing configuration is missing");
            return json({ error: "Billing management is temporarily unavailable." }, 503);
          }

          const { business, reason } = await getSingleOwnedBusiness(supabase, user.id);
          if (!business) {
            return json(
              {
                error: reason === "multiple"
                  ? "More than one business profile is linked to this account. Contact support."
                  : "Complete your business setup before managing billing.",
              },
              reason === "multiple" ? 409 : 404,
            );
          }

          const { data: subscriptions, error: subscriptionError } = await supabase
            .from("subscriptions")
            .select("paddle_customer_id,paddle_subscription_id,status")
            .eq("user_id", user.id)
            .eq("business_id", business.id)
            .in("status", ["active", "trialing", "past_due", "paused"])
            .not("paddle_customer_id", "is", null)
            .not("paddle_subscription_id", "is", null)
            .limit(2);

          if (subscriptionError) throw subscriptionError;
          if (!subscriptions || subscriptions.length !== 1) {
            return json(
              {
                error: subscriptions && subscriptions.length > 1
                  ? "More than one Paddle subscription is linked to this business. Contact support."
                  : "No current Paddle subscription was found for this business.",
              },
              409,
            );
          }

          const subscription = subscriptions[0];
          const customerId = subscription.paddle_customer_id;
          const subscriptionId = subscription.paddle_subscription_id;
          if (
            typeof customerId !== "string" ||
            !/^ctm_[a-z0-9]{26}$/.test(customerId) ||
            typeof subscriptionId !== "string" ||
            !/^sub_[a-z0-9]{26}$/.test(subscriptionId)
          ) {
            console.error("[paddle-customer-portal] Stored Paddle identifiers are malformed");
            return json({ error: "The saved billing record needs support review." }, 409);
          }

          // Paddle customer records are customer-wide, including payment history.
          // Never expose one Paddle customer's portal to two separate Febily owners,
          // even when the other account's subscription is only historical/cancelled.
          const { data: customerOwnerRows, error: customerOwnerLookupError } = await supabase
            .from("subscriptions")
            .select("user_id")
            .eq("paddle_customer_id", customerId)
            .not("user_id", "is", null)
            .limit(100);

          if (customerOwnerLookupError) throw customerOwnerLookupError;
          if (
            hasPaddleCustomerOwnerConflict(
              customerOwnerRows?.map((row) => row.user_id) ?? [],
              user.id,
            )
          ) {
            console.error("[paddle-customer-portal] Paddle customer is linked to multiple Febily owners");
            return json(
              {
                error: "This billing customer is linked to more than one Febily account. Contact support to resolve billing ownership.",
                code: "billing_customer_owner_conflict",
              },
              409,
            );
          }

          const response = await fetch(
            apiBaseUrl + "/customers/" + encodeURIComponent(customerId) + "/portal-sessions",
            {
              method: "POST",
              headers: {
                authorization: "Bearer " + apiKey,
                "content-type": "application/json",
              },
              body: JSON.stringify({ subscription_ids: [subscriptionId] }),
              signal: AbortSignal.timeout(10000),
            },
          );

          const payload = await response.json().catch(() => null) as unknown;
          if (!response.ok) {
            console.error("[paddle-customer-portal] Paddle portal session request failed", {
              status: response.status,
            });
            return json({ error: "Paddle could not open billing management. Please try again or contact support." }, 502);
          }

          const portalUrl = resolvePaddlePortalUrl(
            payload,
            customerId,
            subscriptionId,
            action,
          );
          if (!portalUrl) {
            console.error("[paddle-customer-portal] Paddle returned no matching subscription portal link");
            return json({ error: "Paddle returned an invalid billing link. Please contact support." }, 502);
          }

          return json({ url: portalUrl });
        } catch (error) {
          console.error(
            "[paddle-customer-portal] Could not create a customer portal session",
            error instanceof Error ? error.message : "Unknown error",
          );
          return json({ error: "Billing management is temporarily unavailable." }, 500);
        }
      },
    },
  },
});
