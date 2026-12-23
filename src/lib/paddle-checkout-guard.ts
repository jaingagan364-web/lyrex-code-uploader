export const PADDLE_SUBSCRIPTION_STATES_BLOCKING_NEW_CHECKOUT = [
  "active",
  "trialing",
  "past_due",
  "paused",
] as const;

const blockingStates = new Set<string>(PADDLE_SUBSCRIPTION_STATES_BLOCKING_NEW_CHECKOUT);

export function blocksNewPaddleCheckout(status: unknown): boolean {
  return typeof status === "string" && blockingStates.has(status);
}
