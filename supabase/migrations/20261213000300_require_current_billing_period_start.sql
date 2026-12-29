-- Febily: require the Paddle billing period to have started before reserving browser voice minutes.
-- Aligns the browser reservation RPC with the inbound-phone reservation guard.
-- Apply to Febily-Staging after migrations 003-007, then run the rollback-only test.

create or replace function public.reserve_vapi_call_minutes(
  p_subscription_id uuid,
  p_business_id uuid,
  p_billing_period_start timestamptz,
  p_billing_period_end timestamptz,
  p_included_minutes integer
)
returns jsonb
language plpgsql
security definer
set search_path = pg_catalog, public
as $$
declare
  v_subscription public.subscriptions%rowtype;
  v_used_seconds bigint;
  v_reserved_seconds bigint;
  v_remaining_seconds bigint;
  v_session_seconds integer;
  v_reservation_id uuid;
begin
  if p_subscription_id is null
    or p_business_id is null
    or p_billing_period_start is null
    or p_billing_period_end is null
    or p_billing_period_end <= p_billing_period_start
    or p_included_minutes is null
    or p_included_minutes not in (150, 600, 1200)
  then
    return jsonb_build_object('state', 'invalid');
  end if;

  select *
    into v_subscription
    from public.subscriptions
    where id = p_subscription_id
      and business_id = p_business_id
      and current_period_start = p_billing_period_start
      and current_period_end = p_billing_period_end
      and status = 'active'
      and current_period_start <= now()
      and current_period_end > now()
    for update;

  if not found then
    return jsonb_build_object('state', 'subscription_changed');
  end if;

  update public.vapi_call_reservations
    set status = 'released',
        updated_at = now()
    where subscription_id = p_subscription_id
      and status = 'reserved'
      and expires_at <= now();

  select coalesce(sum(duration_seconds), 0)
    into v_used_seconds
    from public.vapi_call_usage
    where subscription_id = p_subscription_id
      and billing_period_start = p_billing_period_start;

  select coalesce(sum(reserved_seconds), 0)
    into v_reserved_seconds
    from public.vapi_call_reservations
    where subscription_id = p_subscription_id
      and billing_period_start = p_billing_period_start
      and (
        status = 'active'
        or (status = 'reserved' and expires_at > now())
      );

  v_remaining_seconds := (p_included_minutes::bigint * 60)
    - v_used_seconds
    - v_reserved_seconds;

  -- Restricted Vapi browser JWTs only permit variableValues overrides.
  -- To enforce this limit server-side, every browser session uses the assistant's
  -- stored 10-minute maximum. Do not issue a token with less than 10 minutes
  -- reserved; any unused seconds are returned after the actual call is settled.
  if v_remaining_seconds < 600 then
    return jsonb_build_object(
      'state', 'exhausted',
      'remaining_seconds', greatest(0, v_remaining_seconds)
    );
  end if;

  v_session_seconds := 600;

  insert into public.vapi_call_reservations (
    business_id,
    subscription_id,
    billing_period_start,
    billing_period_end,
    reserved_seconds,
    status,
    expires_at
  )
  values (
    p_business_id,
    p_subscription_id,
    p_billing_period_start,
    p_billing_period_end,
    v_session_seconds,
    'reserved',
    now() + interval '15 minutes'
  )
  returning id into v_reservation_id;

  return jsonb_build_object(
    'state', 'reserved',
    'reservation_id', v_reservation_id,
    'max_duration_seconds', v_session_seconds,
    'remaining_seconds', greatest(0, v_remaining_seconds - v_session_seconds)
  );
end;
$$;

revoke all on function public.reserve_vapi_call_minutes(
  uuid, uuid, timestamptz, timestamptz, integer
) from public, anon, authenticated;
grant execute on function public.reserve_vapi_call_minutes(
  uuid, uuid, timestamptz, timestamptz, integer
) to service_role;

comment on function public.reserve_vapi_call_minutes(
  uuid, uuid, timestamptz, timestamptz, integer
) is
  'Reserves up to 10 minutes for a browser voice session only when the verified subscription is active and its Paddle billing period has already started and has not ended. Serializes browser and inbound reservations by locking the subscription row. Service-role only.';
