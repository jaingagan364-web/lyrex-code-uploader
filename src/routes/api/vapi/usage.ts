import { createFileRoute } from "@tanstack/react-router";
import { createServerSupabase } from "@/lib/google-calendar-server";
import {
  authorizeCalendarToolRequest,
  fetchVapiAssistant,
} from "@/lib/vapi-calendar-tools";

type JsonRecord = Record<string, unknown>;

function isRecord(value: unknown): value is JsonRecord {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function json(body: JsonRecord, status = 200) {
  return Response.json(body, {
    status,
    headers: { "cache-control": "no-store" },
  });
}

function parseIsoDate(value: unknown): Date | null {
  if (typeof value !== "string" || value.length > 80) return null;
  const parsed = new Date(value);
  return Number.isFinite(parsed.getTime()) ? parsed : null;
}

export const Route = createFileRoute("/api/vapi/usage")({
  server: {
    handlers: {
      POST: async ({ request }) => {
        if (!authorizeCalendarToolRequest(request)) {
          return json({ error: "Unauthorized Vapi usage report." }, 401);
        }

        let payload: unknown;
        try {
          payload = await request.json();
        } catch {
          return json({ error: "Invalid Vapi usage report payload." }, 400);
        }

        if (!isRecord(payload) || !isRecord(payload["message"])) {
          return json({ error: "Missing Vapi usage report message." }, 400);
        }

        const message = payload["message"] as JsonRecord;
        if (message["type"] !== "end-of-call-report") {
          // The assistant server URL may receive other enabled message types in
          // future. Acknowledge those without recording any usage.
          return json({ received: true, ignored: true });
        }

        const call = isRecord(message["call"]) ? message["call"] : null;
        if (!call) return json({ error: "Missing Vapi call context." }, 400);

        const callId = typeof call["id"] === "string" ? call["id"].trim() : "";
        const assistantId = typeof call["assistantId"] === "string"
          ? call["assistantId"].trim()
          : "";
        const callOrgId = typeof call["orgId"] === "string"
          ? call["orgId"].trim()
          : "";
        const expectedOrgId = process.env["VAPI_ORG_ID"];

        if (
          !callId ||
          callId.length > 200 ||
          !assistantId ||
          !callOrgId ||
          !expectedOrgId ||
          callOrgId !== expectedOrgId
        ) {
          return json({ error: "Vapi call identity could not be verified." }, 403);
        }

        const startedAt = parseIsoDate(call["startedAt"] ?? message["startedAt"]);
        const endedAt = parseIsoDate(call["endedAt"] ?? message["endedAt"]);
        if (!startedAt || !endedAt || endedAt <= startedAt) {
          return json({ error: "Vapi call start/end timestamps are missing or invalid." }, 400);
        }

        const durationSeconds = Math.ceil((endedAt.getTime() - startedAt.getTime()) / 1000);
        if (!Number.isSafeInteger(durationSeconds) || durationSeconds > 12 * 60 * 60) {
          return json({ error: "Vapi call duration is outside the supported range." }, 400);
        }

        try {
          // Resolve the tenant only from Vapi's verified assistant metadata.
          // Never accept a business or subscription ID from the webhook body.
          const { businessId } = await fetchVapiAssistant(assistantId);
          const supabase = createServerSupabase();

          const { data: businesses, error: businessError } = await supabase
            .from("businesses")
            .select("id,owner_id,vapi_assistant_id,vapi_provisioning_status")
            .eq("id", businessId)
            .eq("vapi_assistant_id", assistantId)
            .eq("vapi_provisioning_status", "provisioned")
            .limit(2);

          if (businessError) throw businessError;
          if (!businesses || businesses.length !== 1) {
            return json({ error: "Vapi assistant is not linked to one active Febily business." }, 403);
          }

          const business = businesses[0] as {
            id: string;
            owner_id: string;
            vapi_assistant_id: string;
            vapi_provisioning_status: string;
          };

          // Charge the billing period that was active when the call began.
          // This also handles a webhook arriving just after a renewal boundary.
          const startedAtIso = startedAt.toISOString();
          const { data: subscriptions, error: subscriptionError } = await supabase
            .from("subscriptions")
            .select("id,price_id,current_period_start,current_period_end")
            .eq("user_id", business.owner_id)
            .eq("business_id", business.id)
            .not("paddle_subscription_id", "is", null)
            .lte("current_period_start", startedAtIso)
            .gt("current_period_end", startedAtIso)
            .limit(2);

          if (subscriptionError) throw subscriptionError;
          if (!subscriptions?.length || subscriptions.length !== 1) {
            console.error("[vapi-usage] Call has no unique Paddle billing period", {
              callId,
              businessId,
              startedAt: startedAtIso,
            });
            return json({ error: "Could not match this call to one customer billing period." }, 409);
          }

          const subscription = subscriptions[0] as {
            id: string;
            price_id: string | null;
            current_period_start: string;
            current_period_end: string;
          };

          const configuredPrices = [
            process.env["VITE_PADDLE_PRICE_STARTER"] ?? process.env["PADDLE_PRICE_STARTER"],
            process.env["VITE_PADDLE_PRICE_GROWTH"] ?? process.env["PADDLE_PRICE_GROWTH"],
            process.env["VITE_PADDLE_PRICE_PREMIUM"] ?? process.env["PADDLE_PRICE_PREMIUM"],
          ].filter((value): value is string => Boolean(value));

          if (!subscription.price_id || !configuredPrices.includes(subscription.price_id)) {
            console.error("[vapi-usage] Call subscription price is not a configured Febily plan", {
              callId,
              businessId,
            });
            return json({ error: "The customer's Febily plan could not be identified." }, 409);
          }

          const rawCost = message["cost"] ?? call["cost"];
          const providerCostUsd = typeof rawCost === "number" && Number.isFinite(rawCost) && rawCost >= 0
            ? rawCost
            : null;
          const callType = typeof call["type"] === "string"
            ? call["type"].slice(0, 60)
            : null;

          const { error: insertError } = await supabase
            .from("vapi_call_usage")
            .insert({
              vapi_call_id: callId,
              business_id: business.id,
              subscription_id: subscription.id,
              billing_period_start: subscription.current_period_start,
              billing_period_end: subscription.current_period_end,
              started_at: startedAtIso,
              ended_at: endedAt.toISOString(),
              duration_seconds: durationSeconds,
              provider_cost_usd: providerCostUsd,
              call_type: callType,
            });

          if (insertError) {
            // Vapi may retry an end-of-call report. The primary key makes the
            // usage event idempotent: a duplicate report is acknowledged but
            // can never deduct the same call twice.
            if (insertError.code === "23505") {
              return json({ received: true, duplicate: true });
            }
            throw insertError;
          }

          return json({ received: true, recorded: true, durationSeconds });
        } catch (error) {
          console.error(
            "[vapi-usage] Could not record end-of-call report",
            error instanceof Error ? error.message : "Unknown error",
          );
          return json({ error: "Vapi usage report could not be recorded." }, 500);
        }
      },
    },
  },
});
