import { createFileRoute } from "@tanstack/react-router";
import { createServerSupabase } from "@/lib/google-calendar-server";
import {
  authorizeCalendarToolRequest,
} from "@/lib/vapi-calendar-tools";

type JsonRecord = Record<string, unknown>;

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

function e164(value: unknown): string | null {
  const raw = safeString(value, 40);
  if (!raw) return null;
  const normalized = raw.replace(/[\s().-]/g, "");
  return /^\+[1-9]\d{7,14}$/.test(normalized) ? normalized : null;
}

function phoneIdentity(message: JsonRecord, call: JsonRecord) {
  const messagePhone = isRecord(message["phoneNumber"]) ? message["phoneNumber"] : null;
  const callPhone = isRecord(call["phoneNumber"]) ? call["phoneNumber"] : null;

  const phoneNumberId =
    safeString(messagePhone?.["id"], 200) ??
    safeString(message["phoneNumberId"], 200) ??
    safeString(call["phoneNumberId"], 200) ??
    safeString(callPhone?.["id"], 200);

  const phoneNumber =
    e164(messagePhone?.["number"]) ??
    e164(messagePhone?.["twilioPhoneNumber"]) ??
    e164(callPhone?.["number"]) ??
    e164(callPhone?.["twilioPhoneNumber"]) ??
    e164(message["phoneNumber"]) ??
    e164(call["phoneNumber"]);

  return { phoneNumberId, phoneNumber };
}

function rejection(state: string | null) {
  switch (state) {
    case "exhausted":
      return "This business has used its included Febily receptionist minutes for this billing period. Please contact the business directly.";
    case "subscription_unavailable":
    case "subscription_ambiguous":
    case "billing_period_unavailable":
    case "plan_unrecognized":
      return "The Febily receptionist is temporarily unavailable because the business subscription could not be verified. Please contact the business directly.";
    case "assistant_not_ready":
      return "The Febily receptionist is still being set up. Please contact the business directly.";
    case "phone_not_linked":
      return "The Febily receptionist is not enabled for this phone number yet. Please contact the business directly.";
    default:
      return "The Febily receptionist could not safely start this call. Please contact the business directly.";
  }
}

export const Route = createFileRoute("/api/vapi/assistant-request")({
  server: {
    handlers: {
      POST: async ({ request }) => {
        // This endpoint runs before an inbound assistant is selected. Keep all
        // work bounded and never call Vapi's API from this 7-second hot path.
        if (!authorizeCalendarToolRequest(request)) {
          return json({ error: "Unauthorized Vapi assistant request." }, 401);
        }

        if (process.env["VAPI_LAUNCH_ENABLED"] !== "true") {
          return json({ error: "The Febily phone receptionist is not active yet. Please contact the business directly." });
        }

        const expectedOrgId = process.env["VAPI_ORG_ID"];
        if (!expectedOrgId) {
          return json({ error: "The Febily phone receptionist is temporarily unavailable. Please contact the business directly." }, 503);
        }

        let payload: unknown;
        try {
          payload = await request.json();
        } catch {
          return json({ error: "Invalid Vapi assistant request payload." }, 400);
        }

        if (!isRecord(payload) || !isRecord(payload["message"])) {
          return json({ error: "Missing Vapi assistant request message." }, 400);
        }

        const message = payload["message"];
        if (message["type"] !== "assistant-request") {
          return json({ error: "Unsupported Vapi server message." }, 400);
        }

        const call = isRecord(message["call"]) ? message["call"] : null;
        if (!call) {
          return json({ error: "The inbound call could not be verified." }, 403);
        }

        const callId = safeString(call["id"], 200);
        const callOrgId = safeString(call["orgId"], 200);
        const callType = safeString(call["type"], 80);

        if (
          !callId ||
          !callOrgId ||
          callOrgId !== expectedOrgId ||
          (callType && callType !== "inboundPhoneCall")
        ) {
          return json({ error: "The inbound call identity could not be verified." }, 403);
        }

        const { phoneNumberId, phoneNumber } = phoneIdentity(message, call);
        if (!phoneNumberId && !phoneNumber) {
          return json({ error: "The inbound phone number could not be identified. Please contact the business directly." }, 403);
        }

        try {
          const supabase = createServerSupabase();
          const { data: reservationResult, error: reservationError } = await supabase.rpc(
            "reserve_vapi_inbound_call_minutes",
            {
              p_vapi_phone_number_id: phoneNumberId,
              p_phone_number: phoneNumber,
              p_vapi_call_id: callId,
              p_starter_price_id: process.env["VITE_PADDLE_PRICE_STARTER"] ?? process.env["PADDLE_PRICE_STARTER"] ?? null,
              p_growth_price_id: process.env["VITE_PADDLE_PRICE_GROWTH"] ?? process.env["PADDLE_PRICE_GROWTH"] ?? null,
              p_premium_price_id: process.env["VITE_PADDLE_PRICE_PREMIUM"] ?? process.env["PADDLE_PRICE_PREMIUM"] ?? null,
            },
          );

          if (reservationError) {
            console.error("[vapi-assistant-request] Could not reserve inbound customer minutes", reservationError.message);
            return json({ error: rejection("reservation_error") }, 503);
          }

          const reservation = isRecord(reservationResult) ? reservationResult : null;
          const state = safeString(reservation?.["state"], 80);
          const assistantId = safeString(reservation?.["assistant_id"], 200);
          const reservationId = safeString(reservation?.["reservation_id"], 80);

          if (
            !reservation ||
            (state !== "reserved" && state !== "active") ||
            !assistantId ||
            !reservationId ||
            !/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(reservationId) ||
            reservation["max_duration_seconds"] !== 600
          ) {
            console.warn("[vapi-assistant-request] Inbound call refused before assistant start", {
              callId,
              state: state ?? "invalid_reservation_response",
            });
            return json({ error: rejection(state) });
          }

          // The reservation ID is server-generated. It is passed to the
          // assistant as a variable so assistant.started/end-of-call-report
          // can activate and settle the exact reservation against this call ID.
          return json({
            assistantId,
            assistantOverrides: {
              variableValues: {
                febilyUsageReservationId: reservationId,
              },
            },
          });
        } catch (error) {
          console.error(
            "[vapi-assistant-request] Could not prepare the inbound assistant",
            error instanceof Error ? error.message : "Unknown error",
          );
          return json({ error: rejection("internal_error") }, 503);
        }
      },
    },
  },
});
