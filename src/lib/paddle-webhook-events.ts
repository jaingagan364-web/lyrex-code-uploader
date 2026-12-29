export const PADDLE_CUSTOMER_EVENTS = new Set(["customer.created"]);

export const PADDLE_SUBSCRIPTION_EVENTS = new Set([
  "subscription.created",
  "subscription.trialing",
  "subscription.activated",
  "subscription.updated",
  "subscription.past_due",
  "subscription.paused",
  "subscription.resumed",
  "subscription.canceled",
]);

export const PADDLE_TRANSACTION_EVENTS = new Set([
  "transaction.ready",
  "transaction.completed",
  "transaction.paid",
  "transaction.payment_failed",
]);
