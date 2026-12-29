import type { PaddlePlanPriceResolution } from "@/lib/paddle-plan-price";

type PaddleDataForQueue = {
  id?: unknown;
  customer_id?: unknown;
  subscription_id?: unknown;
  transaction_id?: unknown;
  status?: unknown;
  current_billing_period?: {
    starts_at?: unknown;
    ends_at?: unknown;
  } | null;
};

type PaddleWebhookQueuePayload = {
  version: 1;
  data: {
    id: string | null;
    customer_id: string | null;
    subscription_id: string | null;
    transaction_id: string | null;
    status: string | null;
    verified_user_id: string | null;
    customer_email_hmac: string | null;
    price_id: string | null;
    price_error: string | null;
    current_period_start: string | null;
    current_period_end: string | null;
  };
};

function nullableString(value: unknown): string | null {
  return typeof value === "string" && value.trim().length > 0 ? value.trim() : null;
}

function nullableTimestamp(value: unknown): string | null {
  const candidate = nullableString(value);
  if (!candidate) return null;
  const parsed = new Date(candidate);
  return Number.isNaN(parsed.getTime()) ? candidate : parsed.toISOString();
}

/**
 * Keep only fields consumed by subscription/transaction processing. In
 * particular, never persist raw Paddle payloads, buyer email/address,
 * custom_data signatures, item arrays, or unrelated customer PII. A keyed email digest
 * is included only for signed customer.created correlation and then removed by the worker.
 */
export function buildPaddleWebhookQueuePayload(
  data: PaddleDataForQueue,
  verifiedUserId: string | null,
  planResolution: PaddlePlanPriceResolution | null,
  customerEmailHmac: string | null = null,
): PaddleWebhookQueuePayload {
  return {
    version: 1,
    data: {
      id: nullableString(data.id),
      customer_id: nullableString(data.customer_id),
      subscription_id: nullableString(data.subscription_id),
      transaction_id: nullableString(data.transaction_id),
      status: nullableString(data.status),
      verified_user_id: verifiedUserId,
      customer_email_hmac: customerEmailHmac,
      price_id: planResolution?.ok ? planResolution.priceId : null,
      price_error: planResolution && !planResolution.ok ? planResolution.reason : null,
      current_period_start: nullableTimestamp(data.current_billing_period?.starts_at),
      current_period_end: nullableTimestamp(data.current_billing_period?.ends_at),
    },
  };
}
