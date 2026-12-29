-- Keep the Vapi usage ledger inaccessible through direct table grants,
-- including to service_role. Owner dashboard call history is returned through
-- a bounded SECURITY DEFINER RPC after the server authenticates the owner.

create or replace function public.get_vapi_recent_call_history(
  p_business_id uuid,
  p_owner_id uuid,
  p_limit integer default 8
)
returns table (
  started_at timestamptz,
  duration_seconds integer,
  call_type text
)
language sql
stable
security definer
set search_path = pg_catalog, public
as $$
  select
    u.started_at,
    u.duration_seconds,
    u.call_type
  from public.vapi_call_usage u
  where u.business_id = p_business_id
    and exists (
      select 1
      from public.businesses b
      where b.id = p_business_id
        and b.owner_id = p_owner_id
    )
  order by u.started_at desc, u.vapi_call_id desc
  limit greatest(1, least(coalesce(p_limit, 8), 8));
$$;

revoke all on function public.get_vapi_recent_call_history(uuid, uuid, integer)
  from public, anon, authenticated;
grant execute on function public.get_vapi_recent_call_history(uuid, uuid, integer)
  to service_role;

comment on function public.get_vapi_recent_call_history(uuid, uuid, integer) is
  'Returns at most eight recent Vapi call-history rows for a business only when the supplied authenticated owner matches businesses.owner_id. Service-role only; does not grant direct ledger access.';
