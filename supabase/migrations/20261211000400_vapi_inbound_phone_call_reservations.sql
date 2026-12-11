-- Febily: reserve customer minutes before Vapi starts an inbound phone assistant.
-- The reservation is keyed by Vapi's call ID so assistant.started and
-- end-of-call-report can activate and settle the same reservation.

create or replace function public.reserve_vapi_inbound_call_minutes(
  p_subscription_id uuid,
  p_business_id uuid,
  p_billing_period_start timestamptz,
  p_billing_period_end timestamptz,
  p_included_minutes integer,
  p_vapi_call_id text
)
returns jsonb
language plpgsql
security definer
set search_path = pg_catalog, public
as $$
declare
  v_subscription public.subscriptions%rowtype;
  v_existing public.vapi_call_reservations%rowtype;
  v_used_seconds bigint;
  v_reserved_seconds bigint;
  v_remaining_seconds bigint;
  v_reservation_id uuid;
  v_session_seconds integer := 600;
begin
  if p_subscription_id is null
    or p_business_id is null
    or p_billing_period_start is null
    or p_billing_period_end is null
    or p_billing_period_end <= p_billing_period_start
    or p_included_minutes is null
    or p_included_minutes not in (150, 600, 1200)
    or p_vapi_call_id is null
    or length(btrim(p_vapi_call_id)) < 1
    or length(btrim(p_vapi_call_id)) > 200
  then
    return jsonb_build_object('state', 'invalid');
  end if;

  -- Serialize every reservation for this subscription, including simultaneous
  -- inbound calls and browser sessions using reserve_vapi_call_minutes.
  select *
    into v_subscription
    from public.subscriptions
    where id = p_subscription_id
      and business_id = p_business_id
      and current_period_start = p_billing_period_start
      and current_period_end = p_billing_period_end
      and status = 'active'
      and current_period_end > now()
    for update;

  if not found then
    return jsonb_build_object('state', 'subscription_changed');
  end if;

  -- A repeated assistant-request for the same Vapi call must reuse its
  -- reservation rather than consume another ten minutes.
  select *
    into v_existing
    from public.vapi_call_reservations
    where vapi_call_id = btrim(p_vapi_call_id)
    for update;

  if found then
    if v_existing.business_id <> p_business_id
      or v_existing.subscription_id <> p_subscription_id
      or v_existing.billing_period_start <> p_billing_period_start
    then
      return jsonb_build_object('state', 'call_id_conflict');
    end if;

    if v_existing.status = 'active'
      or (v_existing.status = 'reserved' and v_existing.expires_at > now())
    then
      return jsonb_build_object(
        'state', 'reserved',
        'reservation_id', v_existing.id,
        'max_duration_seconds', v_existing.reserved_seconds
      );
    end if;

    return jsonb_build_object('state', 'call_already_processed');
  end if;

  -- Only abandoned reservations that never reached assistant.started expire.
  -- Active calls stay reserved until their authenticated usage report settles.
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

  if v_remaining_seconds < v_session_seconds then
    return jsonb_build_object(
      'state', 'exhausted',
      'remaining_seconds', greatest(0, v_remaining_seconds)
    );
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
  )
  values (
    btrim(p_vapi_call_id),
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

exception
  when unique_violation then
    -- Covers the extremely unlikely case that a duplicate call ID arrives
    -- concurrently through two different subscription locks.
    select *
      into v_existing
      from public.vapi_call_reservations
      where vapi_call_id = btrim(p_vapi_call_id);

    if found
      and v_existing.business_id = p_business_id
      and v_existing.subscription_id = p_subscription_id
      and v_existing.status in ('reserved', 'active')
      and (v_existing.status = 'active' or v_existing.expires_at > now())
    then
      return jsonb_build_object(
        'state', 'reserved',
        'reservation_id', v_existing.id,
        'max_duration_seconds', v_existing.reserved_seconds
      );
    end if;

    return jsonb_build_object('state', 'call_id_conflict');
end;
$$;

revoke all on function public.reserve_vapi_inbound_call_minutes(
  uuid, uuid, timestamptz, timestamptz, integer, text
) from public, anon, authenticated;

grant execute on function public.reserve_vapi_inbound_call_minutes(
  uuid, uuid, timestamptz, timestamptz, integer, text
) to service_role;

comment on function public.reserve_vapi_inbound_call_minutes(
  uuid, uuid, timestamptz, timestamptz, integer, text
) is
  'Atomically reserves ten included customer minutes by Vapi call ID before routing an inbound phone call to its assistant. Service-role only.';
