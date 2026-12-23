-- Rollback-only assertions for every application SECURITY DEFINER RPC
-- present in the selected migration fixture.
-- The focused Production fixture contains the three legacy RPCs; the full
-- release rehearsal contains the broader application RPC set.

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

  if v_function_count < 3 then
    raise exception 'Expected at least three application SECURITY DEFINER RPCs; found %', v_function_count;
  end if;

  if to_regprocedure('public.claim_paddle_webhook_event(text,text,timestamptz)') is null
    or to_regprocedure('public.claim_vapi_assistant_provisioning(uuid,uuid)') is null
    or to_regprocedure('public.complete_vapi_assistant_provisioning(uuid,uuid,text)') is null then
    raise exception 'Expected legacy Paddle/provisioning RPCs are missing';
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
