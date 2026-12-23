import { createServerSupabase, type ServerSupabase } from "./google-calendar-server.ts";
import { userHasCurrentLegalAcceptance } from "./legal-acceptance-server.ts";
import { resolveVapiPhoneIdentity } from "./vapi-inbound-phone-identity.ts";
import { isVapiPhoneLaunchEnabled } from "./vapi-phone-launch.ts";
import { getDeploymentEnvironment } from "./deployment-environment.ts";
import { hasFebilyRuntimeAssistantConfig } from "./vapi-assistant-prompt.ts";

type JsonRecord = Record<string, unknown>;

function isRecord(value: unknown): value is JsonRecord {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function safeString(value: unknown, maxLength = 200): string | null {
  if (typeof value !== "string") return null;
  const trimmed = value.trim();
  return trimmed.length > 0 && trimmed.length <= maxLength ? trimmed : null;
}


/**
 * Fetch the authoritative assistant using the server key. Kept in this module
 * so the inbound dispatcher and direct Node regression tests do not need to
 * load the browser/calendar-tools module or its Vite aliases.
 */
export async function fetchVapiAssistant(assistantId: string, timeoutMs = 8_000) {
  const privateKey = process.env["VAPI_PRIVATE_KEY"];
  const orgId = process.env["VAPI_ORG_ID"];
  if (!privateKey || !orgId) throw new Error("Vapi server configuration is incomplete.");

  const response = await fetch(
    "https://api.vapi.ai/assistant/" + encodeURIComponent(assistantId),
    {
      headers: { authorization: "Bearer " + privateKey },
      signal: AbortSignal.timeout(Math.max(1_000, Math.min(timeoutMs, 8_000))),
    },
  );
  if (!response.ok) throw new Error("Could not verify the Vapi assistant.");
  const assistantValue = await response.json() as unknown;
  if (!isRecord(assistantValue) || assistantValue.id !== assistantId || assistantValue.orgId !== orgId) {
    throw new Error("The Vapi assistant organization check failed.");
  }
  const metadata = isRecord(assistantValue.metadata) ? assistantValue.metadata : {};
  const businessId = safeString(metadata["febilyBusinessId"], 80);
  if (!businessId) throw new Error("The Vapi assistant is not linked to a Febily business.");
  return { assistant: assistantValue, businessId };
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

function configuredPrice(name: "STARTER" | "GROWTH" | "PREMIUM", env: Record<string, string | undefined>) {
  return env["VITE_PADDLE_PRICE_" + name] ??
    env["PADDLE_PRICE_" + name] ??
    null;
}

type InboundRpcResult = { data: unknown; error: { message: string } | null };
type InboundSupabaseClient = {
  rpc(name: string, args: Record<string, unknown>): {
    abortSignal(signal: AbortSignal): PromiseLike<InboundRpcResult>;
  };
};
type InboundAssistantRequestDependencies = {
  createSupabase?: () => unknown;
  hasLegalAcceptance?: (identity: { phoneNumberId: string; phoneNumber: string }) => Promise<boolean>;
  env?: Record<string, string | undefined>;
  fetchAssistant?: (assistantId: string, timeoutMs?: number) => Promise<{
    assistant: unknown;
    businessId: string;
  }>;
};

/**
 * Dispatch only Vapi assistant-request messages. The request is cloned so the
 * shared /api/vapi/usage route can continue reading the original body for
 * assistant.started and end-of-call-report events.
 *
 * Vapi may route server messages to the assistant-level URL before the
 * phone-number URL. Both URLs therefore point to the same dispatcher endpoint.
 */
export async function handleVapiAssistantRequest(request: Request, dependencies: InboundAssistantRequestDependencies = {}): Promise<Response | null> {
  const env = dependencies.env ?? process.env;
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

  // Preview uses its existing launch switch. Production inbound dispatch
  // requires an additional explicit opt-in after PSTN proof and go-live approval.
  if (
    !isVapiPhoneLaunchEnabled(
      getDeploymentEnvironment(env["VERCEL_ENV"], env["APP_DEPLOYMENT_ENV"]),
      env["VAPI_PHONE_LAUNCH_ENABLED"],
      env["VAPI_PRODUCTION_PHONE_LAUNCH_ENABLED"],
    )
  ) {
    return spokenError("This Febily phone receptionist is not active yet. Please contact the business directly.");
  }

  const call = isRecord(message["call"]) ? message["call"] : null;
  if (!call) {
    return spokenError("We cannot verify this business phone call. Please contact the business directly.");
  }

  const callId = safeString(call["id"], 200);
  const callOrgId = safeString(call["orgId"], 200);
  const expectedOrgId = safeString(env["VAPI_ORG_ID"], 200);
  if (
    !callId ||
    !callOrgId ||
    !expectedOrgId ||
    callOrgId !== expectedOrgId ||
    call["type"] !== "inboundPhoneCall"
  ) {
    return spokenError("We cannot verify this business phone call. Please contact the business directly.");
  }

  const identity = resolveVapiPhoneIdentity(payload, message, call);
  if (!identity.ok) {
    return spokenError("This phone number is not configured for a Febily receptionist. Please contact the business directly.");
  }

  let cleanupInboundReservation: (() => Promise<void>) | null = null;

  try {
    const supabase = (dependencies.createSupabase?.() ?? createServerSupabase()) as InboundSupabaseClient;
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

    // An already-provisioned phone must not keep processing caller audio after
    // the business owner is required to re-accept a current Terms/Privacy pair.
    // The mapping is resolved server-side from the verified number; never use a
    // business or owner ID supplied in the Vapi webhook body.
    const legalAcceptance = dependencies.hasLegalAcceptance
      ? await dependencies.hasLegalAcceptance(identity)
      : await (async () => {
          const serviceSupabase = supabase as unknown as ServerSupabase;
          const { data: phone, error: phoneError } = await serviceSupabase
            .from("business_vapi_phone_numbers")
            .select("business_id")
            .eq("vapi_phone_number_id", identity.phoneNumberId)
            .eq("phone_number", identity.phoneNumber)
            .eq("status", "active")
            .maybeSingle();
          if (phoneError || !phone?.business_id) {
            if (phoneError) throw phoneError;
            return false;
          }
          const { data: business, error: businessError } = await serviceSupabase
            .from("businesses")
            .select("owner_id")
            .eq("id", phone.business_id)
            .maybeSingle();
          if (businessError || !business?.owner_id) {
            if (businessError) throw businessError;
            return false;
          }
          return userHasCurrentLegalAcceptance(serviceSupabase, business.owner_id);
        })();

    if (!legalAcceptance) {
      return spokenError("This business's receptionist is waiting for the business owner to review updated service policies. Please contact the business directly.");
    }

    const { data: reservation, error: reservationError } = await supabase.rpc(
      "reserve_vapi_inbound_call_minutes",
      {
        p_vapi_phone_number_id: identity.phoneNumberId,
        p_phone_number: identity.phoneNumber,
        p_vapi_call_id: callId,
        p_starter_price_id: configuredPrice("STARTER", env),
        p_growth_price_id: configuredPrice("GROWTH", env),
        p_premium_price_id: configuredPrice("PREMIUM", env),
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
    const businessId = safeString(result?.["business_id"], 80);
    const reservationId = safeString(result?.["reservation_id"], 80);
    const state = result?.["state"];
    const maxDurationSeconds = Number(result?.["max_duration_seconds"]);

    if (
      !result ||
      (state !== "reserved" && state !== "active") ||
      !assistantId ||
      !businessId ||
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

    // A Vapi dashboard edit can bypass Febily's provisioning and profile-sync
    // checks. Re-read the authoritative business and assistant before allowing
    // Vapi to select it. Any failure falls through the catch block, which
    // releases only the still-reserved row for this exact call ID.
    const serviceSupabase = supabase as unknown as ServerSupabase;
    const { data: business, error: businessLookupError } = await serviceSupabase
      .from("businesses")
      .select("id,business_name,vapi_assistant_id,vapi_provisioning_status")
      .eq("id", businessId)
      .eq("vapi_assistant_id", assistantId)
      .eq("vapi_provisioning_status", "provisioned")
      .maybeSingle();
    if (
      businessLookupError ||
      !business ||
      typeof business.business_name !== "string" ||
      !business.business_name.trim()
    ) {
      throw new Error("The inbound assistant business mapping could not be verified.");
    }

    const fetchAssistant = dependencies.fetchAssistant ?? fetchVapiAssistant;
    const liveAssistant = await fetchAssistant(assistantId, 4_500);
    if (
      liveAssistant.businessId !== businessId ||
      !hasFebilyRuntimeAssistantConfig(liveAssistant.assistant, {
        assistantId,
        orgId: expectedOrgId,
        businessId,
        businessName: business.business_name,
      })
    ) {
      throw new Error("The inbound assistant runtime configuration does not match Febily's required settings.");
    }

    // Every Febily business assistant is provisioned and profile-synced
    // with a saved maxDurationSeconds of exactly 600, and the inbound SQL RPC
    // reserves exactly 600 seconds. Do not send maxDurationSeconds in
    // assistantOverrides: it is not a documented per-call override field.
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
