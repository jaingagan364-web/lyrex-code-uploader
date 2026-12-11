import { createFileRoute } from "@tanstack/react-router";
import { createServerSupabase } from "@/lib/google-calendar-server";
import { authorizeCalendarToolRequest } from "@/lib/vapi-calendar-tools";
import { includedMinutesForPriceId } from "@/lib/vapi-usage";

type JsonRecord = Record<string, unknown>;

function isRecord(value: unknown): value is JsonRecord {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function safeText(value: unknown, maxLength = 200): string | null {
  if (typeof value !== "string") return null;
  const result = value.trim();
  return result && result.length <= maxLength ? result : null;
}

function json(body: JsonRecord) {
  // Vapi expects a 2xx JSON response containing { error } when an inbound
  // assistant request must be refused; it speaks the message to the caller.
  return Response.json(body, {
    status: 200,
    headers: { "cache-control": "no-store" },
  });
}

const UNAVAILABLE_MESSAGE =
  "This business's Febily phone receptionist is not available right now. Please contact the business directly.";

const MINUTES_EXHAUSTED_MESSAGE =
  "This business has used its included receptionist minutes for this billing period. Please contact the business directly.";

/**
 * Vapi calls this endpoint before starting an inbound phone assistant.
 * It resolves the tenant only from the server-registered Vapi phone number ID,
 * verifies the current Paddle subscription, reserves the assistant's full
 * 10-minute maximum, and binds the reservation to Vapi's call ID before
 * returning the business-specific assistant ID.
 */
export const Route = createFileRoute("/api/vapi/assistant-request")({
  server: {
    handlers: {
      POST: async ({ request }) => {
        if (!authorizeCalendarToolRequest(request)) {
          return json({ error: UNAVAILABLE_MESSAGE });
        }

        if (process.env["VAPI_LAUNCH_ENABLED"] !== "true") {
          return json({ error: UNAVAILABLE_MESSAGE });
        }

        const expectedOrgId = process.env["VAPI_ORG_ID"];
        if (!expectedOrgId) {
          console.error("[vapi-assistant-request] Vapi organization is not configured");
          return json({ error: UNAVAILABLE_MESSAGE });
        }

        let payload: unknown;
        try {
          payload = await request.json();
        } catch {
          return json({ error: UNAVAILABLE_MESSAGE });
        }

        if (!isRecord(payload) || !isRecord(payload["message"])) {
          return json({ error: UNAVAILABLE_MESSAGE });
        }

        const message = payload["message"];
        if (message["type"] !== "assistant-request" || !isRecord(message["call"])) {
          return json({ error: UNAVAILABLE_MESSAGE });
        }

        const call = message["call"];
        const phoneNumber = isRecord(message["phoneNumber"])
          ? message["phoneNumber"]
          : null;

        const phoneNumberIds = [
          safeText(call["phoneNumberId"]),
          safeText(phoneNumber?.["id"]),
          safeText(message["phoneNumberId"]),
          isRecord(call["phoneNumber"]) ? safeText(call["phoneNumber"]["id"]) : null,
        ].filter((value): value is string => value !== null);
        const uniquePhoneNumberIds = [...new Set(phoneNumberIds)];
        const phoneNumberId = uniquePhoneNumberIds[0];
        const callId = safeText(call["id"]);
        const callOrgId = safeText(call["orgId"]) ?? safeText(phoneNumber?.["orgId"]);

        if (
          uniquePhoneNumberIds.length !== 1 ||
          !phoneNumberId ||
          !callId ||
          !callOrgId ||
          callOrgId !== expectedOrgId
        ) {
          console.warn("[vapi-assistant-request] Inbound call identity could not be verified");
          return json({ error: UNAVAILABLE_MESSAGE });
        }

        try {
          const supabase = createServerSupabase();

          // RLS blocks browser access to this mapping table. Only the verified
          // Vapi webhook path, using the server-side service role, can resolve it.
          const { data: assignments, error: assignmentError } = await supabase
            .from("vapi_phone_number_assignments")
            .select("business_id")
            .eq("vapi_phone_number_id", phoneNumberId)
            .eq("status", "active")
            .limit(2);

          if (assignmentError) throw assignmentError;
          if (!assignments || assignments.length !== 1) {
            console.warn("[vapi-assistant-request] Phone number has no unique active Febily mapping");
            return json({ error: UNAVAILABLE_MESSAGE });
          }

          const businessId = assignments[0].business_id as string;
          const { data: businesses, error: businessError } = await supabase
            .from("businesses")
            .select("id,owner_id,vapi_assistant_id,vapi_provisioning_status")
            .eq("id", businessId)
            .eq("vapi_provisioning_status", "provisioned")
            .limit(2);

          if (businessError) throw businessError;
          if (
            !businesses ||
            businesses.length !== 1 ||
            typeof businesses[0].vapi_assistant_id !== "string" ||
            !businesses[0].vapi_assistant_id.trim()
          ) {
            return json({ error: UNAVAILABLE_MESSAGE });
          }

          const business = businesses[0] as {
            id: string;
            owner_id: string;
            vapi_assistant_id: string;
            vapi_provisioning_status: string;
          };

          const now = new Date().toISOString();
          const { data: subscriptions, error: subscriptionError } = await supabase
            .from("subscriptions")
            .select("id,price_id,current_period_start,current_period_end")
            .eq("user_id", business.owner_id)
            .eq("business_id", business.id)
            .eq("status", "active")
            .not("paddle_subscription_id", "is", null)
            .gt("current_period_end", now)
            .limit(2);

          if (subscriptionError) throw subscriptionError;
          if (!subscriptions || subscriptions.length !== 1) {
            return json({ error: UNAVAILABLE_MESSAGE });
          }

          const subscription = subscriptions[0] as {
            id: string;
            price_id: string | null;
            current_period_start: string | null;
            current_period_end: string | null;
          };
          const includedMinutes = includedMinutesForPriceId(subscription.price_id);

          if (
            !includedMinutes ||
            !subscription.current_period_start ||
            !subscription.current_period_end ||
            !Number.isFinite(Date.parse(subscription.current_period_start)) ||
            !Number.isFinite(Date.parse(subscription.current_period_end)) ||
            Date.parse(subscription.current_period_end) <= Date.parse(subscription.current_period_start)
          ) {
            console.warn("[vapi-assistant-request] Subscription plan or billing period is not eligible");
            return json({ error: UNAVAILABLE_MESSAGE });
          }

          // The SQL function rechecks ownership, billing dates and assistant
          // provisioning, locks the number mapping and subscription, counts
          // usage plus active reservations, and binds the reservation to callId.
          const { data: reservation, error: reservationError } = await supabase.rpc(
            "reserve_vapi_inbound_phone_call_minutes",
            {
              p_vapi_phone_number_id: phoneNumberId,
              p_vapi_call_id: callId,
              p_subscription_id: subscription.id,
              p_billing_period_start: subscription.current_period_start,
              p_billing_period_end: subscription.current_period_end,
              p_included_minutes: includedMinutes,
            },
          );

          if (reservationError) throw reservationError;
          if (!isRecord(reservation)) {
            return json({ error: UNAVAILABLE_MESSAGE });
          }

          if (reservation["state"] === "exhausted") {
            return json({ error: MINUTES_EXHAUSTED_MESSAGE });
          }

          if (
            reservation["state"] !== "reserved" ||
            reservation["assistant_id"] !== business.vapi_assistant_id ||
            typeof reservation["reservation_id"] !== "string" ||
            reservation["max_duration_seconds"] !== 600
          ) {
            console.warn("[vapi-assistant-request] Pre-call reservation was refused", {
              state: reservation["state"],
              callId,
              businessId,
            });
            return json({ error: UNAVAILABLE_MESSAGE });
          }

          return json({ assistantId: business.vapi_assistant_id });
        } catch (error) {
          console.error(
            "[vapi-assistant-request] Pre-call reservation failed",
            error instanceof Error ? error.message : "Unknown error",
          );
          return json({ error: UNAVAILABLE_MESSAGE });
        }
      },
    },
  },
});
