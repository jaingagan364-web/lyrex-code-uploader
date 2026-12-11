-- Febily staging-only verification for migration 20261211000300.
-- Run in the Febily-Staging SQL Editor after migration 003.
-- Every inserted reservation is rolled back. No phone call or provider request
-- is made. Uses the active staging phone number configured for this feature.

begin;

create temporary table febily_inbound_replay_test (
  first_state text,
  second_state text,
  first_reused boolean,
  second_reused boolean,
  same_reservation boolean,
  wrong_number_state text,
  wrong_phone_id_state text,
  reservation_rows integer
);

do $$
declare
  v_phone public.business_vapi_phone_numbers%rowtype;
  v_subscription public.subscriptions%rowtype;
  v_subscription_count integer;
  v_call_id text := 'febily-inbound-replay-' || gen_random_uuid()::text;
  v_first jsonb;
  v_second jsonb;
  v_wrong_number jsonb;
  v_wrong_phone_id jsonb;
  v_reservation_rows integer;
  v_first_id text;
  v_second_id text;
begin
  select *
    into v_phone
    from public.business_vapi_phone_numbers
    where phone_number = '+15413200014'
      and status = 'active';

  if not found then
    raise exception 'Active staging phone mapping +15413200014 was not found';
  end if;

  select count(*)
    into v_subscription_count
    from public.subscriptions
    where business_id = v_phone.business_id
      and status = 'active'
      and paddle_subscription_id is not null
      and current_period_start <= now()
      and current_period_end > now();

  if v_subscription_count <> 1 then
    raise exception 'Expected exactly one active subscription, found %', v_subscription_count;
  end if;

  select *
    into v_subscription
    from public.subscriptions
    where business_id = v_phone.business_id
      and status = 'active'
      and paddle_subscription_id is not null
      and current_period_start <= now()
      and current_period_end > now();

  -- Only the reservation's reuse behavior is under test here. Passing the
  -- currently active price ID in all three slots avoids depending on a
  -- particular plan name in this rollback-only simulation.
  v_first := public.reserve_vapi_inbound_call_minutes(
    v_phone.vapi_phone_number_id,
    v_phone.phone_number,
    v_call_id,
    v_subscription.price_id,
    v_subscription.price_id,
    v_subscription.price_id
  );

  v_second := public.reserve_vapi_inbound_call_minutes(
    v_phone.vapi_phone_number_id,
    v_phone.phone_number,
    v_call_id,
    v_subscription.price_id,
    v_subscription.price_id,
    v_subscription.price_id
  );

  v_wrong_number := public.reserve_vapi_inbound_call_minutes(
    v_phone.vapi_phone_number_id,
    '+15413200015',
    v_call_id,
    v_subscription.price_id,
    v_subscription.price_id,
    v_subscription.price_id
  );

  v_wrong_phone_id := public.reserve_vapi_inbound_call_minutes(
    gen_random_uuid()::text,
    v_phone.phone_number,
    v_call_id,
    v_subscription.price_id,
    v_subscription.price_id,
    v_subscription.price_id
  );

  v_first_id := v_first->>'reservation_id';
  v_second_id := v_second->>'reservation_id';

  select count(*)
    into v_reservation_rows
    from public.vapi_call_reservations
    where vapi_call_id = v_call_id;

  if v_first->>'state' <> 'reserved'
    or v_second->>'state' <> 'reserved'
    or coalesce((v_first->>'reused')::boolean, false)
    or coalesce(v_second->>'reused', 'false') <> 'true'
    or v_first_id is null
    or v_first_id <> v_second_id
    or v_wrong_number->>'state' <> 'phone_not_linked'
    or v_wrong_phone_id->>'state' <> 'phone_not_linked'
    or v_reservation_rows <> 1
  then
    raise exception
      'Inbound replay test failed. First %, second %, wrong number %, wrong phone ID %, reservation rows %',
      v_first,
      v_second,
      v_wrong_number,
      v_wrong_phone_id,
      v_reservation_rows;
  end if;

  insert into febily_inbound_replay_test values (
    v_first->>'state',
    v_second->>'state',
    coalesce((v_first->>'reused')::boolean, false),
    (v_second->>'reused')::boolean,
    v_first_id = v_second_id,
    v_wrong_number->>'state',
    v_wrong_phone_id->>'state',
    v_reservation_rows
  );
end
$$;

select * from febily_inbound_replay_test;

rollback;
