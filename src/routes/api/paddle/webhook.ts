import { createFileRoute } from "@tanstack/react-router";
import { createHmac, timingSafeEqual } from "crypto";
import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import { isValidPaddleEventId } from "@/lib/paddle-event-id";
import { resolvePaddlePlanPrice } from "@/lib/paddle-plan-price";
import { getPaddleTransactionOrderingBaseline } from "@/lib/paddle-transaction-order";
import { PADDLE_SUBSCRIPTION_EVENTS, PADDLE_TRANSACTION_EVENTS } from "@/lib/paddle-webhook-events";
import { readRequestTextLimited, RequestBodyTooLargeError } from "@/lib/request-body";

const SIGNATURE_TOLERANCE_SECONDS = 5 * 60;

type PaddleData = {
  id?: string;
  customer_id?: string | null;
  subscription_id?: string | null;
  transaction_id?: string | null;
  status?: string;
  custom_data?: Record<string, unknown> | null;
  current_billing_period?: { starts_at?: string | null; ends_at?: string | null } | null;
  items?: Array<{ status?: string; price?: { id?: string } | null; price_id?: string }> | null;
};

type PaddleEvent = {
  event_id?: string;
  event_type?: string;
  occurred_at?: string;
  data?: PaddleData;
};


const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

class PermanentWebhookError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "PermanentWebhookError";
  }
}

const json = (body: unknown, status = 200) =>
  Response.json(body, { status, headers: { "cache-control": "no-store" } });

function verifyPaddleSignature(
  signatureHeader: string | null,
  rawBody: string,
  secret: string,
): boolean {
  if (!signatureHeader) return false;

  let timestamp: string | undefined;
  const signatures: string[] = [];

  for (const part of signatureHeader.split(";")) {
    const separator = part.indexOf("=");
    if (separator < 0) continue;
    const key = part.slice(0, separator).trim();
    const value = part.slice(separator + 1).trim();

    if (key === "ts") timestamp = value;
    if (key === "h1" && value) signatures.push(value);
  }

  if (!timestamp || !/^\d+$/.test(timestamp) || signatures.length === 0) return false;

  const timestampSeconds = Number(timestamp);
  if (!Number.isSafeInteger(timestampSeconds)) return false;
  if (Math.abs(Math.floor(Date.now() / 1000) - timestampSeconds) > SIGNATURE_TOLERANCE_SECONDS) {
    return false;
  }

  const expected = createHmac("sha256", secret)
    .update(`${timestamp}:${rawBody}`)
    .digest();

  return signatures.some((signature) => {
    if (!/^[0-9a-f]{64}$/i.test(signature)) return false;
    const received = Buffer.from(signature, "hex");
    return received.length === expected.length && timingSafeEqual(expected, received);
  });
}

function extractUserId(data: PaddleData, signingSecret: string): string | null {
  const candidate = data.custom_data?.user_id;
  const signature = data.custom_data?.user_id_signature;

  if (
    typeof candidate !== "string" ||
    !UUID_RE.test(candidate) ||
    typeof signature !== "string" ||
    !/^[0-9a-f]{64}$/i.test(signature)
  ) {
    return null;
  }

  const expected = createHmac("sha256", signingSecret)
    .update(`febily:checkout-user:v1:${candidate}`)
    .digest();
  const received = Buffer.from(signature, "hex");

  return received.length === expected.length && timingSafeEqual(expected, received)
    ? candidate
    : null;
}

function createAdminClient(): SupabaseClient {
  const url = process.env["SUPABASE_URL"];
  const secretKey = process.env["SUPABASE_SECRET_KEY"];

  if (!url || !secretKey) {
    throw new Error("Supabase server configuration is missing");
  }

  return createClient(url, secretKey, {
    auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
  });
}

async function updateTransactionReference(
  supabase: SupabaseClient,
  data: PaddleData,
  signingSecret: string,
  eventOccurredAt: string,
  onlyWhenMissing = false,
): Promise<void> {
  if (!data.id || !data.subscription_id) return;

  const { data: existingRow, error: selectError } = await supabase
    .from("subscriptions")
    .select("id,user_id,business_id,paddle_transaction_id,paddle_transaction_event_occurred_at,updated_at")
    .eq("paddle_subscription_id", data.subscription_id)
    .maybeSingle();

  if (selectError) throw selectError;
  // A transaction event can arrive before the subscription row exists. In
  // that case its event is acknowledged, but subscription.created carries the
  // originating transaction_id and will attach it after the row is created.
  if (!existingRow) return;
  let existing = existingRow;
  // The creation event must never overwrite a transaction reference that a
  // later renewal/payment event has already stored.
  if (onlyWhenMissing && existing.paddle_transaction_id) return;

  // Rows that had a Paddle transaction reference before migration 010 have
  // no event-occurrence timestamp yet. Seed a conservative ordering baseline
  // from their existing updated_at before considering a new event. This keeps
  // a delayed pre-migration webhook from replacing the legacy reference.
  if (existing.paddle_transaction_id && !existing.paddle_transaction_event_occurred_at) {
    const baseline = getPaddleTransactionOrderingBaseline(existing);
    if (!baseline) {
      throw new Error("Legacy Paddle transaction reference has no usable ordering baseline; retry after reconciliation");
    }

    const { data: initialized, error: initializeError } = await supabase
      .from("subscriptions")
      .update({ paddle_transaction_event_occurred_at: baseline })
      .eq("id", existing.id)
      .eq("paddle_transaction_id", existing.paddle_transaction_id)
      .is("paddle_transaction_event_occurred_at", null)
      .select("paddle_transaction_event_occurred_at")
      .maybeSingle();

    if (initializeError) throw initializeError;
    if (initialized?.paddle_transaction_event_occurred_at) {
      existing = {
        ...existing,
        paddle_transaction_event_occurred_at: initialized.paddle_transaction_event_occurred_at,
      };
    } else {
      // Another webhook worker may have initialized or replaced the row.
      // Re-read it instead of making an ordering decision from stale values.
      const { data: latest, error: latestError } = await supabase
        .from("subscriptions")
        .select("id,user_id,business_id,paddle_transaction_id,paddle_transaction_event_occurred_at,updated_at")
        .eq("id", existing.id)
        .maybeSingle();
      if (latestError) throw latestError;
      if (!latest) throw new Error("Subscription disappeared while initializing transaction ordering; retry delivery");
      existing = latest;
      if (existing.paddle_transaction_id && !existing.paddle_transaction_event_occurred_at) {
        throw new Error("Could not initialize legacy Paddle transaction ordering; retry delivery");
      }
    }
  }

  const incomingUserId = extractUserId(data, signingSecret);
  if (existing.user_id && incomingUserId && existing.user_id !== incomingUserId) {
    throw new PermanentWebhookError("Transaction custom_data does not match subscription owner");
  }

  let resolvedUserId = existing.user_id ?? incomingUserId;

  // A subscription may already carry a business link even if its user_id
  // is missing. Never trust transaction custom_data to attach a different
  // owner to that existing business; validate both sides of the relationship
  // before writing any Paddle transaction/customer metadata.
  if (existing.business_id) {
    const { data: linkedBusiness, error: linkedBusinessError } = await supabase
      .from("businesses")
      .select("owner_id")
      .eq("id", existing.business_id)
      .maybeSingle();

    if (linkedBusinessError) throw linkedBusinessError;
    if (!linkedBusiness?.owner_id) {
      throw new PermanentWebhookError("Subscription is linked to a missing business");
    }
    if (resolvedUserId && linkedBusiness.owner_id !== resolvedUserId) {
      throw new PermanentWebhookError("Transaction custom_data does not match subscription business owner");
    }
    resolvedUserId = resolvedUserId ?? linkedBusiness.owner_id;
  }

  // A previously orphaned subscription must not receive transaction metadata
  // from an event with no verifiable owner. Existing verified user/business
  // links above are sufficient; otherwise the signed checkout identity is
  // required before this transaction can be attached.
  if (!resolvedUserId) {
    throw new PermanentWebhookError("Transaction event has no verified subscription owner");
  }

  const update: Record<string, unknown> = {
    paddle_transaction_id: data.id,
    paddle_transaction_event_occurred_at: eventOccurredAt,
    updated_at: new Date().toISOString(),
  };

  if (data.customer_id) update.paddle_customer_id = data.customer_id;
  if (!existing.user_id && resolvedUserId) update.user_id = resolvedUserId;

  if (!existing.business_id && resolvedUserId) {
    const { data: businesses, error } = await supabase
      .from("businesses")
      .select("id")
      .eq("owner_id", resolvedUserId)
      .limit(2);

    if (error) throw error;
    if (businesses?.length === 1) update.business_id = businesses[0].id;
  }

  // Compare-and-set the relationship we inspected. A subscription event
  // may update owner/business links concurrently after the read above; never
  // let this stale transaction handler overwrite that newer relationship.
  let updateQuery = supabase
    .from("subscriptions")
    .update(update)
    .eq("id", existing.id);

  updateQuery = existing.user_id
    ? updateQuery.eq("user_id", existing.user_id)
    : updateQuery.is("user_id", null);
  updateQuery = existing.business_id
    ? updateQuery.eq("business_id", existing.business_id)
    : updateQuery.is("business_id", null);
  // Paddle does not guarantee delivery order. Only move the stored transaction
  // reference forward by event occurrence time, never by webhook arrival time.
  updateQuery = existing.paddle_transaction_event_occurred_at
    ? updateQuery.lt("paddle_transaction_event_occurred_at", eventOccurredAt)
    : updateQuery.is("paddle_transaction_event_occurred_at", null);
  if (onlyWhenMissing) updateQuery = updateQuery.is("paddle_transaction_id", null);

  const { data: updated, error: updateError } = await updateQuery
    .select("id")
    .maybeSingle();

  if (updateError) throw updateError;
  if (!updated) {
    const { data: latest, error: latestError } = await supabase
      .from("subscriptions")
      .select("paddle_transaction_id,paddle_transaction_event_occurred_at")
      .eq("id", existing.id)
      .maybeSingle();
    if (latestError) throw latestError;

    // A concurrent event already stored the same or a newer transaction, or a
    // later transaction event won while this older creation/payment event ran.
    if (
      (onlyWhenMissing && latest?.paddle_transaction_id) ||
      (latest?.paddle_transaction_event_occurred_at &&
        Date.parse(latest.paddle_transaction_event_occurred_at) >= Date.parse(eventOccurredAt))
    ) {
      return;
    }

    // The row changed for another reason. Ask Paddle to retry against the fresh
    // relationship rather than silently dropping a potentially newer event.
    throw new Error("Subscription changed during transaction event processing; retry delivery");
  }
}

export const Route = createFileRoute("/api/paddle/webhook")({
  server: {
    handlers: {
      POST: async ({ request }) => {
        const webhookSecret = process.env["PADDLE_WEBHOOK_SECRET"];
        const identitySigningSecret = process.env["PADDLE_IDENTITY_SIGNING_SECRET"];
        if (!webhookSecret || !identitySigningSecret || identitySigningSecret.length < 32) {
          console.error("[paddle-webhook] Webhook or checkout identity signing configuration is missing");
          return json({ error: "Webhook not configured" }, 500);
        }

        let rawBody: string;
        try {
          // Paddle webhook bodies should be small. Bound memory use even when
          // Content-Length is missing or a caller streams a chunked payload.
          rawBody = await readRequestTextLimited(request, 1024 * 1024);
        } catch (error) {
          if (error instanceof RequestBodyTooLargeError) {
            return json({ error: "Webhook payload is too large." }, 413);
          }
          return json({ error: "Could not read request body" }, 400);
        }

        if (!verifyPaddleSignature(request.headers.get("paddle-signature"), rawBody, webhookSecret)) {
          console.warn("[paddle-webhook] Rejected: invalid signature or timestamp");
          return json({ error: "Invalid signature" }, 401);
        }

        let event: PaddleEvent;
        try {
          event = JSON.parse(rawBody) as PaddleEvent;
        } catch {
          return json({ error: "Invalid payload" }, 400);
        }

        const eventId = event.event_id;
        const eventType = event.event_type;
        const occurredAt = event.occurred_at ? new Date(event.occurred_at) : null;

        if (
          !isValidPaddleEventId(eventId, process.env["VERCEL_ENV"] === "preview") ||
          typeof eventType !== "string" ||
          !occurredAt ||
          Number.isNaN(occurredAt.getTime())
        ) {
          return json({ error: "Webhook event is missing a valid event_id, event_type, or occurred_at" }, 400);
        }

        let supabase: SupabaseClient;
        try {
          supabase = createAdminClient();
        } catch (error) {
          console.error("[paddle-webhook] Server configuration error", error);
          return json({ error: "Database not configured" }, 500);
        }

        const { data: claim, error: claimError } = await supabase.rpc("claim_paddle_webhook_event", {
          p_event_id: eventId,
          p_event_type: eventType,
          p_occurred_at: occurredAt.toISOString(),
        });

        if (claimError) {
          console.error("[paddle-webhook] Could not claim event", claimError);
          return json({ error: "Webhook event could not be claimed" }, 500);
        }

        if (claim === "processed") return json({ received: true, duplicate: true });
        if (claim !== "claimed") {
          // Do not acknowledge a concurrent in-flight event: Paddle should retry
          // if the original execution crashes before persisting completion.
          return json({ error: "Event is currently being processed" }, 503);
        }

        const { data: claimRecord, error: claimReadError } = await supabase
          .from("paddle_webhook_events")
          .select("received_at,processing_status")
          .eq("event_id", eventId)
          .maybeSingle();

        if (
          claimReadError ||
          !claimRecord ||
          claimRecord.processing_status !== "processing" ||
          typeof claimRecord.received_at !== "string"
        ) {
          console.error("[paddle-webhook] Could not verify event claim ownership", claimReadError);
          return json({ error: "Webhook event claim could not be verified" }, 503);
        }

        // received_at is refreshed atomically whenever the five-minute claim
        // lease is reclaimed. Every final status update compares this value,
        // preventing an older slow worker from overwriting the newer worker.
        const claimReceivedAt = claimRecord.received_at;
        const updateClaimIfOwned = async (values: Record<string, unknown>) => {
          const { data: updated, error } = await supabase
            .from("paddle_webhook_events")
            .update(values)
            .eq("event_id", eventId)
            .eq("received_at", claimReceivedAt)
            .eq("processing_status", "processing")
            .select("event_id")
            .maybeSingle();

          if (error) throw error;
          return Boolean(updated?.event_id);
        };

        try {
          const data = event.data ?? {};

          if (PADDLE_SUBSCRIPTION_EVENTS.has(eventType)) {
            if (!data.id || !data.status) {
              throw new Error("Subscription event is missing data.id or data.status");
            }

            const planPrice = resolvePaddlePlanPrice(
              data.status,
              data.items,
              [
                process.env["VITE_PADDLE_PRICE_STARTER"] ?? process.env["PADDLE_PRICE_STARTER"],
                process.env["VITE_PADDLE_PRICE_GROWTH"] ?? process.env["PADDLE_PRICE_GROWTH"],
                process.env["VITE_PADDLE_PRICE_PREMIUM"] ?? process.env["PADDLE_PRICE_PREMIUM"],
              ],
            );
            if (!planPrice.ok) {
              throw new PermanentWebhookError("Subscription does not contain one unambiguous configured Febily plan price: " + planPrice.reason);
            }

            const { data: result, error } = await supabase.rpc("apply_paddle_subscription_event", {
              p_paddle_subscription_id: data.id,
              p_user_id: extractUserId(data, identitySigningSecret),
              p_paddle_customer_id: data.customer_id ?? null,
              p_status: data.status,
              p_price_id: planPrice.priceId,
              p_current_period_start: data.current_billing_period?.starts_at ?? null,
              p_current_period_end: data.current_billing_period?.ends_at ?? null,
              p_event_occurred_at: occurredAt.toISOString(),
            });

            if (error) throw error;

            const outcome = result as { accepted?: boolean; reason?: string; stale?: boolean } | null;
            if (!outcome?.accepted) {
              const reason = outcome?.reason ?? "subscription_update_rejected";
              const quarantined = await updateClaimIfOwned({
                processing_status: "failed",
                last_error: reason,
              });
              if (!quarantined) {
                return json({ error: "Webhook event claim was reclaimed; retry delivery" }, 503);
              }

              console.error("[paddle-webhook] Subscription event quarantined", {
                event_id: eventId,
                event_type: eventType,
                reason,
              });
              // This is a data-integrity/ownership conflict, not a transient
              // network failure. Acknowledge it to stop blind retries; the
              // failed event remains available for operator review/replay.
              return json({ received: true, quarantined: true }, 200);
            }

            // Paddle includes the transaction that created a subscription in
            // subscription.created. Capture it here as well as from transaction
            // webhooks, because a transaction webhook may arrive before the
            // subscription row exists and be acknowledged without a write.
            if (
              eventType === "subscription.created" &&
              typeof data.transaction_id === "string" &&
              data.transaction_id.trim()
            ) {
              await updateTransactionReference(
                supabase,
                {
                  id: data.transaction_id,
                  subscription_id: data.id,
                  customer_id: data.customer_id,
                  custom_data: data.custom_data,
                },
                identitySigningSecret,
                occurredAt.toISOString(),
                true,
              );
            }

            // Status, plan, and both Paddle billing-period boundaries are saved
            // atomically by apply_paddle_subscription_event. Do not update
            // current_period_start in a second request: a failed second write
            // followed by a stale replay could permanently miss the renewal.
          } else if (PADDLE_TRANSACTION_EVENTS.has(eventType)) {
            await updateTransactionReference(supabase, data, identitySigningSecret, occurredAt.toISOString());
          }

          const completed = await updateClaimIfOwned({
            processing_status: "processed",
            processed_at: new Date().toISOString(),
            last_error: null,
          });

          if (!completed) {
            return json({ error: "Webhook event claim was reclaimed; retry delivery" }, 503);
          }

          return json({ received: true, processed: true });
        } catch (error) {
          const message = error instanceof Error ? error.message : "Unknown webhook processing error";
          console.error("[paddle-webhook] Event processing failed", {
            event_id: eventId,
            event_type: eventType,
            error: message,
          });

          let markedFailed = false;
          try {
            markedFailed = await updateClaimIfOwned({
              processing_status: "failed",
              last_error: message.slice(0, 1000),
            });
          } catch (ledgerError) {
            console.error("[paddle-webhook] Could not finalize failed event claim", {
              event_id: eventId,
              error: ledgerError instanceof Error ? ledgerError.message : "Unknown error",
            });
          }

          if (!markedFailed) {
            const { data: latestEvent, error: latestEventError } = await supabase
              .from("paddle_webhook_events")
              .select("processing_status")
              .eq("event_id", eventId)
              .maybeSingle();

            if (!latestEventError && latestEvent?.processing_status === "processed") {
              return json({ received: true, duplicate: true });
            }

            // The five-minute lease may have been reclaimed while this worker
            // was still running. Never downgrade or overwrite the newer claim;
            // let Paddle retry while the current owner finishes processing.
            return json({ error: "Webhook event claim changed during processing" }, 503);
          }

          if (error instanceof PermanentWebhookError) {
            return json({ received: true, quarantined: true }, 200);
          }

          return json({ error: "Webhook processing failed" }, 500);
        }
      },
    },
  },
});
