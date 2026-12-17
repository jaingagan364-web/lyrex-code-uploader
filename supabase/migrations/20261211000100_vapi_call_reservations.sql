-- Reserve the customer's remaining included minutes before a browser call starts.
-- This serializes concurrent browser tabs against the subscription row.

create table if not exists public.vapi_call_reservations (
  id uuid primary key default gen_random_uuid(),
  vapi_call_id text unique,
  business_id uuid not null references public.businesses(id) on delete cascade,
  subscription_id uuid not null references public.subscriptions(id) on delete cascade,
  billing_period_start timestamptz not null,
  billing_period_end timestamptz not null,
  reserved_seconds integer not null check (reserved_seconds between 10 and 600),
  status text not null default 'reserved'
    check (status in ('reserved', 'active', 'recorded', 'released')),
  started_at timestamptz,
  expires_at timestamptz not null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint vapi_call_reservations_period_valid check (billing_period_end > billing_period_start)
);

create index if not exists vapi_call_reservations_active_period_idx
  on public.vapi_call_reservations (subscription_id, billing_period_start, status, expires_at);

alter table public.vapi_call_reservations enable row level security;
revoke all on table public.vapi_call_reservations from anon, authenticated;
grant all on table public.vapi_call_reservations to service_role;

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
      and status in ('reserved', 'active')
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
      and status in ('reserved', 'active')
      and expires_at > now();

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

create or replace function public.activate_vapi_call_reservation(
  p_reservation_id uuid,
  p_vapi_call_id text
)
returns boolean
language plpgsql
security definer
set search_path = pg_catalog, public
as $$
declare
  v_updated integer;
begin
  if p_reservation_id is null
    or p_vapi_call_id is null
    or length(btrim(p_vapi_call_id)) < 1
    or length(btrim(p_vapi_call_id)) > 200
  then
    return false;
  end if;

  update public.vapi_call_reservations
    set vapi_call_id = btrim(p_vapi_call_id),
        status = 'active',
        started_at = coalesce(started_at, now()),
        expires_at = now() + interval '20 minutes',
        updated_at = now()
    where id = p_reservation_id
      and (
        (status = 'reserved' and expires_at > now())
        or (status = 'active' and vapi_call_id = btrim(p_vapi_call_id))
      );

  get diagnostics v_updated = row_count;
  return v_updated = 1;
end;
$$;

create or replace function public.settle_vapi_call_reservation(
  p_reservation_id uuid,
  p_vapi_call_id text
)
returns boolean
language plpgsql
security definer
set search_path = pg_catalog, public
as $$
declare
  v_updated integer;
begin
  if p_reservation_id is null or p_vapi_call_id is null then
    return false;
  end if;

  update public.vapi_call_reservations
    set status = 'recorded',
        expires_at = now(),
        updated_at = now()
    where id = p_reservation_id
      and vapi_call_id = p_vapi_call_id
      and status in ('active', 'recorded');

  get diagnostics v_updated = row_count;
  return v_updated = 1;
end;
$$;

revoke all on function public.reserve_vapi_call_minutes(uuid, uuid, timestamptz, timestamptz, integer)
  from public, anon, authenticated;
revoke all on function public.activate_vapi_call_reservation(uuid, text)
  from public, anon, authenticated;
revoke all on function public.settle_vapi_call_reservation(uuid, text)
  from public, anon, authenticated;

grant execute on function public.reserve_vapi_call_minutes(uuid, uuid, timestamptz, timestamptz, integer)
  to service_role;
grant execute on function public.activate_vapi_call_reservation(uuid, text)
  to service_role;
grant execute on function public.settle_vapi_call_reservation(uuid, text)
  to service_role;

comment on table public.vapi_call_reservations is
  'Short-lived per-customer Vapi call reservations. Active reservations reduce remaining plan seconds so simultaneous browser tabs cannot claim the same allowance; service-role only.';
