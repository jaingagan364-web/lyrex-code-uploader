import type { ServerSupabase } from "@/lib/google-calendar-server";

export type CurrentSubscriptionUsage = {
  subscriptionId: string;
  billingPeriodStart: string;
  billingPeriodEnd: string;
  includedMinutes: number;
  usedSeconds: number;
  remainingSeconds: number;
};

function includedMinutesForPriceId(priceId: string | null): number | null {
  if (!priceId) return null;

  const plans: Array<[string | undefined, number]> = [
    [process.env["VITE_PADDLE_PRICE_STARTER"] ?? process.env["PADDLE_PRICE_STARTER"], 150],
    [process.env["VITE_PADDLE_PRICE_GROWTH"] ?? process.env["PADDLE_PRICE_GROWTH"], 600],
    [process.env["VITE_PADDLE_PRICE_PREMIUM"] ?? process.env["PADDLE_PRICE_PREMIUM"], 1200],
  ];

  return plans.find(([configuredPriceId]) => configuredPriceId && configuredPriceId === priceId)?.[1] ?? null;
}

/**
 * Resolve the single verified subscription and its metered Vapi minutes.
 * Unknown Paddle price IDs or missing billing-period boundaries fail closed:
 * voice access is never granted an unmetered fallback.
 */
export async function getCurrentSubscriptionUsage(
  supabase: ServerSupabase,
  ownerId: string,
  businessId: string,
  now = new Date(),
): Promise<
  | { ok: true; usage: CurrentSubscriptionUsage }
  | { ok: false; status: 403 | 500; message: string }
> {
  const nowIso = now.toISOString();
  const { data: subscriptions, error: subscriptionError } = await supabase
    .from("subscriptions")
    .select("id,price_id,current_period_start,current_period_end")
    .eq("user_id", ownerId)
    .eq("business_id", businessId)
    .eq("status", "active")
    .not("paddle_subscription_id", "is", null)
    .lte("current_period_start", nowIso)
    .gt("current_period_end", nowIso)
    .limit(2);

  if (subscriptionError) {
    console.error("[vapi-usage] Could not read active subscription", subscriptionError.message);
    return { ok: false, status: 500, message: "Could not verify your subscription minutes." };
  }

  if (!subscriptions?.length) {
    return { ok: false, status: 403, message: "An active Febily subscription is required to start a voice session." };
  }

  if (subscriptions.length !== 1) {
    return { ok: false, status: 403, message: "Exactly one active Febily subscription must be linked to this business." };
  }

  const subscription = subscriptions[0] as {
    id: string;
    price_id: string | null;
    current_period_start: string | null;
    current_period_end: string | null;
  };

  const includedMinutes = includedMinutesForPriceId(subscription.price_id);
  if (!includedMinutes) {
    console.error("[vapi-usage] Active subscription has an unrecognized Paddle price ID");
    return {
      ok: false,
      status: 403,
      message: "Your subscription plan could not be matched to a Febily minute allowance. Contact support before starting a voice session.",
    };
  }

  if (
    !subscription.current_period_start ||
    !subscription.current_period_end ||
    !Number.isFinite(Date.parse(subscription.current_period_start)) ||
    !Number.isFinite(Date.parse(subscription.current_period_end)) ||
    Date.parse(subscription.current_period_end) <= Date.parse(subscription.current_period_start)
  ) {
    console.error("[vapi-usage] Subscription billing-period dates are missing or invalid");
    return {
      ok: false,
      status: 403,
      message: "Your billing period is not ready for minute tracking. Please contact support before starting a voice session.",
    };
  }

  const { data: usedSecondsValue, error: usageError } = await supabase.rpc(
    "get_vapi_subscription_usage_seconds",
    {
      p_subscription_id: subscription.id,
      p_billing_period_start: subscription.current_period_start,
    },
  );

  if (usageError) {
    console.error("[vapi-usage] Could not read call usage", usageError.message);
    return {
      ok: false,
      status: 500,
      message: "Your included minutes could not be checked. No voice session was started.",
    };
  }

  const usedSeconds = Math.max(0, Number(usedSecondsValue ?? 0));
  if (!Number.isSafeInteger(usedSeconds)) {
    console.error("[vapi-usage] Usage RPC returned an invalid duration");
    return {
      ok: false,
      status: 500,
      message: "Your included minutes could not be checked. No voice session was started.",
    };
  }

  const totalSeconds = includedMinutes * 60;
  return {
    ok: true,
    usage: {
      subscriptionId: subscription.id,
      billingPeriodStart: subscription.current_period_start,
      billingPeriodEnd: subscription.current_period_end,
      includedMinutes,
      usedSeconds,
      remainingSeconds: Math.max(0, totalSeconds - usedSeconds),
    },
  };
}
