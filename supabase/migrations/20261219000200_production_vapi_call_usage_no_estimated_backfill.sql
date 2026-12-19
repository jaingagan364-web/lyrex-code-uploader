-- Febily Production variant: create the Vapi usage ledger without guessing legacy billing-period starts.
-- Apply after the Production-specific Paddle billing-period compatibility migration and
-- only after the subscription schema/backup preflight has been approved.
--
-- Unlike the Preview/Staging migration 20261211000000, this Production variant
-- deliberately omits the one-month estimated current_period_start backfill.
-- Rows without an authoritative Paddle period start remain NULL and the Vapi
-- reservation functions must fail closed for those rows until a verified Paddle
-- subscription event supplies current_billing_period.starts_at.

alter table public.subscriptions
  add column if not exists current_period_start timestamptz;

-- No historical period-start estimates are written by this Production variant.

create table if not exists public.vapi_call_usage (
  vapi_call_id text primary key,
  business_id uuid not null references public.businesses(id) on delete cascade,
  subscription_id uuid not null references public.subscriptions(id) on delete cascade,
  billing_period_start timestamptz not null,
  billing_period_end timestamptz not null,
  started_at timestamptz not null,
  ended_at timestamptz not null,
  duration_seconds integer not null check (duration_seconds >= 0),
  provider_cost_usd numeric(12, 6),
  call_type text,
  created_at timestamptz not null default now(),
  constraint vapi_call_usage_period_valid check (billing_period_end > billing_period_start),
  constraint vapi_call_usage_time_valid check (ended_at >= started_at)
);

create index if not exists vapi_call_usage_subscription_period_idx
  on public.vapi_call_usage (subscription_id, billing_period_start);

create index if not exists vapi_call_usage_business_started_idx
  on public.vapi_call_usage (business_id, started_at desc);

alter table public.vapi_call_usage enable row level security;
-- The Vapi usage ledger is accessed only through the restricted
-- SECURITY DEFINER usage/settlement RPCs below. No application route reads or
-- writes this historical table directly, so the service role gets no direct
-- table privileges.
revoke all on table public.vapi_call_usage from public, anon, authenticated, service_role;

create or replace function public.get_vapi_subscription_usage_seconds(
  p_subscription_id uuid,
  p_billing_period_start timestamptz
)
returns bigint
language sql
stable
security definer
set search_path = pg_catalog, public
as $$
  select coalesce(sum(duration_seconds), 0)::bigint
  from public.vapi_call_usage
  where subscription_id = p_subscription_id
    and billing_period_start = p_billing_period_start;
$$;

revoke all on function public.get_vapi_subscription_usage_seconds(uuid, timestamptz)
  from public, anon, authenticated;
grant execute on function public.get_vapi_subscription_usage_seconds(uuid, timestamptz)
  to service_role;

comment on table public.vapi_call_usage is
  'Idempotent Vapi end-of-call usage ledger. Each Vapi call ID is charged once to the verified business subscription period; direct table access is revoked and access is mediated through restricted SECURITY DEFINER RPCs.';
comment on column public.subscriptions.current_period_start is
  'Paddle current billing period start used to reset included Febily AI minutes.';
