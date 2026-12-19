-- Production Paddle transaction-event ordering migration regression test.
-- Run only in an isolated/local rehearsal after the Production candidate.
-- It confirms the existing transaction ID is preserved and no historical event
-- time is fabricated. This script is rollback-only; never run it in Production.

begin;

create temporary table febily_production_paddle_transaction_ordering_test (
  transaction_event_time_column_present boolean,
  transaction_event_time_column_nullable boolean,
  existing_transaction_reference_preserved boolean,
  no_historical_event_time_guessed boolean
);

do $$
declare
  v_present boolean;
  v_nullable boolean;
  v_transaction_preserved boolean;
  v_event_time_still_null boolean;
begin
  select exists (
    select 1 from information_schema.columns
    where table_schema = 'public'
      and table_name = 'subscriptions'
      and column_name = 'paddle_transaction_event_occurred_at'
      and data_type = 'timestamp with time zone'
  ) into v_present;

  select exists (
    select 1 from information_schema.columns
    where table_schema = 'public'
      and table_name = 'subscriptions'
      and column_name = 'paddle_transaction_event_occurred_at'
      and is_nullable = 'YES'
  ) into v_nullable;

  select
    paddle_transaction_id = 'txn_fably_ci_fixture'
  into v_transaction_preserved
  from public.subscriptions
  where paddle_subscription_id = 'sub_fably_ci_fixture';

  select
    paddle_transaction_event_occurred_at is null
  into v_event_time_still_null
  from public.subscriptions
  where paddle_subscription_id = 'sub_fably_ci_fixture';

  if not v_present or not v_nullable
    or not v_transaction_preserved
    or not v_event_time_still_null
  then
    raise exception 'Production Paddle transaction-ordering migration verification failed: column %, nullable %, transaction preserved %, old event timestamp null %',
      v_present, v_nullable, v_transaction_preserved, v_event_time_still_null;
  end if;

  insert into febily_production_paddle_transaction_ordering_test values (
    v_present, v_nullable, v_transaction_preserved, v_event_time_still_null
  );
end
$$;

select * from febily_production_paddle_transaction_ordering_test;

rollback;
