import { createServerSupabase } from "@/lib/google-calendar-server";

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
 * Dispatch only Vapi assistant-request messages. The request is cloned so the
 * shared /api/vapi/usage route can continue reading the original body for
 * assistant.started and end-of-call-report events.
 *
 * Vapi may route server messages to the assistant-level URL before the
 * phone-number URL. Both URLs therefore point to the same dispatcher endpoint.
 */
export async function handleVapiAssistantRequest(request: Request): Promise<Response | null> {
  let payload: unknown;
  try {
    payload = await request.clone().json();
  } catch {
    return json({ error: "Invalid Vapi assistant request payload." }, 400);
  }

  if (!isRecord(payload) || !isRecord(payload["message"])) {
    return json({ error: "Missing Vapi assistant request message." }, 400);
  }

  const message = payload["message"];
  if (message["type"] !== "assistant-request") return null;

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

  let cleanupInboundReservation: (() => Promise<void>) | null = null;

  try {
    const supabase = createServerSupabase();
    // assistant-request is not retried by Vapi. If this handler cannot return
    // a valid assistant response after a reservation may have been committed,
    // release only a still-unstarted reservation for this exact server call ID.
    // Active/recorded reservations are never released by this cleanup path.
    cleanupInboundReservation = async () => {
      const { error } = await supabase.rpc(
        "release_vapi_inbound_call_reservation",
        { p_vapi_call_id: callId },
      ).abortSignal(AbortSignal.timeout(900));
      if (error) throw error;
    };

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
    ).abortSignal(AbortSignal.timeout(5500));

    if (reservationError) {
      // The reservation request may have completed server-side even if its
      // response timed out or was interrupted. Best-effort cleanup is keyed by
      // Vapi's call ID and only changes a reservation that is still "reserved".
      try {
        await cleanupInboundReservation();
      } catch (cleanupError) {
        console.error(
          "[vapi-assistant-request] Could not release an ambiguous reservation",
          cleanupError instanceof Error ? cleanupError.message : "Unknown error",
        );
      }
      cleanupInboundReservation = null;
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
      maxDurationSeconds !== 600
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
      if (state === "reserved") {
        try {
          await cleanupInboundReservation();
        } catch (cleanupError) {
          console.error(
            "[vapi-assistant-request] Could not release an invalid reservation response",
            cleanupError instanceof Error ? cleanupError.message : "Unknown error",
          );
        }
      }
      cleanupInboundReservation = null;
      console.warn("[vapi-assistant-request] Inbound call denied", { state });
      return spokenError(errorMessage);
    }

    // Every Febily business assistant is provisioned and profile-synced
    // with a saved maxDurationSeconds of exactly 600, and the inbound SQL RPC
    // reserves exactly 600 seconds. Do not send maxDurationSeconds in
    // assistantOverrides: it is not a documented per-call override field.
    // The phone-number connection flow and profile sync verify the saved cap.
    const response = json({ assistantId });
    // Keep the reservation once a valid assistant response is ready for Vapi.
    // The authenticated assistant.started and end-of-call-report messages then
    // own its activation and settlement lifecycle.
    cleanupInboundReservation = null;
    return response;
  } catch (error) {
    if (cleanupInboundReservation) {
      try {
        await cleanupInboundReservation();
      } catch (cleanupError) {
        console.error(
          "[vapi-assistant-request] Reservation cleanup failed",
          cleanupError instanceof Error ? cleanupError.message : "Unknown error",
        );
      }
    }
    console.error(
      "[vapi-assistant-request] Could not reserve inbound minutes",
      error instanceof Error ? error.message : "Unknown error",
    );
    return spokenError("This business's receptionist is temporarily unavailable. Please contact the business directly.");
  }
}
