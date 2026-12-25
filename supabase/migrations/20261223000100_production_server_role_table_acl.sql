-- Production-specific least-privilege grants for the Febily release server routes.
--
-- The inspected Production database has postgres-owned default privileges that
-- do not give service_role ordinary DML on newly created public tables. Reconcile
-- the ten legacy/route-table grants after their prerequisite schema migrations
-- have created them (step 22 in the current 29-migration release order). Tables
-- introduced later must define their own explicit grants in their creating migration.
--
-- This migration changes ACLs, removes direct authenticated business writes, and
-- creates one owner-scoped export RPC. It does not alter application rows, billing
-- data, or the bodies of the existing application functions.

do $preflight$
declare
  v_missing text[];
  v_owner_mismatch text[];
  v_rls_missing text[];
begin
  if current_user <> 'postgres' then
    raise exception 'Run the Production ACL migration as postgres so its default-privilege changes apply to the role creating application objects';
  end if;

  select array_agg(required.table_name order by required.table_name)
    into v_missing
  from (values
    ('businesses'),
    ('subscriptions'),
    ('paddle_webhook_events'),
    ('business_calendar_connections'),
    ('business_calendar_oauth_states'),
    ('business_calendar_booking_holds'),
    ('business_vapi_phone_numbers'),
    ('vapi_call_usage'),
    ('vapi_call_reservations'),
    ('legal_policy_acceptances')
  ) as required(table_name)
  where to_regclass(format('public.%I', required.table_name)) is null;

  if cardinality(v_missing) > 0 then
    raise exception 'Required application tables are missing before ACL reconciliation: %', array_to_string(v_missing, ', ');
  end if;

  select array_agg(required.table_name order by required.table_name)
    into v_owner_mismatch
  from (values
    ('businesses'),
    ('subscriptions'),
    ('paddle_webhook_events'),
    ('business_calendar_connections'),
    ('business_calendar_oauth_states'),
    ('business_calendar_booking_holds'),
    ('business_vapi_phone_numbers'),
    ('vapi_call_usage'),
    ('vapi_call_reservations'),
    ('legal_policy_acceptances')
  ) as required(table_name)
  join pg_class c
    on c.oid = to_regclass(format('public.%I', required.table_name))
  where c.relowner <> 'postgres'::regrole;

  if cardinality(v_owner_mismatch) > 0 then
    raise exception 'Application tables must be postgres-owned before ACL reconciliation: %', array_to_string(v_owner_mismatch, ', ');
  end if;

  select array_agg(required.table_name order by required.table_name)
    into v_rls_missing
  from (values
    ('businesses'),
    ('subscriptions'),
    ('paddle_webhook_events'),
    ('business_calendar_connections'),
    ('business_calendar_oauth_states'),
    ('business_calendar_booking_holds'),
    ('business_vapi_phone_numbers'),
    ('vapi_call_usage'),
    ('vapi_call_reservations'),
    ('legal_policy_acceptances')
  ) as required(table_name)
  join pg_class c
    on c.oid = to_regclass(format('public.%I', required.table_name))
  where not c.relrowsecurity;

  if cardinality(v_rls_missing) > 0 then
    raise exception 'RLS must be enabled before ACL reconciliation: %', array_to_string(v_rls_missing, ', ');
  end if;

  if not exists (
    select 1 from pg_policies
    where schemaname = 'public'
      and tablename = 'businesses'
      and policyname = 'Owners can view businesses'
      and cmd = 'SELECT'
      and 'authenticated' = any(roles)
      and cardinality(roles) = 1
      and permissive = 'PERMISSIVE'
      and regexp_replace(lower(qual), '\s+', '', 'g') = '(owner_id=(selectauth.uid()asuid))'
  ) or (
    select count(*) from pg_policies
    where schemaname = 'public' and tablename = 'businesses' and cmd = 'SELECT'
  ) <> 1 then
    raise exception 'Businesses must have one owner-scoped authenticated SELECT policy only';
  end if;

  if not exists (
    select 1 from pg_policies
    where schemaname = 'public'
      and tablename = 'subscriptions'
      and policyname = 'Users can view their own subscriptions'
      and cmd = 'SELECT'
      and 'authenticated' = any(roles)
      and cardinality(roles) = 1
      and permissive = 'PERMISSIVE'
      and regexp_replace(lower(qual), '\s+', '', 'g') = '(user_id=(selectauth.uid()asuid))'
  ) or (
    select count(*) from pg_policies
    where schemaname = 'public' and tablename = 'subscriptions' and cmd = 'SELECT'
  ) <> 1 then
    raise exception 'Subscriptions must have one owner-scoped authenticated SELECT policy only';
  end if;
end;
$preflight$;

-- Remove the legacy browser write policies. Profile creation and edits are
-- performed by the authenticated server API, which also protects provisioning
-- columns from direct browser writes.
drop policy if exists "Owners can create businesses" on public.businesses;
drop policy if exists "Owners can update businesses" on public.businesses;

-- Stop postgres-owned future public objects from inheriting the legacy
-- non-DML grants observed on Production, including PostgreSQL 17 MAINTAIN.
-- Every future application table must
-- receive explicit, reviewed grants in its own migration.
alter default privileges for role postgres in schema public
  revoke all privileges on tables from public, anon, authenticated, service_role;
alter default privileges for role postgres in schema public
  revoke all privileges on sequences from public, anon, authenticated, service_role;
-- PostgreSQL's built-in global default grants EXECUTE on newly created
-- functions to PUBLIC. A schema-scoped REVOKE cannot subtract that global
-- grant, so remove it at the postgres role level as well.
alter default privileges for role postgres
  revoke execute on functions from public;
alter default privileges for role postgres in schema public
  revoke execute on functions from public, anon, authenticated, service_role;

-- Clear defaults and legacy grants on every application table, then add only
-- the operations used directly by the current server routes. SECURITY DEFINER
-- RPCs retain responsibility for writes to reservation, usage and webhook ledgers.

revoke all privileges on table
  public.businesses,
  public.subscriptions,
  public.paddle_webhook_events,
  public.business_calendar_connections,
  public.business_calendar_oauth_states,
  public.business_calendar_booking_holds,
  public.business_vapi_phone_numbers,
  public.vapi_call_usage,
  public.vapi_call_reservations,
  public.legal_policy_acceptances
from public, anon, authenticated, service_role;

-- Browser access remains owner-scoped and read-only.
grant select on table public.businesses, public.subscriptions to authenticated;

-- Business setup, profile sync, phone provisioning and transaction-event
-- ownership checks use these service-role operations directly.
grant select, insert, update on table public.businesses to service_role;

-- Setup, dashboard, customer portal and webhook transaction-ordering paths
-- directly read subscriptions; Setup and transaction-ordering update links and
-- event metadata. Subscription creation and billing state changes use RPCs.
grant select, update on table public.subscriptions to service_role;

-- Webhook claim/insert/reclaim is handled by the SECURITY DEFINER claim RPC.
-- The webhook route directly reads the claimed event and updates its final state.
grant select, update on table public.paddle_webhook_events to service_role;

-- Google Calendar connect/callback/status/disconnect/select use the full
-- connection lifecycle, including deleting the saved encrypted token on disconnect.
grant select, insert, update, delete
  on table public.business_calendar_connections
  to service_role;

-- OAuth connect inserts a one-time challenge; callback consumes it with UPDATE
-- RETURNING. It does not require direct DELETE.
grant select, insert, update
  on table public.business_calendar_oauth_states
  to service_role;

-- Dashboard reads booking holds. All reservation/booking state transitions
-- use the restricted SECURITY DEFINER booking RPCs.
grant select on table public.business_calendar_booking_holds to service_role;

-- Phone provisioning/import/disable flows read, insert, and update mappings.
grant select, insert, update
  on table public.business_vapi_phone_numbers
  to service_role;

-- Vapi usage is accessed only through restricted SECURITY DEFINER RPCs.
-- No direct service_role table grant is intentionally provided.
-- Account data export also reads the usage ledger through a narrow,
-- owner-scoped SECURITY DEFINER function. Do not grant direct table SELECT:
-- the API passes only the owner ID from its verified Supabase Auth session.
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


-- Usage webhooks read reservations; the reconciliation route claims stale rows
-- with compare-and-set UPDATE. Reservation creation/settlement uses RPCs.
grant select, update on table public.vapi_call_reservations to service_role;

-- Legal acceptance endpoint inserts and reads back the versioned acceptance row.
grant select, insert on table public.legal_policy_acceptances to service_role;

comment on table public.vapi_call_usage is
  'Vapi usage ledger is accessed through restricted SECURITY DEFINER RPCs; direct role table access is revoked.';

