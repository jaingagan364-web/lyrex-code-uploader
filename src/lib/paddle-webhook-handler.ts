import { createHmac, timingSafeEqual } from "node:crypto";
import { isValidPaddleEventId } from "./paddle-event-id.ts";
import { resolvePaddlePlanPrice } from "./paddle-plan-price.ts";
import {
  PADDLE_CUSTOMER_EVENTS,
  PADDLE_SUBSCRIPTION_EVENTS,
  PADDLE_TRANSACTION_EVENTS,
} from "./paddle-webhook-events.ts";
import { buildPaddleCustomerEmailHmac } from "./paddle-customer-identity.ts";
import { buildPaddleWebhookQueuePayload } from "./paddle-webhook-payload.ts";
import { readRequestTextLimited, RequestBodyTooLargeError } from "./request-body.ts";
import { isNetlifyExternalCallbackAllowed } from "./deployment-environment.ts";
import { verifyPaddleSignature } from "./paddle-webhook-signature.ts";

type PaddleData = {
  id?: string;
  customer_id?: string | null;
  email?: string | null;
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

type EnqueuePaddleWebhookEventArgs = {
  p_event_id: string;
  p_event_type: string;
  p_occurred_at: string;
  p_payload: ReturnType<typeof buildPaddleWebhookQueuePayload>;
};

type EnqueuePaddleWebhookEventResult = {
  data: unknown;
  error: { message: string } | null;
};

export type PaddleWebhookHandlerDependencies = {
  env: Record<string, string | undefined>;
  enqueueEvent: (args: EnqueuePaddleWebhookEventArgs) => PromiseLike<EnqueuePaddleWebhookEventResult>;
  nowMilliseconds?: () => number;
};

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const MAX_PADDLE_WEBHOOK_BODY_BYTES = 1024 * 1024;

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

/**
 * Create the Paddle webhook POST handler with an injected durable-enqueue
 * operation. This keeps signature/identity validation and HTTP acknowledgement
 * independently testable without a hosted Supabase project.
 */
export function createPaddleWebhookHandler(dependencies: PaddleWebhookHandlerDependencies) {
  return async function handlePaddleWebhook(request: Request): Promise<Response> {
    const env = dependencies.env;

    if (!isNetlifyExternalCallbackAllowed(env, "PADDLE_NETLIFY_CALLBACKS_ENABLED")) {
      return json({ error: "Paddle webhook delivery is not enabled for this Netlify deployment." }, 503);
    }

    const webhookSecret = env["PADDLE_WEBHOOK_SECRET"];
    const identitySigningSecret = env["PADDLE_IDENTITY_SIGNING_SECRET"];
    if (!webhookSecret || !identitySigningSecret || identitySigningSecret.length < 32) {
      console.error("[paddle-webhook] Webhook or checkout identity signing configuration is missing");
      return json({ error: "Webhook not configured" }, 500);
    }

    let rawBody: string;
    try {
      rawBody = await readRequestTextLimited(request, MAX_PADDLE_WEBHOOK_BODY_BYTES);
    } catch (error) {
      if (error instanceof RequestBodyTooLargeError) {
        return json({ error: "Webhook payload is too large." }, 413);
      }
      return json({ error: "Could not read request body" }, 400);
    }

    const nowMilliseconds = dependencies.nowMilliseconds?.() ?? Date.now();
    if (!verifyPaddleSignature(request.headers.get("paddle-signature"), rawBody, webhookSecret, nowMilliseconds)) {
      console.warn("[paddle-webhook] Rejected: invalid signature or timestamp");
      return json({ error: "Invalid signature" }, 401);
    }

    let parsedEvent: unknown;
    try {
      parsedEvent = JSON.parse(rawBody);
    } catch {
      return json({ error: "Invalid payload" }, 400);
    }

    if (
      typeof parsedEvent !== "object" ||
      parsedEvent === null ||
      Array.isArray(parsedEvent)
    ) {
      return json({ error: "Invalid payload" }, 400);
    }

    const event = parsedEvent as PaddleEvent;
    if (
      typeof event.data !== "object" ||
      event.data === null ||
      Array.isArray(event.data)
    ) {
      return json({ error: "Invalid payload" }, 400);
    }

    const eventId = event.event_id;
    const eventType = event.event_type;
    const occurredAt = event.occurred_at ? new Date(event.occurred_at) : null;
    if (
      !isValidPaddleEventId(eventId, env["VERCEL_ENV"] === "preview") ||
      typeof eventType !== "string" ||
      eventType.trim().length === 0 ||
      !occurredAt ||
      Number.isNaN(occurredAt.getTime())
    ) {
      return json({ error: "Webhook event is missing a valid event_id, event_type, or occurred_at" }, 400);
    }

    const isSupportedEvent =
      PADDLE_CUSTOMER_EVENTS.has(eventType) ||
      PADDLE_SUBSCRIPTION_EVENTS.has(eventType) ||
      PADDLE_TRANSACTION_EVENTS.has(eventType);

    // Paddle customer.created carries the customer email but no trusted
    // checkout owner. Correlate only via a keyed digest and a server intent.
    let customerEmailHmac: string | null = null;
    if (eventType === "customer.created") {
      if (typeof event.data.email !== "string" || !event.data.email.trim()) {
        return json({ error: "Customer event is missing a valid email address" }, 400);
      }
      customerEmailHmac = buildPaddleCustomerEmailHmac(event.data.email, identitySigningSecret);
      if (!customerEmailHmac) {
        return json({ error: "Customer event identity could not be normalized" }, 400);
      }
    }

    // Do not persist unrelated/future Paddle event types into the billing
    // queue. The database worker handles only these subscription and
    // subscription-transaction events; queueing anything else would otherwise
    // let the worker mark an unapplied event as processed.
    if (!isSupportedEvent) {
      return json({ received: true, ignored: true });
    }

    const data = event.data ?? {};
    const planResolution = PADDLE_SUBSCRIPTION_EVENTS.has(eventType)
      ? resolvePaddlePlanPrice(
          data.status ?? "",
          data.items,
          [
            env["VITE_PADDLE_PRICE_STARTER"] ?? env["PADDLE_PRICE_STARTER"],
            env["VITE_PADDLE_PRICE_GROWTH"] ?? env["PADDLE_PRICE_GROWTH"],
            env["VITE_PADDLE_PRICE_PREMIUM"] ?? env["PADDLE_PRICE_PREMIUM"],
          ],
        )
      : null;

    const payload = buildPaddleWebhookQueuePayload(
      data,
      extractUserId(data, identitySigningSecret),
      planResolution,
      customerEmailHmac,
    );

    let enqueueResult: EnqueuePaddleWebhookEventResult;
    try {
      enqueueResult = await dependencies.enqueueEvent({
        p_event_id: eventId,
        p_event_type: eventType,
        p_occurred_at: occurredAt.toISOString(),
        p_payload: payload,
      });
    } catch (error) {
      console.error("[paddle-webhook] Could not durably enqueue event", {
        event_id: eventId,
        error: error instanceof Error ? error.message : "unknown_enqueue_error",
      });
      return json({ error: "Webhook event could not be durably queued" }, 503);
    }

    if (enqueueResult.error) {
      console.error("[paddle-webhook] Could not durably enqueue event", {
        event_id: eventId,
        error: enqueueResult.error.message,
      });
      return json({ error: "Webhook event could not be durably queued" }, 503);
    }

    if (enqueueResult.data === "queued") {
      return json({ received: true, queued: true });
    }
    if (enqueueResult.data === "processed" || enqueueResult.data === "duplicate") {
      return json({ received: true, duplicate: true });
    }

    console.error("[paddle-webhook] Unexpected enqueue result", {
      event_id: eventId,
      result: enqueueResult.data,
    });
    return json({ error: "Webhook event queue did not confirm persistence" }, 503);
  };
}
