-- Febily Production variant: persist ordering for Paddle transaction references.
-- This is an additive, nullable column. No historical timestamp is guessed or backfilled.
-- The existing paddle_transaction_id reference is preserved unchanged.

do $$
begin
  if not exists (
    select 1
    from information_schema.columns
    where table_schema = 'public'
      and table_name = 'subscriptions'
      and column_name = 'paddle_transaction_id'
  ) then
    raise exception 'Expected public.subscriptions.paddle_transaction_id is missing; stop and review the live Production schema';
  end if;
end
$$;

alter table public.subscriptions
  add column if not exists paddle_transaction_event_occurred_at timestamptz;

comment on column public.subscriptions.paddle_transaction_event_occurred_at is
  'occurred_at of the Paddle transaction/subscription-created event that last updated paddle_transaction_id. Older or equal events must not replace a newer transaction reference.';
