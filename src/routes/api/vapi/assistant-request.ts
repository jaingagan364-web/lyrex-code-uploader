import { createFileRoute } from "@tanstack/react-router";
import { createServerSupabase } from "@/lib/google-calendar-server";
import { authorizeCalendarToolRequest } from "@/lib/vapi-calendar-tools";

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

function spokenError(message: string) {
  // Vapi expects a JSON { error } response for a refused assistant-request.
  // Returning 200 makes the error speakable instead of a generic HTTP failure.
  return json({ error: message });
}

function phoneIdentity(payload: JsonRecord, message: JsonRecord, call: JsonRecord) {
  const topLevelPhone = isRecord(payload["phoneNumber"]) ? payload["phoneNumber"] : null;
  const messagePhone = isRecord(message["phoneNumber"]) ? message["phoneNumber"] : null;
  const callPhone = isRecord(call["phoneNumber"]) ? call["phoneNumber"] : null;

  const ids = [
    safeString(call["phoneNumberId"], 200),
    safeString(callPhone?.["id"], 200),
    safeString(messagePhone?.["id"], 200),
    safeString(topLevelPhone?.["id"], 200),
  ].filter((value): value is string => Boolean(value));

  const uniqueIds = [...new Set(ids)];
  if (uniqueIds.length > 1) return { ok: false as const };

  const numbers = [
    safeString(callPhone?.["number"], 40),
    safeString(messagePhone?.["number"], 40),
    safeString(topLevelPhone?.["number"], 40),
  ].filter((value): value is string => Boolean(value));

  const uniqueNumbers = [...new Set(numbers)];
  if (uniqueNumbers.length > 1) return { ok: false as const };

  const phoneNumberId = uniqueIds[0] ?? null;
  const phoneNumber = uniqueNumbers[0] ?? null;
  if (!phoneNumberId && !phoneNumber) return { ok: false as const };

  return { ok: true as const, phoneNumberId, phoneNumber };
}

function configuredPrice(name: "STARTER" | "GROWTH" | "PREMIUM") {
  return process.env["VITE_PADDLE_PRICE_" + name] ??
    process.env["PADDLE_PRICE_" + name] ??
    null;
}

/**
 * Vapi calls this before selecting an assistant for an inbound phone call.
 * The database RPC resolves the phone-number-to-business mapping and reserves
 * 10 included minutes under the subscription row lock. No assistant is returned
 * unless the phone mapping, subscription, plan, and remaining allowance all pass.
 */
export const Route = createFileRoute("/api/vapi/assistant-request")({
  server: {
    handlers: {
      POST: async ({ request }) => {
        if (!authorizeCalendarToolRequest(request)) {
          return json({ error: "Unauthorized Vapi assistant request." }, 401);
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
          return new Response(null, {
            status: 204,
            headers: { "cache-control": "no-store" },
          });
        }

        // This route is deliberately Preview-only. Production phone routing
        // remains disabled until the full phone activation and support process
        // has been explicitly reviewed.
        if (
          process.env["VERCEL_ENV"] !== "preview" ||
          process.env["VAPI_PHONE_LAUNCH_ENABLED"] !== "true"
        ) {
          return spokenError("This Febily phone receptionist is not active yet. Please contact the business directly.");
        }

        const call = isRecord(message["call"]) ? message["call"] : null;
        if (!call) {
          return spokenError("We cannot verify this business phone call. Please contact the business directly.");
        }

        const callId = safeString(call["id"], 200);
        const callOrgId = safeString(call["orgId"], 200);
        const expectedOrgId = safeString(process.env["VAPI_ORG_ID"], 200);
        if (
          !callId ||
          !callOrgId ||
          !expectedOrgId ||
          callOrgId !== expectedOrgId ||
          call["type"] !== "inboundPhoneCall"
        ) {
          return spokenError("We cannot verify this business phone call. Please contact the business directly.");
        }

        const identity = phoneIdentity(payload, message, call);
        if (!identity.ok) {
          return spokenError("This phone number is not configured for a Febily receptionist. Please contact the business directly.");
        }

        try {
          const supabase = createServerSupabase();
          const { data: reservation, error: reservationError } = await supabase.rpc(
            "reserve_vapi_inbound_call_minutes",
            {
              p_vapi_phone_number_id: identity.phoneNumberId,
              p_phone_number: identity.phoneNumber,
              p_vapi_call_id: callId,
              p_starter_price_id: configuredPrice("STARTER"),
              p_growth_price_id: configuredPrice("GROWTH"),
              p_premium_price_id: configuredPrice("PREMIUM"),
            },
          ).abortSignal(AbortSignal.timeout(6500));

          if (reservationError) {
            // Do not leak database details to the caller. The route fails
            // closed, and the server log retains the actionable error.
            console.error("[vapi-assistant-request] Minute reservation RPC failed", reservationError.message);
            return spokenError("This business's receptionist is temporarily unavailable. Please contact the business directly.");
          }

          const result = isRecord(reservation) ? reservation : null;
          const assistantId = safeString(result?.["assistant_id"], 200);
          const reservationId = safeString(result?.["reservation_id"], 80);
          const state = result?.["state"];
          const maxDurationSeconds = Number(result?.["max_duration_seconds"]);

          if (
            !result ||
            (state !== "reserved" && state !== "active") ||
            !assistantId ||
            !reservationId ||
            !/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(reservationId) ||
            !Number.isInteger(maxDurationSeconds) ||
            maxDurationSeconds < 10 ||
            maxDurationSeconds > 600
          ) {
            const messages: Record<string, string> = {
              phone_not_linked: "This phone number is not connected to an active Febily receptionist. Please contact the business directly.",
              assistant_not_ready: "This business's receptionist is still being configured. Please contact the business directly.",
              subscription_unavailable: "This business's receptionist is temporarily unavailable. Please contact the business directly.",
              subscription_ambiguous: "This business's receptionist is temporarily unavailable. Please contact the business directly.",
              billing_period_unavailable: "This business's receptionist is temporarily unavailable. Please contact the business directly.",
              plan_unrecognized: "This business's receptionist is temporarily unavailable. Please contact the business directly.",
              exhausted: "This business has used its included receptionist minutes for this billing period. Please contact the business directly.",
              call_id_conflict: "We could not verify this call. Please contact the business directly.",
              call_already_used: "We could not start this call. Please try again later or contact the business directly.",
            };
            const errorMessage = typeof state === "string"
              ? messages[state] ?? "This business's receptionist is temporarily unavailable. Please contact the business directly."
              : "This business's receptionist is temporarily unavailable. Please contact the business directly.";
            console.warn("[vapi-assistant-request] Inbound call denied", { state });
            return spokenError(errorMessage);
          }

          return json({
            assistantId,
            assistantOverrides: {
              maxDurationSeconds,
              variableValues: {
                febilyUsageReservationId: reservationId,
              },
            },
          });
        } catch (error) {
          console.error(
            "[vapi-assistant-request] Could not reserve inbound minutes",
            error instanceof Error ? error.message : "Unknown error",
          );
          return spokenError("This business's receptionist is temporarily unavailable. Please contact the business directly.");
        }
      },
    },
  },
});
