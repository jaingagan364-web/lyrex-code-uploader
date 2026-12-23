-- Rollback-only assertions for every Febily application SECURITY DEFINER RPC.
-- Run only in the isolated SQL rehearsal or a controlled migration rehearsal.

begin;

do $search_path_test$
declare
  v_function_count integer;
  v_unsafe_functions text[];
begin
  select count(*)
    into v_function_count
  from pg_proc p
  join pg_namespace n on n.oid = p.pronamespace
  where n.nspname = 'public'
    and p.prosecdef
    and p.proname <> 'rls_auto_enable';

  if v_function_count <> 19 then
    raise exception 'Expected exactly 19 application SECURITY DEFINER RPCs; found %', v_function_count;
  end if;

  select array_agg(p.proname || '(' || pg_get_function_identity_arguments(p.oid) || ')')
    into v_unsafe_functions
  from pg_proc p
  join pg_namespace n on n.oid = p.pronamespace
  where n.nspname = 'public'
    and p.prosecdef
    and p.proname <> 'rls_auto_enable'
    and (
      not (coalesce(p.proconfig, array[]::text[]) @> ARRAY['search_path=pg_catalog, public, pg_temp'])
      or has_function_privilege('anon', p.oid, 'EXECUTE')
      or has_function_privilege('authenticated', p.oid, 'EXECUTE')
      or not has_function_privilege('service_role', p.oid, 'EXECUTE')
    );

  if cardinality(v_unsafe_functions) > 0 then
    raise exception 'Application SECURITY DEFINER RPC hardening failed for: %',
      array_to_string(v_unsafe_functions, ', ');
  end if;

  -- This Supabase-owned helper is intentionally not an application RPC.
  -- It must keep its pg_catalog-only path rather than inheriting public.
  if not exists (
    select 1
    from pg_proc p
    join pg_namespace n on n.oid = p.pronamespace
    where n.nspname = 'public'
      and p.proname = 'rls_auto_enable'
      and p.prosecdef
      and p.proconfig @> ARRAY['search_path=pg_catalog']
  ) then
    raise exception 'Expected Supabase rls_auto_enable helper with pg_catalog-only path was not found';
  end if;
end;
$search_path_test$;

select
  p.proname,
  pg_get_function_identity_arguments(p.oid) AS arguments,
  p.proconfig AS function_settings,
  has_function_privilege('service_role', p.oid, 'EXECUTE') AS service_role_execute
from pg_proc p
join pg_namespace n on n.oid = p.pronamespace
where n.nspname = 'public'
  and p.prosecdef
  and p.proname <> 'rls_auto_enable'
order by p.proname, arguments;

rollback;
