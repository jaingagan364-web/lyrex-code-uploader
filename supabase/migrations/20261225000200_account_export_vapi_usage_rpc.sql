-- Febily: owner-scoped Vapi usage export without direct ledger table access.
--
-- This additive migration is environment-neutral: apply it to both Staging and
-- Production after businesses and vapi_call_usage exist. The account export API
-- passes only the owner ID obtained from its verified Supabase Auth session.
-- Browser roles and service_role receive no direct table access; the export RPC
-- is service_role-only and independently joins usage rows to their owning business.

do $preflight$
begin
  if current_user <> 'postgres' then
    raise exception 'Run the Vapi usage export migration as postgres';
  end if;

  if to_regclass('public.businesses') is null
    or to_regclass('public.vapi_call_usage') is null then
    raise exception 'Businesses and Vapi usage tables must exist before enabling owner-scoped export';
  end if;

  if (
    select count(*)
    from pg_class c
    where c.oid in (
      'public.businesses'::regclass,
      'public.vapi_call_usage'::regclass
    )
      and c.relowner = 'postgres'::regrole
      and c.relrowsecurity
  ) <> 2 then
    raise exception 'Businesses and Vapi usage tables must be postgres-owned with RLS enabled';
  end if;
end;
$preflight$;

-- All application reads/writes to this ledger use postgres-owned SECURITY
-- DEFINER RPCs. Account export must not reintroduce direct role table access.
revoke all privileges on table public.vapi_call_usage
  from public, anon, authenticated, service_role;

create or replace function public.export_vapi_call_usage_for_owner(
  p_owner_id uuid
)
returns table (
  vapi_call_id text,
  business_id uuid,
  subscription_id uuid,
  billing_period_start timestamptz,
  billing_period_end timestamptz,
  started_at timestamptz,
  ended_at timestamptz,
  duration_seconds integer,
  provider_cost_usd numeric,
  call_type text,
  created_at timestamptz
)
language sql
stable
security definer
set search_path = pg_catalog, public, pg_temp
as $function$
  select
    usage.vapi_call_id,
    usage.business_id,
    usage.subscription_id,
    usage.billing_period_start,
    usage.billing_period_end,
    usage.started_at,
    usage.ended_at,
    usage.duration_seconds,
    usage.provider_cost_usd,
    usage.call_type,
    usage.created_at
  from public.vapi_call_usage as usage
  join public.businesses as business
    on business.id = usage.business_id
  where business.owner_id = p_owner_id
  order by usage.started_at asc;
$function$;

revoke all privileges on function public.export_vapi_call_usage_for_owner(uuid)
  from public, anon, authenticated, service_role;
grant execute on function public.export_vapi_call_usage_for_owner(uuid)
  to service_role;

comment on function public.export_vapi_call_usage_for_owner(uuid) is
  'Returns the owner-scoped Vapi usage ledger for account export; direct table privileges remain revoked.';
comment on table public.vapi_call_usage is
  'Vapi usage ledger is accessed through restricted SECURITY DEFINER RPCs; direct role table access is revoked.';
