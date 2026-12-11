-- Febily: associate one Vapi inbound phone number with each business
-- and keep active call reservations fail-closed if a provider report is delayed.

alter table public.businesses
  add column if not exists vapi_phone_number_id text;

create unique index if not exists businesses_vapi_phone_number_id_unique
  on public.businesses (vapi_phone_number_id)
  where vapi_phone_number_id is not null;

comment on column public.businesses.vapi_phone_number_id is
  'Vapi phone-number resource ID routed to this business through the metered inbound assistant-request gate. Set only by the authenticated Vapi phone-number connection endpoint.';

-- Replace the browser reservation RPC so that only abandoned, not-yet-started
-- reservations expire automatically. Once a call is active, keep its allowance
-- reserved until its authenticated end-of-call report settles it. This prevents
-- a missing/failed report from silently returning minutes and allowing another
-- billable Vapi call to start without quota.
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



comment on function public.reserve_vapi_call_minutes(uuid, uuid, timestamptz, timestamptz, integer) is
  'Atomically reserves up to 10 included minutes before a browser call. Unstarted reservations expire; active calls remain reserved until the verified end-of-call report settles them.';


-- Reserve and bind inbound phone minutes in one database round-trip. The
-- assistant-request webhook has a strict 7.5-second response deadline.
create or replace function public.reserve_vapi_phone_call_minutes(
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

  -- The subscription row lock serializes all browser and phone reservations
  -- for this business. Recheck the call ID after the lock for idempotency.
  select *
    into v_existing
    from public.vapi_call_reservations
    where vapi_call_id = btrim(p_vapi_call_id)
    for update;

  if found then
    if v_existing.business_id = p_business_id
      and v_existing.subscription_id = p_subscription_id
      and v_existing.billing_period_start = p_billing_period_start
      and v_existing.billing_period_end = p_billing_period_end
      and (
        v_existing.status = 'active'
        or (v_existing.status = 'reserved' and v_existing.expires_at > now())
      )
    then
      return jsonb_build_object(
        'state', 'reserved',
        'reservation_id', v_existing.id,
        'max_duration_seconds', v_existing.reserved_seconds
      );
    end if;
    return jsonb_build_object('state', 'duplicate_call');
  end if;

  -- Only reservations that never reached an active call are auto-released.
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

  if v_remaining_seconds < 600 then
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
    started_at,
    expires_at
  )
  values (
    btrim(p_vapi_call_id),
    p_business_id,
    p_subscription_id,
    p_billing_period_start,
    p_billing_period_end,
    600,
    'reserved',
    null,
    now() + interval '15 minutes'
  )
  returning id into v_reservation_id;

  return jsonb_build_object(
    'state', 'reserved',
    'reservation_id', v_reservation_id,
    'max_duration_seconds', 600,
    'remaining_seconds', greatest(0, v_remaining_seconds - 600)
  );
exception
  when unique_violation then
    -- A concurrent duplicate call ID should never be allowed to create a
    -- second reservation. Reuse only the already-active reservation for this
    -- exact business; the caller still returns the same saved assistant.
    select *
      into v_existing
      from public.vapi_call_reservations
      where vapi_call_id = btrim(p_vapi_call_id);

    if found
      and v_existing.business_id = p_business_id
      and v_existing.subscription_id = p_subscription_id
      and v_existing.billing_period_start = p_billing_period_start
      and v_existing.billing_period_end = p_billing_period_end
      and (
        v_existing.status = 'active'
        or (v_existing.status = 'reserved' and v_existing.expires_at > now())
      )
    then
      return jsonb_build_object(
        'state', 'reserved',
        'reservation_id', v_existing.id,
        'max_duration_seconds', v_existing.reserved_seconds
      );
    end if;

    return jsonb_build_object('state', 'duplicate_call');
end;
$$;

revoke all on function public.reserve_vapi_phone_call_minutes(uuid, uuid, timestamptz, timestamptz, integer, text)
  from public, anon, authenticated;
grant execute on function public.reserve_vapi_phone_call_minutes(uuid, uuid, timestamptz, timestamptz, integer, text)
  to service_role;

comment on function public.reserve_vapi_phone_call_minutes(uuid, uuid, timestamptz, timestamptz, integer, text) is
  'Atomically reserves ten included minutes by inbound Vapi call ID before assistant selection. assistant.started activates the reservation; active reservations remain held until the authenticated end-of-call report is processed.';
