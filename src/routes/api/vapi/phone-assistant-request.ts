import { createFileRoute } from "@tanstack/react-router";
import { createServerSupabase } from "@/lib/google-calendar-server";
import {
  authorizeCalendarToolRequest,
} from "@/lib/vapi-calendar-tools";

type JsonRecord = Record<string, unknown>;

const VAPI_API_BASE = "https://api.vapi.ai";
const MAX_PHONE_CALL_SECONDS = 600;

function isRecord(value: unknown): value is JsonRecord {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function safeString(value: unknown, maxLength = 200): string | null {
  if (typeof value !== "string") return null;
  const trimmed = value.trim();
  return trimmed.length > 0 && trimmed.length <= maxLength ? trimmed : null;
}

function json(body: JsonRecord, status = 200) {
  return Response.json(body, {
    status,
    headers: { "cache-control": "no-store" },
  });
}

function includedMinutesForPriceId(priceId: string | null): number | null {
  if (!priceId) return null;
  const plans: Array<[string | undefined, number]> = [
    [process.env["VITE_PADDLE_PRICE_STARTER"] ?? process.env["PADDLE_PRICE_STARTER"], 150],
    [process.env["VITE_PADDLE_PRICE_GROWTH"] ?? process.env["PADDLE_PRICE_GROWTH"], 600],
    [process.env["VITE_PADDLE_PRICE_PREMIUM"] ?? process.env["PADDLE_PRICE_PREMIUM"], 1200],
  ];
  return plans.find(([configuredPriceId]) => configuredPriceId === priceId && Boolean(configuredPriceId))?.[1] ?? null;
}

async function verifyAssistant(
  assistantId: string,
  privateKey: string,
  expectedOrgId: string,
  expectedBusinessId: string,
) {
  const response = await fetch(
    `${VAPI_API_BASE}/assistant/${encodeURIComponent(assistantId)}`,
    {
      headers: { authorization: `Bearer ${privateKey}` },
      signal: AbortSignal.timeout(3000),
    },
  );
  if (!response.ok) throw new Error("The business receptionist could not be verified.");
  const assistant = await response.json() as JsonRecord;
  const metadata = isRecord(assistant.metadata) ? assistant.metadata : {};

  if (
    assistant.id !== assistantId ||
    assistant.orgId !== expectedOrgId ||
    metadata["febilyBusinessId"] !== expectedBusinessId
  ) {
    throw new Error("The phone number is not linked to this business's verified receptionist.");
  }

  // The database reserves exactly ten minutes. Refuse to route to an assistant
  // whose saved Vapi duration could exceed that reservation.
  if (
    typeof assistant.maxDurationSeconds === "number" &&
    assistant.maxDurationSeconds > MAX_PHONE_CALL_SECONDS
  ) {
    throw new Error("This receptionist's Vapi call limit exceeds the reserved ten-minute allowance. Sync the receptionist before routing calls.");
  }
}

export const Route = createFileRoute("/api/vapi/phone-assistant-request")({
  server: {
    handlers: {
      POST: async ({ request }) => {
        if (!authorizeCalendarToolRequest(request)) {
          return json({ error: "Sorry, this phone line could not be verified." }, 401);
        }

        if (
          process.env["VERCEL_ENV"] !== "preview" ||
          process.env["VAPI_PHONE_LAUNCH_ENABLED"] !== "true"
        ) {
          return json({ error: "Sorry, inbound phone service is not available right now." });
        }

        let payload: unknown;
        try {
          payload = await request.json();
        } catch {
          return json({ error: "Sorry, this phone request could not be read." });
        }

        if (!isRecord(payload) || !isRecord(payload["message"])) {
          return json({ error: "Sorry, this phone request could not be verified." });
        }

        const message = payload["message"] as JsonRecord;
        if (message["type"] !== "assistant-request") {
          // Phone-number server URLs may also receive informational events.
          return new Response(null, { status: 204 });
        }

        const call = isRecord(message["call"]) ? message["call"] : null;
        if (!call) {
          return json({ error: "Sorry, this phone call could not be verified." });
        }

        const phoneNumber = isRecord(payload["phoneNumber"])
          ? payload["phoneNumber"]
          : isRecord(message["phoneNumber"])
            ? message["phoneNumber"]
            : isRecord(call["phoneNumber"])
              ? call["phoneNumber"]
              : null;
        const phoneNumberId = safeString(
          phoneNumber?.["id"] ?? call["phoneNumberId"],
          100,
        );
        const callId = safeString(call["id"], 200);
        const callOrgId = safeString(call["orgId"], 200);
        const expectedOrgId = process.env["VAPI_ORG_ID"];
        const privateKey = process.env["VAPI_PRIVATE_KEY"];

        if (
          !phoneNumberId ||
          !callId ||
          !callOrgId ||
          !expectedOrgId ||
          callOrgId !== expectedOrgId ||
          !privateKey
        ) {
          return json({ error: "Sorry, this phone line is not configured for Febily." });
        }

        try {
          const supabase = createServerSupabase();
          const { data: businesses, error: businessError } = await supabase
            .from("businesses")
            .select("id,owner_id,business_name,vapi_assistant_id,vapi_provisioning_status")
            .eq("vapi_phone_number_id", phoneNumberId)
            .limit(2);

          if (businessError) throw businessError;
          if (!businesses?.length || businesses.length !== 1) {
            return json({ error: "Sorry, this phone line is not active for a Febily business." });
          }

          const business = businesses[0] as {
            id: string;
            owner_id: string;
            business_name: string;
            vapi_assistant_id: string | null;
            vapi_provisioning_status: string | null;
          };

          if (
            business.vapi_provisioning_status !== "provisioned" ||
            !business.vapi_assistant_id
          ) {
            return json({ error: "Sorry, this business's receptionist is not ready yet." });
          }

          await verifyAssistant(
            business.vapi_assistant_id,
            privateKey,
            expectedOrgId,
            business.id,
          );

          // Be idempotent if Vapi repeats an assistant-request for the same call.
          const { data: priorReservation, error: priorReservationError } = await supabase
            .from("vapi_call_reservations")
            .select("id,business_id,status")
            .eq("vapi_call_id", callId)
            .maybeSingle();
          if (priorReservationError) throw priorReservationError;
          if (priorReservation) {
            if (
              priorReservation.business_id === business.id &&
              priorReservation.status === "active"
            ) {
              return json({ assistantId: business.vapi_assistant_id });
            }
            return json({ error: "Sorry, this call already has a minute reservation that cannot be reused." });
          }

          const nowIso = new Date().toISOString();
          const { data: subscriptions, error: subscriptionError } = await supabase
            .from("subscriptions")
            .select("id,price_id,current_period_start,current_period_end")
            .eq("user_id", business.owner_id)
            .eq("business_id", business.id)
            .eq("status", "active")
            .not("paddle_subscription_id", "is", null)
            .lte("current_period_start", nowIso)
            .gt("current_period_end", nowIso)
            .limit(2);

          if (subscriptionError) throw subscriptionError;
          if (!subscriptions?.length || subscriptions.length !== 1) {
            return json({ error: "Sorry, this business does not have one active Febily subscription." });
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
            !subscription.current_period_end
          ) {
            return json({ error: "Sorry, this business's included AI minutes could not be verified." });
          }

          const { data: reservationResult, error: reservationError } = await supabase.rpc(
            "reserve_vapi_call_minutes",
            {
              p_subscription_id: subscription.id,
              p_business_id: business.id,
              p_billing_period_start: subscription.current_period_start,
              p_billing_period_end: subscription.current_period_end,
              p_included_minutes: includedMinutes,
            },
          );

          if (reservationError) throw reservationError;
          const reservation = reservationResult as {
            state?: string;
            reservation_id?: string;
          } | null;

          if (
            !reservation ||
            reservation.state !== "reserved" ||
            typeof reservation.reservation_id !== "string"
          ) {
            return json({
              error: "This business has used or reserved all of its included Febily AI minutes for the current billing period.",
            });
          }

          const { data: activated, error: activateError } = await supabase.rpc(
            "activate_vapi_call_reservation",
            {
              p_reservation_id: reservation.reservation_id,
              p_vapi_call_id: callId,
            },
          );

          if (activateError) throw activateError;
          if (activated !== true) {
            await supabase.rpc("release_vapi_call_reservation", {
              p_reservation_id: reservation.reservation_id,
              p_owner_id: business.owner_id,
            });
            return json({ error: "Sorry, Febily could not reserve minutes for this call. Please try again later." });
          }

          return json({ assistantId: business.vapi_assistant_id });
        } catch (error) {
          console.error(
            "[vapi-phone-assistant-request] Could not authorize inbound call",
            error instanceof Error ? error.message : "Unknown error",
          );
          return json({ error: "Sorry, this business's Febily phone service is temporarily unavailable." });
        }
      },
    },
  },
});
