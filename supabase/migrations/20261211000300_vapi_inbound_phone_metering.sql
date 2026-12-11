-- Febily: map inbound Vapi numbers to businesses and reserve included minutes
-- before Vapi is allowed to start the business assistant.
--
-- Apply to Preview/staging before connecting a phone number. Existing browser
-- reservations and this inbound-phone RPC share the same subscription row lock.

create table if not exists public.business_vapi_phone_numbers (
  id uuid primary key default gen_random_uuid(),
  business_id uuid not null references public.businesses(id) on delete cascade,
  vapi_phone_number_id text not null unique
    check (length(btrim(vapi_phone_number_id)) between 1 and 200),
  phone_number text not null unique
    check (left(phone_number, 1) = '+' and substring(phone_number from 2) ~ '^[1-9][0-9]{7,14}$'),
  provider text not null
    check (provider in ('vapi', 'twilio', 'byo-phone-number', 'vonage', 'telnyx')),
  status text not null default 'pending'
    check (status in ('pending', 'active', 'disabled')),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists business_vapi_phone_numbers_business_status_idx
  on public.business_vapi_phone_numbers (business_id, status);

-- The first release supports one active Vapi number per business. Old numbers
-- can be disabled before a replacement is linked.
create unique index if not exists business_vapi_phone_numbers_one_active_per_business
  on public.business_vapi_phone_numbers (business_id)
  where status = 'active';

alter table public.business_vapi_phone_numbers enable row level security;
revoke all on table public.business_vapi_phone_numbers from anon, authenticated;
grant all on table public.business_vapi_phone_numbers to service_role;

create or replace function public.reserve_vapi_inbound_call_minutes(
  p_vapi_phone_number_id text,
  p_phone_number text,
  p_vapi_call_id text,
  p_starter_price_id text,
  p_growth_price_id text,
  p_premium_price_id text
)
returns jsonb
language plpgsql
security definer
set search_path = pg_catalog, public
as $$
declare
  v_phone public.business_vapi_phone_numbers%rowtype;
  v_business public.businesses%rowtype;
  v_subscription public.subscriptions%rowtype;
  v_subscription_count integer;
  v_existing public.vapi_call_reservations%rowtype;
  v_used_seconds bigint;
  v_reserved_seconds bigint;
  v_remaining_seconds bigint;
  v_included_minutes integer;
  v_session_seconds integer;
  v_reservation_id uuid;
begin
  if p_vapi_call_id is null
    or length(btrim(p_vapi_call_id)) < 1
    or length(btrim(p_vapi_call_id)) > 200
    or (
      nullif(btrim(p_vapi_phone_number_id), '') is null
      and nullif(btrim(p_phone_number), '') is null
    )
  then
    return jsonb_build_object('state', 'invalid');
  end if;

  if nullif(btrim(p_vapi_phone_number_id), '') is not null then
    select *
      into v_phone
      from public.business_vapi_phone_numbers
      where vapi_phone_number_id = btrim(p_vapi_phone_number_id)
        and status = 'active'
        and (
          nullif(btrim(p_phone_number), '') is null
          or phone_number = btrim(p_phone_number)
        )
      for share;
  else
    select *
      into v_phone
      from public.business_vapi_phone_numbers
      where phone_number = btrim(p_phone_number)
        and status = 'active'
      for share;
  end if;

  if not found then
    return jsonb_build_object('state', 'phone_not_linked');
  end if;

  select *
    into v_business
    from public.businesses
    where id = v_phone.business_id;

  if not found
    or v_business.vapi_provisioning_status <> 'provisioned'
    or nullif(btrim(v_business.vapi_assistant_id), '') is null
  then
    return jsonb_build_object('state', 'assistant_not_ready');
  end if;

  -- Lock every eligible subscription row before counting. This prevents a
  -- concurrent Paddle renewal/change from making a previous count stale.
  perform id
    from public.subscriptions
    where business_id = v_business.id
      and user_id = v_business.owner_id
      and status = 'active'
      and paddle_subscription_id is not null
      and current_period_start <= now()
      and current_period_end > now()
    order by id
    for update;

  get diagnostics v_subscription_count = row_count;

  if v_subscription_count <> 1 then
    return jsonb_build_object(
      'state',
      case when v_subscription_count = 0 then 'subscription_unavailable' else 'subscription_ambiguous' end
    );
  end if;

  select *
    into v_subscription
    from public.subscriptions
    where business_id = v_business.id
      and user_id = v_business.owner_id
      and status = 'active'
      and paddle_subscription_id is not null
      and current_period_start <= now()
      and current_period_end > now()
    for update;

  if not found
    or v_subscription.current_period_start is null
    or v_subscription.current_period_end is null
    or v_subscription.current_period_end <= v_subscription.current_period_start
  then
    return jsonb_build_object('state', 'billing_period_unavailable');
  end if;

  v_included_minutes := case
    when nullif(p_starter_price_id, '') is not null and v_subscription.price_id = p_starter_price_id then 150
    when nullif(p_growth_price_id, '') is not null and v_subscription.price_id = p_growth_price_id then 600
    when nullif(p_premium_price_id, '') is not null and v_subscription.price_id = p_premium_price_id then 1200
    else null
  end;

  if v_included_minutes is null then
    return jsonb_build_object('state', 'plan_unrecognized');
  end if;

  -- Vapi can retry an assistant-request after a network interruption. Reuse
  -- the original reservation for this call ID instead of charging capacity twice.
  select *
    into v_existing
    from public.vapi_call_reservations
    where vapi_call_id = btrim(p_vapi_call_id)
    for update;

  if found then
    if v_existing.business_id <> v_business.id
      or v_existing.subscription_id <> v_subscription.id
    then
      return jsonb_build_object('state', 'call_id_conflict');
    end if;

    if v_existing.status in ('reserved', 'active')
      and v_existing.expires_at > now()
    then
      return jsonb_build_object(
        'state', v_existing.status,
        'reservation_id', v_existing.id,
        'business_id', v_business.id,
        'assistant_id', v_business.vapi_assistant_id,
        'max_duration_seconds', v_existing.reserved_seconds,
        'reused', true
      );
    end if;

    return jsonb_build_object('state', 'call_already_used');
  end if;

  -- Expired reservations do not reduce the customer's remaining allowance.
  update public.vapi_call_reservations
    set status = 'released',
        updated_at = now()
    where subscription_id = v_subscription.id
      and billing_period_start = v_subscription.current_period_start
      and status in ('reserved', 'active')
      and expires_at <= now();

  select coalesce(sum(duration_seconds), 0)
    into v_used_seconds
    from public.vapi_call_usage
    where subscription_id = v_subscription.id
      and billing_period_start = v_subscription.current_period_start;

  select coalesce(sum(reserved_seconds), 0)
    into v_reserved_seconds
    from public.vapi_call_reservations
    where subscription_id = v_subscription.id
      and billing_period_start = v_subscription.current_period_start
      and status in ('reserved', 'active')
      and expires_at > now();

  v_remaining_seconds := (v_included_minutes::bigint * 60)
    - v_used_seconds
    - v_reserved_seconds;

  -- The saved assistant has a 10-minute maximum. Reserve no more than
  -- the customer's remaining included seconds and pass that exact duration
  -- as a per-call override. This allows a final shorter call without overrun.
  if v_remaining_seconds < 10 then
    return jsonb_build_object(
      'state', 'exhausted',
      'remaining_seconds', greatest(0, v_remaining_seconds)
    );
  end if;

  v_session_seconds := least(600, v_remaining_seconds)::integer;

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
    v_business.id,
    v_subscription.id,
    v_subscription.current_period_start,
    v_subscription.current_period_end,
    v_session_seconds,
    'reserved',
    now() + interval '15 minutes'
  )
  returning id into v_reservation_id;

  return jsonb_build_object(
    'state', 'reserved',
    'reservation_id', v_reservation_id,
    'business_id', v_business.id,
    'assistant_id', v_business.vapi_assistant_id,
    'max_duration_seconds', v_session_seconds,
    'remaining_seconds', greatest(0, v_remaining_seconds - 600),
    'reused', false
  );
end;
$$;

revoke all on function public.reserve_vapi_inbound_call_minutes(text, text, text, text, text, text)
  from public, anon, authenticated;
grant execute on function public.reserve_vapi_inbound_call_minutes(text, text, text, text, text, text)
  to service_role;

comment on table public.business_vapi_phone_numbers is
  'Server-managed mapping from a Vapi phone number to exactly one Febily business. Only active mappings can route inbound calls; service-role only.';
comment on function public.reserve_vapi_inbound_call_minutes(text, text, text, text, text, text) is
  'Atomically resolves an active Vapi phone-number mapping and reserves 10 minutes against its single current Paddle subscription before the inbound assistant is selected. Idempotent by Vapi call ID; service-role only.';
),
  provider text not null
    check (provider in ('vapi', 'twilio', 'byo-phone-number', 'vonage', 'telnyx')),
  status text not null default 'pending'
    check (status in ('pending', 'active', 'disabled')),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists business_vapi_phone_numbers_business_status_idx
  on public.business_vapi_phone_numbers (business_id, status);

-- The first release supports one active Vapi number per business. Old numbers
-- can be disabled before a replacement is linked.
create unique index if not exists business_vapi_phone_numbers_one_active_per_business
  on public.business_vapi_phone_numbers (business_id)
  where status = 'active';

alter table public.business_vapi_phone_numbers enable row level security;
revoke all on table public.business_vapi_phone_numbers from anon, authenticated;
grant all on table public.business_vapi_phone_numbers to service_role;

create or replace function public.reserve_vapi_inbound_call_minutes(
  p_vapi_phone_number_id text,
  p_phone_number text,
  p_vapi_call_id text,
  p_starter_price_id text,
  p_growth_price_id text,
  p_premium_price_id text
)
returns jsonb
language plpgsql
security definer
set search_path = pg_catalog, public
as $$
declare
  v_phone public.business_vapi_phone_numbers%rowtype;
  v_business public.businesses%rowtype;
  v_subscription public.subscriptions%rowtype;
  v_subscription_count integer;
  v_existing public.vapi_call_reservations%rowtype;
  v_used_seconds bigint;
  v_reserved_seconds bigint;
  v_remaining_seconds bigint;
  v_included_minutes integer;
  v_reservation_id uuid;
begin
  if p_vapi_call_id is null
    or length(btrim(p_vapi_call_id)) < 1
    or length(btrim(p_vapi_call_id)) > 200
    or (
      nullif(btrim(p_vapi_phone_number_id), '') is null
      and nullif(btrim(p_phone_number), '') is null
    )
  then
    return jsonb_build_object('state', 'invalid');
  end if;

  if nullif(btrim(p_vapi_phone_number_id), '') is not null then
    select *
      into v_phone
      from public.business_vapi_phone_numbers
      where vapi_phone_number_id = btrim(p_vapi_phone_number_id)
        and status = 'active'
        and (
          nullif(btrim(p_phone_number), '') is null
          or phone_number = btrim(p_phone_number)
        )
      for share;
  else
    select *
      into v_phone
      from public.business_vapi_phone_numbers
      where phone_number = btrim(p_phone_number)
        and status = 'active'
      for share;
  end if;

  if not found then
    return jsonb_build_object('state', 'phone_not_linked');
  end if;

  select *
    into v_business
    from public.businesses
    where id = v_phone.business_id;

  if not found
    or v_business.vapi_provisioning_status <> 'provisioned'
    or nullif(btrim(v_business.vapi_assistant_id), '') is null
  then
    return jsonb_build_object('state', 'assistant_not_ready');
  end if;

  -- Lock every eligible subscription row before counting. This prevents a
  -- concurrent Paddle renewal/change from making a previous count stale.
  perform id
    from public.subscriptions
    where business_id = v_business.id
      and user_id = v_business.owner_id
      and status = 'active'
      and paddle_subscription_id is not null
      and current_period_start <= now()
      and current_period_end > now()
    order by id
    for update;

  get diagnostics v_subscription_count = row_count;

  if v_subscription_count <> 1 then
    return jsonb_build_object(
      'state',
      case when v_subscription_count = 0 then 'subscription_unavailable' else 'subscription_ambiguous' end
    );
  end if;

  select *
    into v_subscription
    from public.subscriptions
    where business_id = v_business.id
      and user_id = v_business.owner_id
      and status = 'active'
      and paddle_subscription_id is not null
      and current_period_start <= now()
      and current_period_end > now()
    for update;

  if not found
    or v_subscription.current_period_start is null
    or v_subscription.current_period_end is null
    or v_subscription.current_period_end <= v_subscription.current_period_start
  then
    return jsonb_build_object('state', 'billing_period_unavailable');
  end if;

  v_included_minutes := case
    when nullif(p_starter_price_id, '') is not null and v_subscription.price_id = p_starter_price_id then 150
    when nullif(p_growth_price_id, '') is not null and v_subscription.price_id = p_growth_price_id then 600
    when nullif(p_premium_price_id, '') is not null and v_subscription.price_id = p_premium_price_id then 1200
    else null
  end;

  if v_included_minutes is null then
    return jsonb_build_object('state', 'plan_unrecognized');
  end if;

  -- Vapi can retry an assistant-request after a network interruption. Reuse
  -- the original reservation for this call ID instead of charging capacity twice.
  select *
    into v_existing
    from public.vapi_call_reservations
    where vapi_call_id = btrim(p_vapi_call_id)
    for update;

  if found then
    if v_existing.business_id <> v_business.id
      or v_existing.subscription_id <> v_subscription.id
    then
      return jsonb_build_object('state', 'call_id_conflict');
    end if;

    if v_existing.status in ('reserved', 'active')
      and v_existing.expires_at > now()
    then
      return jsonb_build_object(
        'state', v_existing.status,
        'reservation_id', v_existing.id,
        'business_id', v_business.id,
        'assistant_id', v_business.vapi_assistant_id,
        'max_duration_seconds', v_existing.reserved_seconds,
        'reused', true
      );
    end if;

    return jsonb_build_object('state', 'call_already_used');
  end if;

  -- Expired reservations do not reduce the customer's remaining allowance.
  update public.vapi_call_reservations
    set status = 'released',
        updated_at = now()
    where subscription_id = v_subscription.id
      and billing_period_start = v_subscription.current_period_start
      and status in ('reserved', 'active')
      and expires_at <= now();

  select coalesce(sum(duration_seconds), 0)
    into v_used_seconds
    from public.vapi_call_usage
    where subscription_id = v_subscription.id
      and billing_period_start = v_subscription.current_period_start;

  select coalesce(sum(reserved_seconds), 0)
    into v_reserved_seconds
    from public.vapi_call_reservations
    where subscription_id = v_subscription.id
      and billing_period_start = v_subscription.current_period_start
      and status in ('reserved', 'active')
      and expires_at > now();

  v_remaining_seconds := (v_included_minutes::bigint * 60)
    - v_used_seconds
    - v_reserved_seconds;

  -- Every saved Febily assistant is capped at 600 seconds. A full 10-minute
  -- reservation is required before the assistant can be selected.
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
    expires_at
  )
  values (
    btrim(p_vapi_call_id),
    v_business.id,
    v_subscription.id,
    v_subscription.current_period_start,
    v_subscription.current_period_end,
    600,
    'reserved',
    now() + interval '15 minutes'
  )
  returning id into v_reservation_id;

  return jsonb_build_object(
    'state', 'reserved',
    'reservation_id', v_reservation_id,
    'business_id', v_business.id,
    'assistant_id', v_business.vapi_assistant_id,
    'max_duration_seconds', 600,
    'remaining_seconds', greatest(0, v_remaining_seconds - 600),
    'reused', false
  );
end;
$$;

revoke all on function public.reserve_vapi_inbound_call_minutes(text, text, text, text, text, text)
  from public, anon, authenticated;
grant execute on function public.reserve_vapi_inbound_call_minutes(text, text, text, text, text, text)
  to service_role;

comment on table public.business_vapi_phone_numbers is
  'Server-managed mapping from a Vapi phone number to exactly one Febily business. Only active mappings can route inbound calls; service-role only.';
comment on function public.reserve_vapi_inbound_call_minutes(text, text, text, text, text, text) is
  'Atomically resolves an active Vapi phone-number mapping and reserves 10 minutes against its single current Paddle subscription before the inbound assistant is selected. Idempotent by Vapi call ID; service-role only.';
