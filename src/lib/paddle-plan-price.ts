export type PaddlePlanPriceResolution =
  | { ok: true; priceId: string | null }
  | { ok: false; reason: "missing_items" | "missing_configured_prices" | "no_active_plan_price" | "ambiguous_active_plan_prices" };

/**
 * Resolve the one Febily plan price from a complete Paddle subscription item
 * list. Paddle subscriptions can contain multiple recurring items (for
 * example, a base plan plus add-ons), so array order must never decide the
 * customer's included-minute allowance.
 *
 * Paused/canceled subscriptions have no active billed item; preserve the last
 * known plan price in the database for billing history while status gating
 * prevents voice access.
 */
export function resolvePaddlePlanPrice(
  status: string,
  items: unknown,
  configuredPriceIds: readonly (string | undefined | null)[],
): PaddlePlanPriceResolution {
  if (status === "paused" || status === "canceled") {
    return { ok: true, priceId: null };
  }

  if (!Array.isArray(items)) {
    return { ok: false, reason: "missing_items" };
  }

  const configured = new Set(
    configuredPriceIds
      .filter((value): value is string => typeof value === "string" && value.trim().length > 0)
      .map((value) => value.trim()),
  );
  if (configured.size === 0) {
    return { ok: false, reason: "missing_configured_prices" };
  }

  const eligibleStatuses = status === "trialing"
    ? new Set(["active", "trialing"])
    : new Set(["active"]);

  const matchedPriceIds = new Set<string>();
  for (const item of items) {
    if (typeof item !== "object" || item === null || Array.isArray(item)) continue;
    const record = item as Record<string, unknown>;
    if (typeof record["status"] !== "string" || !eligibleStatuses.has(record["status"])) continue;

    const price = record["price"];
    const nestedPriceId = typeof price === "object" && price !== null && !Array.isArray(price)
      ? (price as Record<string, unknown>)["id"]
      : null;
    const priceId = typeof nestedPriceId === "string"
      ? nestedPriceId
      : typeof record["price_id"] === "string"
        ? record["price_id"]
        : null;

    if (priceId && configured.has(priceId)) matchedPriceIds.add(priceId);
  }

  if (matchedPriceIds.size === 0) {
    return { ok: false, reason: "no_active_plan_price" };
  }
  if (matchedPriceIds.size > 1) {
    return { ok: false, reason: "ambiguous_active_plan_prices" };
  }

  return { ok: true, priceId: [...matchedPriceIds][0] };
}
