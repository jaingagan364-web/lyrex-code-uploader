-- Febily: persist ordering for Paddle transaction-reference updates.
-- Paddle webhook deliveries are at-least-once and may arrive out of order.
-- Compare transaction event occurred_at before replacing the latest reference.

alter table public.subscriptions
  add column if not exists paddle_transaction_event_occurred_at timestamptz;

comment on column public.subscriptions.paddle_transaction_event_occurred_at is
  'occurred_at of the Paddle transaction/subscription-created event that last updated paddle_transaction_id. Older or equal events must not replace a newer transaction reference.';
