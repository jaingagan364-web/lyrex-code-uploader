import { createHmac, timingSafeEqual } from "node:crypto";
import { createFileRoute } from "@tanstack/react-router";
import { createClient } from "@supabase/supabase-js";
import { isValidPaddleEventId } from "@/lib/paddle-event-id";
import { resolvePaddlePlanPrice } from "@/lib/paddle-plan-price";
import { PADDLE_SUBSCRIPTION_EVENTS } from "@/lib/paddle-webhook-events";
import { buildPaddleWebhookQueuePayload } from "@/lib/paddle-webhook-payload";
import { readRequestTextLimited, RequestBodyTooLargeError } from "@/lib/request-body";
import { verifyPaddleSignature } from "@/lib/paddle-webhook-signature";
import { isNetlifyExternalCallbackAllowed } from "@/lib/deployment-environment";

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

const json = (body: unknown, status = 200) =>
  Response.json(body, { status, headers: { "cache-control": "no-store" } });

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

function createAdminClient() {
  const url = process.env["SUPABASE_URL"];
  const secretKey = process.env["SUPABASE_SECRET_KEY"];

  if (!url || !secretKey) {
    throw new Error("Supabase server configuration is missing");
  }

  return createClient(url, secretKey, {
    auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
  });
}

/**
 * Verify Paddle's signature, reduce the event to the exact fields Febily uses,
 * then durably enqueue it. No subscription/billing writes happen in this
 * request; the database worker owns processing and retry.
 */
export const Route = createFileRoute("/api/paddle/webhook")({
  server: {
    handlers: {
      POST: async ({ request }) => {
        if (!isNetlifyExternalCallbackAllowed(process.env, "PADDLE_NETLIFY_CALLBACKS_ENABLED")) {
          return json({ error: "Paddle webhook delivery is not enabled for this Netlify deployment." }, 503);
        }

        const webhookSecret = process.env["PADDLE_WEBHOOK_SECRET"];
        const identitySigningSecret = process.env["PADDLE_IDENTITY_SIGNING_SECRET"];
        if (!webhookSecret || !identitySigningSecret || identitySigningSecret.length < 32) {
          console.error("[paddle-webhook] Webhook or checkout identity signing configuration is missing");
          return json({ error: "Webhook not configured" }, 500);
        }

        let rawBody: string;
        try {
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

        const data = event.data ?? {};
        const planResolution = PADDLE_SUBSCRIPTION_EVENTS.has(eventType)
          ? resolvePaddlePlanPrice(
              data.status ?? "",
              data.items,
              [
                process.env["VITE_PADDLE_PRICE_STARTER"] ?? process.env["PADDLE_PRICE_STARTER"],
                process.env["VITE_PADDLE_PRICE_GROWTH"] ?? process.env["PADDLE_PRICE_GROWTH"],
                process.env["VITE_PADDLE_PRICE_PREMIUM"] ?? process.env["PADDLE_PRICE_PREMIUM"],
              ],
            )
          : null;

        const payload = buildPaddleWebhookQueuePayload(
          data,
          extractUserId(data, identitySigningSecret),
          planResolution,
        );

        let supabase;
        try {
          supabase = createAdminClient();
        } catch (error) {
          console.error("[paddle-webhook] Server configuration error", error);
          return json({ error: "Database not configured" }, 500);
        }

        // This one RPC atomically inserts the event ledger row and makes it
        // available to the database worker. The unique event_id is the
        // idempotency boundary; duplicate deliveries never create new jobs.
        const { data: enqueueResult, error: enqueueError } = await supabase.rpc(
          "enqueue_paddle_webhook_event",
          {
            p_event_id: eventId,
            p_event_type: eventType,
            p_occurred_at: occurredAt.toISOString(),
            p_payload: payload,
          },
        );

        if (enqueueError) {
          console.error("[paddle-webhook] Could not durably enqueue event", {
            event_id: eventId,
            error: enqueueError.message,
          });
          return json({ error: "Webhook event could not be durably queued" }, 503);
        }

        if (enqueueResult === "queued") {
          return json({ received: true, queued: true });
        }
        if (enqueueResult === "processed" || enqueueResult === "duplicate") {
          return json({ received: true, duplicate: true });
        }

        console.error("[paddle-webhook] Unexpected enqueue result", {
          event_id: eventId,
          result: enqueueResult,
        });
        return json({ error: "Webhook event queue did not confirm persistence" }, 503);
      },
    },
  },
});
