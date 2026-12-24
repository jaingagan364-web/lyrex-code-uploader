-- Rollback-only regression for stale Vapi active-reservation retention.
-- Active calls remain charged against their allowance after the reservation TTL;
-- only expired, unstarted reservations may be released automatically.
-- Run only on the disposable PostgreSQL release rehearsal databases.

begin;

do $disposable_database_guard$
begin
  if current_database() not in ('febily_full_sequence', 'febily_production_baseline')
    or current_user <> 'postgres' then
    raise exception 'Disposable-only test refused: expected postgres on febily_full_sequence or febily_production_baseline';
  end if;
end;
$disposable_database_guard$;

do $active_reservation_retention_test$
declare
  v_business_id uuid;
  v_subscription_id uuid;
  v_period_start timestamptz;
  v_period_end timestamptz;
  v_price_id text;
  v_started_at timestamptz;
  v_ended_at timestamptz;
  v_old_call_id text := 'febily-expired-active-' || gen_random_uuid()::text;
  v_inbound_call_id text := 'febily-inbound-after-expiry-' || gen_random_uuid()::text;
  v_phone_id text := 'febily-phone-retention-' || gen_random_uuid()::text;
  v_phone_number text := '+1415' || lpad((floor(random() * 10000000)::bigint)::text, 7, '0');
  v_old_reservation_id uuid;
  v_expired_reserved_id uuid;
  v_browser_result jsonb;
  v_inbound_result jsonb;
  v_snapshot jsonb;
  v_settlement jsonb;
  v_old_status text;
  v_unstarted_status text;
  v_usage_rows integer;
begin
  if to_regprocedure('public.reserve_vapi_call_minutes(uuid,uuid,timestamptz,timestamptz,integer)') is null
    or to_regprocedure('public.reserve_vapi_inbound_call_minutes(text,text,text,text,text,text)') is null
    or to_regprocedure('public.get_vapi_subscription_usage_snapshot(uuid,timestamptz)') is null
    or to_regprocedure('public.record_vapi_call_usage_and_settle(uuid,text,uuid,uuid,timestamptz,timestamptz,timestamptz,timestamptz,integer,numeric,text)') is null
  then
    raise exception 'Vapi reservation, usage snapshot, or settlement RPC is missing';
  end if;

  select
    b.id,
    s.id,
    s.current_period_start,
    s.current_period_end,
    s.price_id
  into
    v_business_id,
    v_subscription_id,
    v_period_start,
    v_period_end,
    v_price_id
  from public.businesses b
  join public.subscriptions s on s.business_id = b.id
  where s.status = 'active'
    and s.paddle_subscription_id is not null
    and s.current_period_end > now()
    and (
      s.current_period_start is null
      or s.current_period_start <= now() - interval '3 hours'
    )
  order by s.id
  limit 1;

  if not found or v_price_id is null then
    raise exception 'A current active subscription with a recognized price ID is required';
  end if;

  -- The synthetic release baseline deliberately preserves null legacy period
  -- starts. Give this rollback-only fixture a known historical start so both
  -- reservation RPCs can exercise their ordinary current-period preconditions.
  update public.subscriptions
    set current_period_start = coalesce(current_period_start, now() - interval '4 hours')
    where id = v_subscription_id;

  select current_period_start, current_period_end, price_id
    into v_period_start, v_period_end, v_price_id
    from public.subscriptions
    where id = v_subscription_id;

  if v_period_start is null
    or v_period_start > now() - interval '3 hours'
    or v_period_end <= now() then
    raise exception 'Synthetic subscription billing period could not be normalized for the rollback-only test';
  end if;

  v_started_at := now() - interval '2 minutes';
  v_ended_at := v_started_at + interval '30 seconds';

  -- Synthetic prior usage leaves exactly 600 seconds before accounting for
  -- the expired active call. Both reservation channels must still count it.
  insert into public.vapi_call_usage (
    vapi_call_id, business_id, subscription_id, billing_period_start,
    billing_period_end, started_at, ended_at, duration_seconds,
    provider_cost_usd, call_type
  )
  values (
    'febily-retention-capacity-' || gen_random_uuid()::text,
    v_business_id,
    v_subscription_id,
    v_period_start,
    v_period_end,
    greatest(v_period_start, now() - interval '3 hours'),
    greatest(v_period_start, now() - interval '3 hours') + interval '2 hours 20 minutes',
    8400,
    0,
    'rollback-active-reservation-retention-fixture'
  );

  insert into public.vapi_call_reservations (
    vapi_call_id, business_id, subscription_id, billing_period_start,
    billing_period_end, reserved_seconds, status, started_at, expires_at, updated_at
  )
  values (
    v_old_call_id,
    v_business_id,
    v_subscription_id,
    v_period_start,
    v_period_end,
    600,
    'active',
    v_started_at,
    now() - interval '10 minutes',
    now() - interval '10 minutes'
  )
  returning id into v_old_reservation_id;

  insert into public.vapi_call_reservations (
    business_id, subscription_id, billing_period_start, billing_period_end,
    reserved_seconds, status, expires_at, updated_at
  )
  values (
    v_business_id,
    v_subscription_id,
    v_period_start,
    v_period_end,
    600,
    'reserved',
    now() - interval '10 minutes',
    now() - interval '10 minutes'
  )
  returning id into v_expired_reserved_id;

  v_snapshot := public.get_vapi_subscription_usage_snapshot(v_subscription_id, v_period_start);
  if (v_snapshot->>'used_seconds')::bigint <> 8400
    or (v_snapshot->>'reserved_seconds')::bigint <> 600 then
    raise exception 'Expired active reservation was not counted in the usage snapshot: %', v_snapshot;
  end if;

  v_browser_result := public.reserve_vapi_call_minutes(
    v_subscription_id,
    v_business_id,
    v_period_start,
    v_period_end,
    150
  );

  if v_browser_result->>'state' <> 'exhausted' then
    raise exception 'Browser reservation did not retain the expired active call against the 600-second allowance: %', v_browser_result;
  end if;

  update public.businesses
    set vapi_assistant_id = 'febily-retention-assistant-' || gen_random_uuid()::text,
        vapi_provisioning_status = 'provisioned',
        vapi_provisioned_at = now()
    where id = v_business_id;

  insert into public.business_vapi_phone_numbers (
    business_id, vapi_phone_number_id, phone_number, provider, status
  )
  values (
    v_business_id, v_phone_id, v_phone_number, 'twilio', 'active'
  );

  v_inbound_result := public.reserve_vapi_inbound_call_minutes(
    v_phone_id,
    v_phone_number,
    v_inbound_call_id,
    v_price_id,
    null,
    null
  );

  if v_inbound_result->>'state' <> 'exhausted' then
    raise exception 'Inbound reservation did not retain the expired active call against the 600-second allowance: %', v_inbound_result;
  end if;

  select status into v_old_status
    from public.vapi_call_reservations
    where id = v_old_reservation_id;
  select status into v_unstarted_status
    from public.vapi_call_reservations
    where id = v_expired_reserved_id;

  if v_old_status <> 'active' or v_unstarted_status <> 'released' then
    raise exception 'Reservation cleanup changed the wrong state: active %, expired unstarted %',
      v_old_status, v_unstarted_status;
  end if;

  -- A late authoritative provider record must still settle the expired active
  -- reservation and write its actual usage exactly once.
  v_settlement := public.record_vapi_call_usage_and_settle(
    v_old_reservation_id,
    v_old_call_id,
    v_business_id,
    v_subscription_id,
    v_period_start,
    v_period_end,
    v_started_at,
    v_ended_at,
    30,
    0::numeric,
    'rollback-active-reservation-retention-fixture'
  );

  select status into v_old_status
    from public.vapi_call_reservations
    where id = v_old_reservation_id;
  select count(*) into v_usage_rows
    from public.vapi_call_usage
    where vapi_call_id = v_old_call_id;

  if v_settlement->>'state' <> 'recorded'
    or v_settlement->>'reservation_settled' <> 'true'
    or v_old_status <> 'recorded'
    or v_usage_rows <> 1 then
    raise exception 'Late authoritative call settlement failed: result %, reservation %, usage rows %',
      v_settlement, v_old_status, v_usage_rows;
  end if;
end;
$active_reservation_retention_test$;

rollback;
