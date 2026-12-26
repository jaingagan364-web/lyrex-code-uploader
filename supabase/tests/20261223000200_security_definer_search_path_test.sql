-- Rollback-only assertions for every application SECURITY DEFINER RPC
-- present in the selected migration fixture.
-- The focused Production fixture contains the legacy RPCs; the full release
-- rehearsal contains the broader application RPC set. The Paddle queue
-- processor and transaction-reference helper are intentionally postgres-only
-- internal functions, not service_role RPCs.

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
      or (
        p.proname in ('process_paddle_webhook_events', 'apply_paddle_transaction_reference')
        and has_function_privilege('service_role', p.oid, 'EXECUTE')
      )
      or (
        p.proname not in ('process_paddle_webhook_events', 'apply_paddle_transaction_reference')
        and not has_function_privilege('service_role', p.oid, 'EXECUTE')
      )
    );

  if cardinality(v_unsafe_functions) > 0 then
    raise exception 'Application SECURITY DEFINER RPC hardening failed for: %',
      array_to_string(v_unsafe_functions, ', ');
  end if;

end;
$search_path_test$;

-- Some Supabase projects include this platform-owned event-trigger helper.
-- It is intentionally excluded from application RPC paths, but its unnecessary
-- default PUBLIC execution grant should not expose it to browser/server API roles.
-- Verify its event trigger still runs as postgres after narrowing its ACL.
do $rls_helper_test$
declare
  v_helper oid := to_regprocedure('public.rls_auto_enable()');
begin
  if v_helper is null then
    return; -- The focused Production fixture does not include this platform helper.
  end if;

  if not (select p.prosecdef
      and p.proconfig @> ARRAY['search_path=pg_catalog']
      and p.proowner = (select oid from pg_roles where rolname = current_user)
    from pg_proc p where p.oid = v_helper) then
    raise exception 'Supabase RLS event helper must retain its SECURITY DEFINER owner and pg_catalog-only path';
  end if;

  if has_function_privilege('anon', v_helper, 'EXECUTE')
    or has_function_privilege('authenticated', v_helper, 'EXECUTE')
    or has_function_privilege('service_role', v_helper, 'EXECUTE')
    or not has_function_privilege(current_user, v_helper, 'EXECUTE') then
    raise exception 'RLS event helper execution ACL is not restricted to its postgres owner';
  end if;

  if not exists (
    select 1 from pg_event_trigger e
    where e.evtname = 'ensure_rls'
      and e.evtevent = 'ddl_command_end'
      and e.evtfoid = v_helper
      and e.evtowner = (select oid from pg_roles where rolname = current_user)
      and e.evtenabled = 'O'
  ) then
    raise exception 'Expected postgres-owned ensure_rls event trigger is missing or disabled';
  end if;

  if to_regclass('public.__febily_rls_auto_enable_acl_test') is not null then
    raise exception 'Temporary RLS event-trigger test table already exists';
  end if;

  execute 'create table public.__febily_rls_auto_enable_acl_test (id integer)';

  if not exists (
    select 1
    from pg_class c
    join pg_namespace n on n.oid = c.relnamespace
    where n.nspname = 'public'
      and c.relname = '__febily_rls_auto_enable_acl_test'
      and c.relrowsecurity
  ) then
    raise exception 'The ensure_rls event trigger stopped enabling RLS after helper execution ACL was narrowed';
  end if;
end;
$rls_helper_test$;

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
