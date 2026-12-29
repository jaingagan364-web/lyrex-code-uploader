-- Febily staging-only test for the atomic dashboard usage snapshot.
-- Run after migration 20261214000100_atomic_dashboard_usage_snapshot.sql.
-- Synthetic usage/reservations are rolled back; no provider API calls are made.

begin;

create temporary table febily_dashboard_usage_snapshot_test (
  usage_delta_seconds bigint,
  live_reservation_delta_seconds bigint,
  expired_reserved_excluded boolean,
  expired_active_retained boolean,
  recorded_reservation_excluded boolean,
  service_role_can_execute boolean,
  authenticated_cannot_execute boolean,
  anon_cannot_execute boolean
);

do $$
declare
  v_phone public.business_vapi_phone_numbers%rowtype;
  v_subscription public.subscriptions%rowtype;
  v_subscription_count integer;
  v_call_id text := 'febily-dashboard-snapshot-' || gen_random_uuid()::text;
  v_started_at timestamptz;
  v_ended_at timestamptz;
  v_before jsonb;
  v_after_usage jsonb;
  v_after_live_reserved jsonb;
  v_after_expired_reserved jsonb;
  v_after_expired_active jsonb;
  v_after_recorded jsonb;
  v_used_delta bigint;
  v_reserved_delta bigint;
  v_expired_reserved_excluded boolean;
  v_expired_active_retained boolean;
  v_recorded_reservation_excluded boolean;
  v_service_role_can_execute boolean;
  v_authenticated_cannot_execute boolean;
  v_anon_cannot_execute boolean;
begin
  select *
    into v_phone
    from public.business_vapi_phone_numbers
    where phone_number = '+15413200014'
      and status = 'active';

  if not found then
    raise exception 'Active staging Vapi phone mapping +15413200014 was not found';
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
    raise exception 'Expected exactly one active current staging subscription, found %', v_subscription_count;
  end if;

  select *
    into v_subscription
    from public.subscriptions
    where business_id = v_phone.business_id
      and status = 'active'
      and paddle_subscription_id is not null
      and current_period_start <= now()
      and current_period_end > now();

  v_service_role_can_execute := has_function_privilege(
    'service_role',
    'public.get_vapi_subscription_usage_snapshot(uuid,timestamptz)',
    'EXECUTE'
  );
  v_authenticated_cannot_execute := not has_function_privilege(
    'authenticated',
    'public.get_vapi_subscription_usage_snapshot(uuid,timestamptz)',
    'EXECUTE'
  );
  v_anon_cannot_execute := not has_function_privilege(
    'anon',
    'public.get_vapi_subscription_usage_snapshot(uuid,timestamptz)',
    'EXECUTE'
  );

  if not v_service_role_can_execute
    or not v_authenticated_cannot_execute
    or not v_anon_cannot_execute
  then
    raise exception
      'Dashboard snapshot RPC permissions failed: service role %, authenticated blocked %, anon blocked %',
      v_service_role_can_execute,
      v_authenticated_cannot_execute,
      v_anon_cannot_execute;
  end if;

  v_before := public.get_vapi_subscription_usage_snapshot(
    v_subscription.id,
    v_subscription.current_period_start
  );

  v_started_at := greatest(
    v_subscription.current_period_start,
    now() - interval '2 minutes'
  );
  v_ended_at := v_started_at + interval '37 seconds';

  if v_ended_at >= v_subscription.current_period_end then
    raise exception 'Current staging billing period is too short for dashboard snapshot test';
  end if;

  insert into public.vapi_call_usage (
    vapi_call_id,
    business_id,
    subscription_id,
    billing_period_start,
    billing_period_end,
    started_at,
    ended_at,
    duration_seconds,
    provider_cost_usd,
    call_type
  )
  values (
    v_call_id,
    v_phone.business_id,
    v_subscription.id,
    v_subscription.current_period_start,
    v_subscription.current_period_end,
    v_started_at,
    v_ended_at,
    37,
    0::numeric,
    'rollback-dashboard-snapshot-test'
  );

  v_after_usage := public.get_vapi_subscription_usage_snapshot(
    v_subscription.id,
    v_subscription.current_period_start
  );

  -- One live reserved row: must be counted.
  insert into public.vapi_call_reservations (
    business_id, subscription_id, billing_period_start, billing_period_end,
    reserved_seconds, status, expires_at
  )
  values (
    v_phone.business_id, v_subscription.id,
    v_subscription.current_period_start, v_subscription.current_period_end,
    120, 'reserved', now() + interval '15 minutes'
  );

  v_after_live_reserved := public.get_vapi_subscription_usage_snapshot(
    v_subscription.id,
    v_subscription.current_period_start
  );

  -- Expired but never activated: must not be counted.
  insert into public.vapi_call_reservations (
    business_id, subscription_id, billing_period_start, billing_period_end,
    reserved_seconds, status, expires_at
  )
  values (
    v_phone.business_id, v_subscription.id,
    v_subscription.current_period_start, v_subscription.current_period_end,
    240, 'reserved', now() - interval '1 minute'
  );

  v_after_expired_reserved := public.get_vapi_subscription_usage_snapshot(
    v_subscription.id,
    v_subscription.current_period_start
  );

  -- Active call: retain its reservation even if its nominal expiry has passed.
  insert into public.vapi_call_reservations (
    business_id, subscription_id, billing_period_start, billing_period_end,
    reserved_seconds, status, expires_at
  )
  values (
    v_phone.business_id, v_subscription.id,
    v_subscription.current_period_start, v_subscription.current_period_end,
    360, 'active', now() - interval '1 minute'
  );

  v_after_expired_active := public.get_vapi_subscription_usage_snapshot(
    v_subscription.id,
    v_subscription.current_period_start
  );

  -- Settled calls are represented in usage, not in live reservations.
  insert into public.vapi_call_reservations (
    business_id, subscription_id, billing_period_start, billing_period_end,
    reserved_seconds, status, expires_at
  )
  values (
    v_phone.business_id, v_subscription.id,
    v_subscription.current_period_start, v_subscription.current_period_end,
    480, 'recorded', now() - interval '1 minute'
  );

  v_after_recorded := public.get_vapi_subscription_usage_snapshot(
    v_subscription.id,
    v_subscription.current_period_start
  );

  v_used_delta :=
    (v_after_recorded->>'used_seconds')::bigint
    - (v_before->>'used_seconds')::bigint;
  v_reserved_delta :=
    (v_after_recorded->>'reserved_seconds')::bigint
    - (v_before->>'reserved_seconds')::bigint;

  v_expired_reserved_excluded :=
    (v_after_expired_reserved->>'reserved_seconds')::bigint
    = (v_after_live_reserved->>'reserved_seconds')::bigint;
  v_expired_active_retained :=
    (v_after_expired_active->>'reserved_seconds')::bigint
    - (v_after_expired_reserved->>'reserved_seconds')::bigint
    = 360;
  v_recorded_reservation_excluded :=
    (v_after_recorded->>'reserved_seconds')::bigint
    = (v_after_expired_active->>'reserved_seconds')::bigint;

  if v_used_delta <> 37
    or v_reserved_delta <> 480
    or not v_expired_reserved_excluded
    or not v_expired_active_retained
    or not v_recorded_reservation_excluded
  then
    raise exception
      'Dashboard usage snapshot mismatch: used delta %, reserved delta %, expired reserved excluded %, expired active retained %, recorded excluded %',
      v_used_delta,
      v_reserved_delta,
      v_expired_reserved_excluded,
      v_expired_active_retained,
      v_recorded_reservation_excluded;
  end if;

  insert into febily_dashboard_usage_snapshot_test values (
    v_used_delta,
    v_reserved_delta,
    v_expired_reserved_excluded,
    v_expired_active_retained,
    v_recorded_reservation_excluded,
    v_service_role_can_execute,
    v_authenticated_cannot_execute,
    v_anon_cannot_execute
  );
end
$$;

select * from febily_dashboard_usage_snapshot_test;

rollback;
