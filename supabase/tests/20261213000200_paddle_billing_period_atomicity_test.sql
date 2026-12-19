-- Febily regression test for atomic Paddle billing-period updates.
-- Uses a synthetic linked subscription inside the test transaction, so it works
-- against the isolated Production-schema baseline without relying on Staging rows.
-- All subscription mutations are rolled back; no Paddle API request is made.

begin;

create temporary table febily_paddle_period_atomicity_test (
  accepted boolean,
  stale_replay boolean,
  period_start_persisted boolean,
  period_end_persisted boolean,
  stale_replay_preserved_period boolean,
  null_period_start_preserved boolean,
  paused_period_end_cleared boolean
);

do $$
declare
  v_subscription public.subscriptions%rowtype;
  v_business_id uuid;
  v_owner_id uuid;
  v_new_period_start timestamptz := now() - interval '30 seconds';
  v_new_period_end timestamptz := now() + interval '29 days';
  v_event_at timestamptz;
  v_stale_event_at timestamptz;
  v_result jsonb;
  v_stale_result jsonb;
  v_paused_result jsonb;
  v_saved_start timestamptz;
  v_saved_end timestamptz;
  v_period_start_persisted boolean;
  v_period_end_persisted boolean;
  v_stale_replay_preserved_period boolean;
  v_null_period_start_preserved boolean;
  v_paused_period_end_cleared boolean;
begin
  select b.id, b.owner_id
    into v_business_id, v_owner_id
    from public.businesses b
    where b.owner_id is not null
    order by b.id
    limit 1;

  if v_business_id is null or v_owner_id is null then
    raise exception 'A business-owner fixture is required for the atomic billing-period test';
  end if;

  insert into public.subscriptions (
    user_id,
    business_id,
    paddle_customer_id,
    paddle_subscription_id,
    status,
    price_id,
    current_period_end,
    paddle_subscription_event_occurred_at,
    created_at,
    updated_at
  )
  values (
    v_owner_id,
    v_business_id,
    'ctm_fably_atomicity_test',
    'sub_fably_atomicity_' || gen_random_uuid()::text,
    'active',
    'pri_fably_atomicity_test',
    now() + interval '25 days',
    now() - interval '1 hour',
    now(),
    now()
  )
  returning * into v_subscription;

  v_event_at := greatest(
    now() + interval '10 seconds',
    coalesce(v_subscription.paddle_subscription_event_occurred_at + interval '1 second', now() + interval '10 seconds')
  );
  v_stale_event_at := v_event_at - interval '1 second';

  v_result := public.apply_paddle_subscription_event(
    v_subscription.paddle_subscription_id,
    v_subscription.user_id,
    v_subscription.paddle_customer_id,
    v_subscription.status,
    v_subscription.price_id,
    v_new_period_start,
    v_new_period_end,
    v_event_at
  );

  select current_period_start, current_period_end
    into v_saved_start, v_saved_end
    from public.subscriptions
    where id = v_subscription.id;

  if v_result->>'accepted' is distinct from 'true'
    or v_result->>'stale' is distinct from 'false'
    or v_saved_start is distinct from v_new_period_start
    or v_saved_end is distinct from v_new_period_end
  then
    raise exception
      'Atomic renewal update failed: result %, saved period % / %, expected % / %',
      v_result, v_saved_start, v_saved_end, v_new_period_start, v_new_period_end;
  end if;

  v_period_start_persisted := v_saved_start = v_new_period_start;
  v_period_end_persisted := v_saved_end = v_new_period_end;

  -- Simulate Paddle retrying an older event after the newer event already
  -- committed. Its stale period must not overwrite the atomic saved boundary.
  v_stale_result := public.apply_paddle_subscription_event(
    v_subscription.paddle_subscription_id,
    v_subscription.user_id,
    v_subscription.paddle_customer_id,
    v_subscription.status,
    v_subscription.price_id,
    v_new_period_start - interval '1 day',
    v_new_period_end - interval '1 day',
    v_stale_event_at
  );

  select current_period_start, current_period_end
    into v_saved_start, v_saved_end
    from public.subscriptions
    where id = v_subscription.id;

  if v_stale_result->>'accepted' is distinct from 'true'
    or v_stale_result->>'stale' is distinct from 'true'
    or v_saved_start is distinct from v_new_period_start
    or v_saved_end is distinct from v_new_period_end
  then
    raise exception
      'Stale Paddle replay changed the billing period: result %, saved period % / %',
      v_stale_result, v_saved_start, v_saved_end;
  end if;

  v_stale_replay_preserved_period :=
    v_saved_start = v_new_period_start and v_saved_end = v_new_period_end;

  -- Paddle can omit current_billing_period for paused/canceled subscriptions.
  -- Such an event clears the active period end but must retain the last known
  -- start boundary, rather than resetting the customer's usage bucket.
  v_paused_result := public.apply_paddle_subscription_event(
    v_subscription.paddle_subscription_id,
    v_subscription.user_id,
    v_subscription.paddle_customer_id,
    'paused',
    v_subscription.price_id,
    null,
    null,
    v_event_at + interval '1 second'
  );

  select current_period_start, current_period_end
    into v_saved_start, v_saved_end
    from public.subscriptions
    where id = v_subscription.id;

  if v_paused_result->>'accepted' is distinct from 'true'
    or v_paused_result->>'stale' is distinct from 'false'
    or v_saved_start is distinct from v_new_period_start
    or v_saved_end is not null
  then
    raise exception
      'Paused Paddle event did not preserve the last period start: result %, saved period % / %',
      v_paused_result, v_saved_start, v_saved_end;
  end if;

  v_null_period_start_preserved := v_saved_start = v_new_period_start;
  v_paused_period_end_cleared := v_saved_end is null;

  insert into febily_paddle_period_atomicity_test values (
    (v_result->>'accepted')::boolean,
    (v_stale_result->>'stale')::boolean,
    v_period_start_persisted,
    v_period_end_persisted,
    v_stale_replay_preserved_period,
    v_null_period_start_preserved,
    v_paused_period_end_cleared
  );
end
$$;

select * from febily_paddle_period_atomicity_test;

rollback;
