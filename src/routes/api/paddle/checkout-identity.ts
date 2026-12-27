import { createHmac } from "crypto";
import { PADDLE_SUBSCRIPTION_STATES_BLOCKING_NEW_CHECKOUT } from "@/lib/paddle-checkout-guard";
import { createClient } from "@supabase/supabase-js";
import { createFileRoute } from "@tanstack/react-router";
import { userHasCurrentLegalAcceptance } from "@/lib/legal-acceptance-server";
import { getPaddleApiBaseUrl } from "@/lib/paddle-customer-portal";
import {
  buildPaddleCustomerLookupUrl,
  paddleCustomersBelongToOwner,
  resolvePaddleCustomerLookup,
} from "@/lib/paddle-customer-identity";

const json = (body: unknown, status = 200) =>
  Response.json(body, { status, headers: { "cache-control": "no-store" } });

export const Route = createFileRoute("/api/paddle/checkout-identity")({
  server: {
    handlers: {
      POST: async ({ request }) => {
        const authorization = request.headers.get("authorization");
        const match = authorization?.match(/^Bearer\s+(\S+)$/i);
        const accessToken = match?.[1];
        if (!accessToken) return json({ error: "A signed-in session is required." }, 401);

        const supabaseUrl = process.env["SUPABASE_URL"];
        const supabaseSecretKey = process.env["SUPABASE_SECRET_KEY"];
        const identitySigningSecret = process.env["PADDLE_IDENTITY_SIGNING_SECRET"];

        if (
          !supabaseUrl ||
          !supabaseSecretKey ||
          !identitySigningSecret ||
          identitySigningSecret.length < 32
        ) {
          console.error("[paddle-checkout-identity] Server configuration is missing");
          return json({ error: "Secure checkout is temporarily unavailable." }, 503);
        }

        const supabase = createClient(supabaseUrl, supabaseSecretKey, {
          auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
        });

        const { data, error } = await supabase.auth.getUser(accessToken);
        if (error || !data.user) {
          return json({ error: "Your sign-in session is invalid or expired." }, 401);
        }
        if (!(await userHasCurrentLegalAcceptance(supabase, data.user.id))) {
          return json({ error: "Review and accept the current Terms of Service and Privacy Policy before checkout." }, 403);
        }

        // Never start a second recurring subscription when this account already
        // has one in a live lifecycle state. Billing recovery or plan changes
        // must go through the authenticated customer-portal flow.
        const { data: existingSubscription, error: subscriptionLookupError } = await supabase
          .from("subscriptions")
          .select("id")
          .eq("user_id", data.user.id)
          .not("paddle_subscription_id", "is", null)
          .in("status", [...PADDLE_SUBSCRIPTION_STATES_BLOCKING_NEW_CHECKOUT])
          .limit(1)
          .maybeSingle();

        if (subscriptionLookupError) {
          console.error("[paddle-checkout-identity] Subscription eligibility lookup failed", subscriptionLookupError.code ?? "unknown");
          return json({ error: "Could not verify your current subscription. Please open your dashboard or try again." }, 503);
        }

        if (existingSubscription) {
          return json({
            error: "Your account already has a subscription. Open Setup or the Dashboard to continue.",
            code: "subscription_already_exists",
          }, 409);
        }

        const customerEmail = data.user.email?.trim();
        if (!customerEmail) {
          return json({ error: "Add an email address to your Febily account before checkout." }, 409);
        }

        // Paddle reuses customers by exact email. Check active and archived
        // customer records before opening checkout so known or unowned customer
        // history cannot be attached to a different Febily account.
        const paddleCustomerLookupKey = process.env["PADDLE_CUSTOMER_LOOKUP_API_KEY"]?.trim();
        const deploymentFallback = process.env["APP_DEPLOYMENT_ENV"]
          ?? (process.env["NODE_ENV"] === "development" ? "development" : undefined);
        const paddleApiBaseUrl = getPaddleApiBaseUrl(
          process.env["VERCEL_ENV"],
          process.env["VITE_PADDLE_ENVIRONMENT"],
          deploymentFallback,
          Boolean(process.env["SITE_ID"]?.trim()),
        );
        if (!paddleCustomerLookupKey || !paddleApiBaseUrl) {
          console.error("[paddle-checkout-identity] Customer ownership lookup is not configured");
          return json({ error: "Secure checkout is temporarily unavailable." }, 503);
        }

        const customerLookupUrl = buildPaddleCustomerLookupUrl(paddleApiBaseUrl, customerEmail);
        if (!customerLookupUrl) {
          return json({ error: "Could not verify your billing customer. Please try again." }, 503);
        }

        let customerLookupResponse: Response;
        try {
          customerLookupResponse = await fetch(customerLookupUrl, {
            headers: { authorization: "Bearer " + paddleCustomerLookupKey },
            signal: AbortSignal.timeout(10000),
          });
        } catch (lookupError) {
          console.error(
            "[paddle-checkout-identity] Paddle customer lookup failed",
            lookupError instanceof Error ? lookupError.name : "unknown",
          );
          return json({ error: "Could not verify your billing customer. Please try again." }, 503);
        }

        if (!customerLookupResponse.ok) {
          console.error("[paddle-checkout-identity] Paddle customer lookup returned a non-success status", {
            status: customerLookupResponse.status,
          });
          return json({ error: "Could not verify your billing customer. Please try again." }, 503);
        }

        const customerLookupPayload = await customerLookupResponse.json().catch(() => null) as unknown;
        const customerLookup = resolvePaddleCustomerLookup(customerLookupPayload, customerEmail);
        if (!customerLookup.ok) {
          console.error("[paddle-checkout-identity] Paddle customer lookup response was incomplete or invalid");
          return json({ error: "Could not verify your billing customer. Please try again." }, 503);
        }

        if (customerLookup.customerIds.length > 0) {
          const { data: ownershipRows, error: ownershipLookupError } = await supabase
            .from("subscriptions")
            .select("paddle_customer_id,user_id")
            .in("paddle_customer_id", customerLookup.customerIds)
            .limit(1001);

          if (ownershipLookupError || !Array.isArray(ownershipRows) || ownershipRows.length > 1000) {
            console.error("[paddle-checkout-identity] Existing Paddle customer ownership lookup failed", ownershipLookupError?.code ?? "incomplete");
            return json({ error: "Could not verify your billing customer. Please contact support." }, 503);
          }

          if (!paddleCustomersBelongToOwner(customerLookup.customerIds, ownershipRows, data.user.id)) {
            return json({
              error: "This Paddle customer is already linked to another or unverified Febily account. Contact support before checking out.",
              code: "billing_customer_owner_conflict",
            }, 409);
          }
        }

        // The signature proves this user ID was issued by our authenticated
        // server endpoint. Browser-supplied custom_data alone is not trusted.
        // Return the email from the same verified Supabase session so Paddle
        // checkout starts with this Febily account's billing identity.
        const userId = data.user.id;
        const signature = createHmac("sha256", identitySigningSecret)
          .update(`febily:checkout-user:v1:${userId}`)
          .digest("hex");

        return json({ userId, signature, customerEmail });
      },
    },
  },
});
