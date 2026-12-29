import { createFileRoute } from "@tanstack/react-router";
import { isNetlifyExternalCallbackAllowed } from "@/lib/deployment-environment";
import { createServerSupabase } from "@/lib/google-calendar-server";
import { handleVapiAssistantRequest } from "@/lib/vapi-inbound-phone";
import { readRequestTextLimited, RequestBodyTooLargeError } from "@/lib/request-body";
import { endUnmeteredVapiCall } from "@/lib/vapi-call-control";
import {
  authorizeCalendarToolRequest,
  fetchVapiAssistant,
  fetchVapiCall,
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

async function stopAssistantWithoutReservation(
  callId: string,
  assistantId: string,
  reason: string,
) {
  try {
    // assistant.started is informational: returning HTTP 4xx does not stop the
    // live call. Use Vapi's provider-issued control URL to speak a short
    // refusal and end the call when no valid minute reservation exists.
    await endUnmeteredVapiCall(
      callId,
      assistantId,
      "This receptionist could not verify the minutes reservation for your call. Please contact the business directly. Goodbye.",
    );
    return json({ received: true, reservation: "rejected", callEnded: true });
  } catch (error) {
    console.error("[vapi-usage] Could not stop an unmetered assistant call", {
      callId,
      reason,
      error: error instanceof Error ? error.message : "Unknown error",
    });
    // The server event is configured for backoff retries. A 5xx gives the
    // control action another opportunity without acknowledging a live call
    // that has no verified reservation.
    return json({ error: "The voice-minute reservation could not be verified and the call could not yet be stopped." }, 503);
  }
}

function parseIsoDate(value: unknown): Date | null {
  if (typeof value !== "string" || value.length > 80) return null;
  const parsed = new Date(value);
  return Number.isFinite(parsed.getTime()) ? parsed : null;
}

function getReservationId(call: JsonRecord, artifact?: unknown): string | null {
  const overrides = isRecord(call["assistantOverrides"])
    ? call["assistantOverrides"]
    : null;
  const values = overrides && isRecord(overrides["variableValues"])
    ? overrides["variableValues"]
    : null;
  const artifactValues = isRecord(artifact) && isRecord(artifact["variableValues"])
    ? artifact["variableValues"]
    : null;
  const reservationId = values?.["febilyUsageReservationId"] ??
    artifactValues?.["febilyUsageReservationId"];

  return typeof reservationId === "string" &&
    /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(reservationId)
    ? reservationId
    : null;
}

function configuredFebilyPrice(priceId: string | null): boolean {
  if (!priceId) return false;
  const configuredPrices = [
    process.env["VITE_PADDLE_PRICE_STARTER"] ?? process.env["PADDLE_PRICE_STARTER"],
    process.env["VITE_PADDLE_PRICE_GROWTH"] ?? process.env["PADDLE_PRICE_GROWTH"],
    process.env["VITE_PADDLE_PRICE_PREMIUM"] ?? process.env["PADDLE_PRICE_PREMIUM"],
  ].filter((value): value is string => Boolean(value));

  return configuredPrices.includes(priceId);
}

export const Route = createFileRoute("/api/vapi/usage")({
  server: {
    handlers: {
      POST: async ({ request }) => {
        if (!isNetlifyExternalCallbackAllowed(process.env, "VAPI_NETLIFY_CALLBACKS_ENABLED")) {
          return json({ error: "Vapi webhook delivery is not enabled for this Netlify deployment." }, 503);
        }
        if (!authorizeCalendarToolRequest(request)) {
          return json({ error: "Unauthorized Vapi usage report." }, 401);
        }

        let rawBody: string;
        try {
          // Vapi call artifacts can be larger than other webhook payloads, but
          // they must still have a hard bound so a signed request cannot exhaust
          // the server by streaming an unbounded transcript into memory.
          rawBody = await readRequestTextLimited(request, 2 * 1024 * 1024);
        } catch (error) {
          if (error instanceof RequestBodyTooLargeError) {
            return json({ error: "Vapi webhook payload is too large." }, 413);
          }
          return json({ error: "Could not read Vapi webhook payload." }, 400);
        }

        const boundedRequest = new Request(request.url, {
          method: "POST",
          headers: request.headers,
          body: rawBody,
        });

        // Assistant-level server URLs take precedence over phone-number server URLs.
        // Dispatch assistant-request here too so the same URL safely handles both
        // pre-call minute reservation and post-call usage settlement.
        const assistantRequestResponse = await handleVapiAssistantRequest(boundedRequest);
        if (assistantRequestResponse) return assistantRequestResponse;

        let payload: unknown;
        try {
          payload = JSON.parse(rawBody) as unknown;
        } catch {
          return json({ error: "Invalid Vapi usage report payload." }, 400);
        }

        if (!isRecord(payload) || !isRecord(payload["message"])) {
          return json({ error: "Missing Vapi usage report message." }, 400);
        }

        const message = payload["message"] as JsonRecord;
        const messageType = message["type"];
        if (messageType !== "end-of-call-report" && messageType !== "assistant.started") {
          return json({ received: true, ignored: true });
        }

        const call = isRecord(message["call"]) ? message["call"] : null;
        if (!call) return json({ error: "Missing Vapi call context." }, 400);

        const callId = typeof call["id"] === "string" ? call["id"].trim() : "";
        const callAssistantId = typeof call["assistantId"] === "string"
          ? call["assistantId"].trim()
          : "";
        const reportedAssistant = isRecord(message["assistant"]) ? message["assistant"] : null;
        const messageAssistantId = typeof reportedAssistant?.["id"] === "string"
          ? reportedAssistant["id"].trim()
          : "";
        const assistantIdFromWebhook = callAssistantId || messageAssistantId;
        const callOrgId = typeof call["orgId"] === "string"
          ? call["orgId"].trim()
          : "";
        const messageOrgId = typeof reportedAssistant?.["orgId"] === "string"
          ? reportedAssistant["orgId"].trim()
          : "";
        const expectedOrgId = process.env["VAPI_ORG_ID"];

        if (
          !callId ||
          callId.length > 200 ||
          !expectedOrgId ||
          (callOrgId && callOrgId !== expectedOrgId) ||
          (messageOrgId && messageOrgId !== expectedOrgId) ||
          (callAssistantId && messageAssistantId && callAssistantId !== messageAssistantId)
        ) {
          return json({ error: "Vapi call identity could not be verified." }, 403);
        }

        let verifiedAssistantId = assistantIdFromWebhook;

        try {
          // End-of-call reports may contain an abbreviated call object. Prefer
          // the assistant in the authenticated message, then fetch the full
          // call from Vapi only if neither webhook object includes its ID.
          let assistantId = verifiedAssistantId;
          let resolvedCall = call;
          if (
            !callOrgId && !messageOrgId ||
            !assistantId ||
            typeof call["type"] !== "string" ||
            !call["type"].trim()
          ) {
            // When the webhook omits organization context, verify the call
            // itself with Vapi rather than trusting an assistant ID supplied
            // in an abbreviated payload. If an assistant ID was supplied, it
            // must match the authoritative call record exactly.
            const verifiedCall = await fetchVapiCall(callId);
            if (assistantId && assistantId !== verifiedCall.assistantId) {
              return json({ error: "Vapi call assistant identity could not be verified." }, 403);
            }
            assistantId = verifiedCall.assistantId;
            verifiedAssistantId = assistantId;
            // Keep event-level timestamps and cost as the billing source of
            // truth below; the Vapi call lookup supplies missing identity.
            resolvedCall = { ...call, ...verifiedCall.call };
          }

          if (!assistantId) {
            return json({ error: "Vapi call assistant identity could not be verified." }, 403);
          }
          verifiedAssistantId = assistantId;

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
            console.error("[vapi-usage] Assistant has no unique active Febily business", {
              callId,
              assistantId,
              businessCount: businesses?.length ?? 0,
            });
            if (messageType === "assistant.started") {
              return await stopAssistantWithoutReservation(
                callId,
                assistantId,
                "assistant_business_mapping_missing",
              );
            }
            return json({ error: "Vapi assistant is not linked to one active Febily business." }, 403);
          }

          const business = businesses[0] as {
            id: string;
            owner_id: string;
            vapi_assistant_id: string;
            vapi_provisioning_status: string;
          };

          let reservationId = getReservationId(resolvedCall, message["artifact"]);
          if (!reservationId) {
            // Inbound phone calls reserve minutes during assistant-request,
            // before Vapi selects the assistant. Browser calls carry the
            // reservation in variableValues. Resolve either flow by the
            // verified Vapi call ID when the event omits those variables.
            const { data: existingReservation, error: reservationLookupError } = await supabase
              .from("vapi_call_reservations")
              .select("id")
              .eq("vapi_call_id", callId)
              .maybeSingle();
            if (reservationLookupError) throw reservationLookupError;
            if (typeof existingReservation?.id === "string") {
              reservationId = existingReservation.id;
            }
          }

          let reservationRecord: {
            id: string;
            business_id: string;
            subscription_id: string;
            billing_period_start: string;
            billing_period_end: string;
          } | null = null;

          if (reservationId) {
            const { data: savedReservation, error: reservationError } = await supabase
              .from("vapi_call_reservations")
              .select("id,business_id,subscription_id,vapi_call_id,billing_period_start,billing_period_end")
              .eq("id", reservationId)
              .maybeSingle();

            if (reservationError) throw reservationError;
            if (!savedReservation || savedReservation.business_id !== business.id) {
              console.error("[vapi-usage] Reservation does not belong to the verified assistant business", {
                callId,
                businessId,
              });
              if (messageType === "assistant.started") {
                return await stopAssistantWithoutReservation(
                  callId,
                  assistantId,
                  "reservation_missing_or_wrong_business",
                );
              }
              return json({ error: "The voice-minute reservation does not belong to this business." }, 403);
            }
            if (savedReservation.vapi_call_id && savedReservation.vapi_call_id !== callId) {
              console.error("[vapi-usage] Reservation is already bound to a different Vapi call", {
                callId,
                reservationCallId: savedReservation.vapi_call_id,
                businessId,
              });
              if (messageType === "assistant.started") {
                return await stopAssistantWithoutReservation(
                  callId,
                  assistantId,
                  "reservation_bound_to_different_call",
                );
              }
              return json({ error: "The voice-minute reservation is already bound to a different call." }, 403);
            }

            reservationRecord = savedReservation;
          }

          if (messageType === "assistant.started") {
            // The authenticated server event binds the pre-call reservation
            // to the Vapi call ID and extends its expiry through the call.
            // Both browser sessions and inbound phone calls must already have
            // a server-issued reservation before the assistant can run.
            if (!reservationId) {
              console.warn("[vapi-usage] Assistant started without a minute reservation", {
                callId,
                businessId,
              });
              return await stopAssistantWithoutReservation(
                callId,
                assistantId,
                "reservation_missing",
              );
            }

            const { data: activated, error: activateError } = await supabase.rpc(
              "activate_vapi_call_reservation",
              {
                p_reservation_id: reservationId,
                p_vapi_call_id: callId,
              },
            );
            if (activateError) {
              console.error("[vapi-usage] Reservation activation RPC failed", {
                callId,
                businessId,
                error: activateError.message,
              });
              return await stopAssistantWithoutReservation(
                callId,
                assistantId,
                "reservation_activation_failed",
              );
            }
            if (activated !== true) {
              console.error("[vapi-usage] Could not activate the reserved minutes", {
                callId,
                businessId,
              });
              return await stopAssistantWithoutReservation(
                callId,
                assistantId,
                "reservation_activation_rejected"
              );
            }

            return json({ received: true, reservation: "active" });
          }

          // Vapi's end-of-call-report fields are the event-level source of
          // truth. Its embedded call object may be abbreviated or stale; only
          // fall back to the authoritative full call when an event timestamp
          // is absent.
          const startedAt = parseIsoDate(message["startedAt"] ?? resolvedCall["startedAt"]);
          const endedAt = parseIsoDate(message["endedAt"] ?? resolvedCall["endedAt"]);
          if (!startedAt || !endedAt || endedAt <= startedAt) {
            return json({ error: "Vapi call start/end timestamps are missing or invalid." }, 400);
          }

          const durationSeconds = Math.ceil((endedAt.getTime() - startedAt.getTime()) / 1000);
          if (!Number.isSafeInteger(durationSeconds) || durationSeconds > 12 * 60 * 60) {
            return json({ error: "Vapi call duration is outside the supported range." }, 400);
          }

          // Prefer the billing-period snapshot captured by the reservation.
          // A call can end just after renewal, when subscriptions.current_period_*
          // already points to the next period; the reservation is the authoritative
          // period selected before the call started.
          let subscription: {
            id: string;
            price_id: string | null;
            current_period_start: string;
            current_period_end: string;
          };

          if (reservationRecord) {
            const periodStart = parseIsoDate(reservationRecord.billing_period_start);
            const periodEnd = parseIsoDate(reservationRecord.billing_period_end);
            if (
              !periodStart ||
              !periodEnd ||
              startedAt < periodStart ||
              startedAt >= periodEnd ||
              periodEnd <= periodStart
            ) {
              return json({ error: "The call start time does not match its reserved billing period." }, 409);
            }

            const { data: savedSubscription, error: savedSubscriptionError } = await supabase
              .from("subscriptions")
              .select("id,price_id,business_id")
              .eq("id", reservationRecord.subscription_id)
              .eq("business_id", business.id)
              .maybeSingle();

            if (savedSubscriptionError) throw savedSubscriptionError;
            if (!savedSubscription || !configuredFebilyPrice(savedSubscription.price_id)) {
              console.error("[vapi-usage] Reservation subscription is missing or has an unrecognized plan", {
                callId,
                businessId,
              });
              return json({ error: "The customer's Febily plan could not be identified." }, 409);
            }

            subscription = {
              id: savedSubscription.id,
              price_id: savedSubscription.price_id,
              current_period_start: reservationRecord.billing_period_start,
              current_period_end: reservationRecord.billing_period_end,
            };
          } else {
            // Compatibility path for a completed historical call without a
            // reservation. New metered sessions should always have one.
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

            subscription = subscriptions[0] as {
              id: string;
              price_id: string | null;
              current_period_start: string;
              current_period_end: string;
            };
            if (!configuredFebilyPrice(subscription.price_id)) {
              console.error("[vapi-usage] Call subscription price is not a configured Febily plan", {
                callId,
                businessId,
              });
              return json({ error: "The customer's Febily plan could not be identified." }, 409);
            }
          }

          const startedAtIso = startedAt.toISOString();
          const rawCost = message["cost"] ?? resolvedCall["cost"];
          const providerCostUsd = typeof rawCost === "number" && Number.isFinite(rawCost) && rawCost >= 0
            ? rawCost
            : null;
          const callType = typeof resolvedCall["type"] === "string"
            ? resolvedCall["type"].slice(0, 60)
            : null;

          const { data: settlement, error: settlementError } = await supabase.rpc(
            "record_vapi_call_usage_and_settle",
            {
              p_reservation_id: reservationId,
              p_vapi_call_id: callId,
              p_business_id: business.id,
              p_subscription_id: subscription.id,
              p_billing_period_start: subscription.current_period_start,
              p_billing_period_end: subscription.current_period_end,
              p_started_at: startedAtIso,
              p_ended_at: endedAt.toISOString(),
              p_duration_seconds: durationSeconds,
              p_provider_cost_usd: providerCostUsd,
              p_call_type: callType,
            },
          );

          if (settlementError) throw settlementError;
          if (
            !isRecord(settlement) ||
            (settlement["state"] !== "recorded" && settlement["state"] !== "duplicate")
          ) {
            console.error("[vapi-usage] Atomic call usage settlement was rejected", {
              callId,
              businessId,
              state: isRecord(settlement) ? settlement["state"] : "invalid_response",
            });
            return json({ error: "The call usage or its minute reservation could not be settled." }, 409);
          }

          return json({
            received: true,
            recorded: settlement["state"] === "recorded",
            duplicate: settlement["state"] === "duplicate",
            reservationSettled: settlement["reservation_settled"] === true,
            durationSeconds,
          });
        } catch (error) {
          const errorMessage = error instanceof Error
            ? error.message
            : isRecord(error) && typeof error["message"] === "string"
              ? error["message"]
              : "";

          // Migration 005 raises this exact error when an existing Vapi call ID
          // is replayed with conflicting billing or usage details. This is a
          // terminal identity conflict, not a transient provider/database fault:
          // return 409 so Vapi's configured retry policy does not retry it.
          if (
            errorMessage ===
            "Vapi call ID is already recorded for a different business or billing period"
          ) {
            console.warn("[vapi-usage] Rejected conflicting duplicate call report", {
              callId: typeof message["call"] === "object" && message["call"] !== null &&
                typeof (message["call"] as JsonRecord)["id"] === "string"
                ? (message["call"] as JsonRecord)["id"]
                : null,
            });
            return json({ error: "This Vapi call ID already has a different recorded usage report." }, 409);
          }

          if (messageType === "assistant.started" && verifiedAssistantId) {
            console.error("[vapi-usage] Assistant start failed before reservation activation; stopping call", {
              callId,
              assistantId: verifiedAssistantId,
              error: errorMessage || "Unknown error",
            });
            return await stopAssistantWithoutReservation(
              callId,
              verifiedAssistantId,
              "assistant_started_handler_failure",
            );
          }

          console.error(
            "[vapi-usage] Could not record end-of-call report",
            errorMessage || "Unknown error",
          );
          return json({ error: "Vapi usage report could not be recorded." }, 500);
        }
      },
    },
  },
});
