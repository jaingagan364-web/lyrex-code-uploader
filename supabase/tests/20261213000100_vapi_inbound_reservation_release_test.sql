-- Febily staging-only verification for inbound assistant-request cleanup.
-- Run after migration 20261213000100_vapi_inbound_reservation_release.sql.
-- Uses synthetic call IDs and rolls all rows back; no provider request is made.

begin;

create temporary table febily_inbound_release_test (
  reserved_state_after text,
  active_state_after text,
  first_release_result boolean,
  repeat_release_result boolean,
  active_release_result boolean
);

do $$
declare
  v_subscription public.subscriptions%rowtype;
  v_reserved_call_id text := gen_random_uuid()::text;
  v_active_call_id text := gen_random_uuid()::text;
  v_first_release boolean;
  v_repeat_release boolean;
  v_active_release boolean;
  v_reserved_state text;
  v_active_state text;
begin
  select *
    into v_subscription
    from public.subscriptions
    where status = 'active'
      and paddle_subscription_id is not null
      and current_period_start is not null
      and current_period_end > now()
      and business_id is not null
    order by updated_at desc
    limit 1;

  if not found then
    raise exception 'No active staging subscription with a valid billing period was found';
  end if;

  insert into public.vapi_call_reservations (
    vapi_call_id,
    business_id,
    subscription_id,
    billing_period_start,
    billing_period_end,
    reserved_seconds,
    status,
    expires_at
  ) values (
    v_reserved_call_id,
    v_subscription.business_id,
    v_subscription.id,
    v_subscription.current_period_start,
    v_subscription.current_period_end,
    600,
    'reserved',
    now() + interval '15 minutes'
  );

  insert into public.vapi_call_reservations (
    vapi_call_id,
    business_id,
    subscription_id,
    billing_period_start,
    billing_period_end,
    reserved_seconds,
    status,
    started_at,
    expires_at
  ) values (
    v_active_call_id,
    v_subscription.business_id,
    v_subscription.id,
    v_subscription.current_period_start,
    v_subscription.current_period_end,
    600,
    'active',
    now(),
    now() + interval '20 minutes'
  );

  v_first_release := public.release_vapi_inbound_call_reservation(v_reserved_call_id);
  v_repeat_release := public.release_vapi_inbound_call_reservation(v_reserved_call_id);
  v_active_release := public.release_vapi_inbound_call_reservation(v_active_call_id);

  select status into v_reserved_state
    from public.vapi_call_reservations
    where vapi_call_id = v_reserved_call_id;

  select status into v_active_state
    from public.vapi_call_reservations
    where vapi_call_id = v_active_call_id;

  if v_first_release is distinct from true
    or v_repeat_release is distinct from false
    or v_active_release is distinct from false
    or v_reserved_state <> 'released'
    or v_active_state <> 'active'
  then
    raise exception
      'Inbound release test failed: first %, repeat %, active %, states % / %',
      v_first_release,
      v_repeat_release,
      v_active_release,
      v_reserved_state,
      v_active_state;
  end if;

  insert into febily_inbound_release_test values (
    v_reserved_state,
    v_active_state,
    v_first_release,
    v_repeat_release,
    v_active_release
  );
end
$$;

select * from febily_inbound_release_test;

rollback;
