-- Febily: metered browser voice sessions backed by Vapi end-of-call reports.
-- Browser calls are reserved before a Vapi token is issued, capped to the
-- remaining plan allowance, and charged only from Vapi's server-side call report.

alter table public.subscriptions
  add column if not exists current_period_start timestamptz;

update public.subscriptions
  set current_period_start = current_period_end - interval '1 month'
  where current_period_start is null
    and current_period_end is not null;

create table if not exists public.vapi_browser_sessions (
  id uuid primary key,
  user_id uuid not null references auth.users(id) on delete cascade,
  business_id uuid not null references public.businesses(id) on delete cascade,
  subscription_id uuid not null references public.subscriptions(id) on delete cascade,
  billing_period_start timestamptz not null,
  billing_period_end timestamptz not null,
  status text not null default 'reserved'
    check (status in ('reserved', 'completed', 'cancelled', 'expired')),
  call_id text unique,
  expires_at timestamptz not null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create unique index if not exists vapi_browser_sessions_one_active_per_subscription
  on public.vapi_browser_sessions (subscription_id)
  where status = 'reserved';

create index if not exists vapi_browser_sessions_expiry_idx
  on public.vapi_browser_sessions (expires_at)
  where status = 'reserved';

create table if not exists public.vapi_call_usage (
  call_id text primary key,
  browser_session_id uuid not null unique
    references public.vapi_browser_sessions(id) on delete restrict,
  user_id uuid not null references auth.users(id) on delete cascade,
  business_id uuid not null references public.businesses(id) on delete cascade,
  subscription_id uuid not null references public.subscriptions(id) on delete restrict,
  billing_period_start timestamptz not null,
  billing_period_end timestamptz not null,
  started_at timestamptz not null,
  ended_at timestamptz not null,
  duration_seconds integer not null check (duration_seconds >= 0),
  billed_minutes integer not null check (billed_minutes >= 0),
  vapi_cost_usd numeric(12, 6) check (vapi_cost_usd is null or vapi_cost_usd >= 0),
  created_at timestamptz not null default now(),
  constraint vapi_call_usage_valid_duration check (ended_at >= started_at)
);

create index if not exists vapi_call_usage_subscription_period_idx
  on public.vapi_call_usage (subscription_id, billing_period_start, billing_period_end);

alter table public.vapi_browser_sessions enable row level security;
alter table public.vapi_call_usage enable row level security;

revoke all on table public.vapi_browser_sessions from anon, authenticated;
revoke all on table public.vapi_call_usage from anon, authenticated;
grant all on table public.vapi_browser_sessions to service_role;
grant all on table public.vapi_call_usage to service_role;

create or replace function public.reserve_vapi_browser_session(
  p_session_id uuid,
  p_user_id uuid,
  p_business_id uuid,
  p_subscription_id uuid,
  p_plan_limit_minutes integer
)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_subscription public.subscriptions%rowtype;
  v_period_start timestamptz;
  v_period_end timestamptz;
  v_used_minutes integer;
  v_remaining_minutes integer;
begin
  if p_session_id is null
     or p_user_id is null
     or p_business_id is null
     or p_subscription_id is null
     or p_plan_limit_minutes is null
     or p_plan_limit_minutes < 1
     or p_plan_limit_minutes > 10000 then
    return jsonb_build_object('accepted', false, 'reason', 'invalid_request');
  end if;

  select *
    into v_subscription
    from public.subscriptions
    where id = p_subscription_id
      and user_id = p_user_id
      and business_id = p_business_id
      and status = 'active'
      and paddle_subscription_id is not null
      and current_period_end > now()
    for update;

  if not found then
    return jsonb_build_object('accepted', false, 'reason', 'subscription_not_active');
  end if;

  v_period_end := v_subscription.current_period_end;
  v_period_start := coalesce(
    v_subscription.current_period_start,
    v_subscription.current_period_end - interval '1 month'
  );

  update public.vapi_browser_sessions
    set status = 'expired',
        updated_at = now()
    where subscription_id = p_subscription_id
      and status = 'reserved'
      and expires_at <= now();

  if exists (
    select 1
      from public.vapi_browser_sessions
      where subscription_id = p_subscription_id
        and status = 'reserved'
        and expires_at > now()
  ) then
    return jsonb_build_object('accepted', false, 'reason', 'session_already_active');
  end if;

  select coalesce(sum(billed_minutes), 0)::integer
    into v_used_minutes
    from public.vapi_call_usage
    where subscription_id = p_subscription_id
      and billing_period_start = v_period_start
      and billing_period_end = v_period_end;

  v_remaining_minutes := p_plan_limit_minutes - v_used_minutes;
  if v_remaining_minutes <= 0 then
    return jsonb_build_object(
      'accepted', false,
      'reason', 'monthly_minutes_exhausted',
      'included_minutes', p_plan_limit_minutes,
      'used_minutes', v_used_minutes,
      'remaining_minutes', 0
    );
  end if;

  insert into public.vapi_browser_sessions (
    id,
    user_id,
    business_id,
    subscription_id,
    billing_period_start,
    billing_period_end,
    status,
    expires_at
  )
  values (
    p_session_id,
    p_user_id,
    p_business_id,
    p_subscription_id,
    v_period_start,
    v_period_end,
    'reserved',
    now() + interval '30 minutes'
  );

  return jsonb_build_object(
    'accepted', true,
    'session_id', p_session_id,
    'included_minutes', p_plan_limit_minutes,
    'used_minutes', v_used_minutes,
    'remaining_minutes', v_remaining_minutes,
    'max_duration_seconds', least(greatest(v_remaining_minutes * 60 - 1, 1), 900)
  );
end;
$$;

create or replace function public.cancel_vapi_browser_session(
  p_session_id uuid,
  p_user_id uuid
)
returns boolean
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_updated_id uuid;
begin
  update public.vapi_browser_sessions
    set status = 'cancelled',
        updated_at = now()
    where id = p_session_id
      and user_id = p_user_id
      and status = 'reserved'
  returning id into v_updated_id;

  return v_updated_id is not null;
end;
$$;

create or replace function public.record_vapi_browser_call_usage(
  p_session_id uuid,
  p_call_id text,
  p_assistant_id text,
  p_started_at timestamptz,
  p_ended_at timestamptz,
  p_vapi_cost_usd numeric default null
)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_session public.vapi_browser_sessions%rowtype;
  v_business public.businesses%rowtype;
  v_duration_seconds integer;
  v_billed_minutes integer;
  v_inserted_call_id text;
begin
  if p_session_id is null
     or p_call_id is null
     or length(trim(p_call_id)) = 0
     or p_assistant_id is null
     or p_started_at is null
     or p_ended_at is null
     or p_ended_at < p_started_at
     or (p_vapi_cost_usd is not null and p_vapi_cost_usd < 0) then
    return jsonb_build_object('accepted', false, 'reason', 'invalid_report');
  end if;

  select *
    into v_session
    from public.vapi_browser_sessions
    where id = p_session_id
    for update;

  if not found then
    return jsonb_build_object('accepted', false, 'reason', 'session_not_found');
  end if;

  select *
    into v_business
    from public.businesses
    where id = v_session.business_id
      and vapi_assistant_id = p_assistant_id
      and vapi_provisioning_status = 'provisioned';

  if not found then
    return jsonb_build_object('accepted', false, 'reason', 'assistant_business_mismatch');
  end if;

  if v_session.status = 'completed' then
    return jsonb_build_object('accepted', true, 'duplicate', true);
  end if;

  if v_session.status <> 'reserved' then
    return jsonb_build_object('accepted', false, 'reason', 'session_not_reserved');
  end if;

  v_duration_seconds := greatest(0, ceil(extract(epoch from (p_ended_at - p_started_at)))::integer);
  v_billed_minutes := case
    when v_duration_seconds = 0 then 0
    else ceil(v_duration_seconds::numeric / 60)::integer
  end;

  insert into public.vapi_call_usage (
    call_id,
    browser_session_id,
    user_id,
    business_id,
    subscription_id,
    billing_period_start,
    billing_period_end,
    started_at,
    ended_at,
    duration_seconds,
    billed_minutes,
    vapi_cost_usd
  )
  values (
    p_call_id,
    v_session.id,
    v_session.user_id,
    v_session.business_id,
    v_session.subscription_id,
    v_session.billing_period_start,
    v_session.billing_period_end,
    p_started_at,
    p_ended_at,
    v_duration_seconds,
    v_billed_minutes,
    p_vapi_cost_usd
  )
  on conflict (call_id) do nothing
  returning call_id into v_inserted_call_id;

  if v_inserted_call_id is null then
    return jsonb_build_object('accepted', true, 'duplicate', true);
  end if;

  update public.vapi_browser_sessions
    set status = 'completed',
        call_id = p_call_id,
        expires_at = p_ended_at + interval '1 day',
        updated_at = now()
    where id = v_session.id;

  return jsonb_build_object(
    'accepted', true,
    'duplicate', false,
    'duration_seconds', v_duration_seconds,
    'billed_minutes', v_billed_minutes
  );
end;
$$;

revoke all on function public.reserve_vapi_browser_session(uuid, uuid, uuid, uuid, integer) from public, anon, authenticated;
revoke all on function public.cancel_vapi_browser_session(uuid, uuid) from public, anon, authenticated;
revoke all on function public.record_vapi_browser_call_usage(uuid, text, text, timestamptz, timestamptz, numeric) from public, anon, authenticated;

grant execute on function public.reserve_vapi_browser_session(uuid, uuid, uuid, uuid, integer) to service_role;
grant execute on function public.cancel_vapi_browser_session(uuid, uuid) to service_role;
grant execute on function public.record_vapi_browser_call_usage(uuid, text, text, timestamptz, timestamptz, numeric) to service_role;

comment on table public.vapi_browser_sessions is
  'Server-created short-lived reservations for customer browser voice sessions. One active session per subscription.';
comment on table public.vapi_call_usage is
  'Idempotent, server-reported Vapi browser call usage, charged in whole minutes per call.';
