-- Rollback-only assertions for legacy SECURITY DEFINER search_path hardening.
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
    and (p.oid = to_regprocedure('public.claim_paddle_webhook_event(text,text,timestamptz)')
      or p.oid = to_regprocedure('public.claim_vapi_assistant_provisioning(uuid,uuid)')
      or p.oid = to_regprocedure('public.complete_vapi_assistant_provisioning(uuid,uuid,text)'));

  if v_function_count <> 3 then
    raise exception 'Expected exactly three legacy RPCs to be present; found %', v_function_count;
  end if;

  select array_agg(p.proname || '(' || pg_get_function_identity_arguments(p.oid) || ')')
    into v_unsafe_functions
  from pg_proc p
  join pg_namespace n on n.oid = p.pronamespace
  where n.nspname = 'public'
    and (p.oid = to_regprocedure('public.claim_paddle_webhook_event(text,text,timestamptz)')
      or p.oid = to_regprocedure('public.claim_vapi_assistant_provisioning(uuid,uuid)')
      or p.oid = to_regprocedure('public.complete_vapi_assistant_provisioning(uuid,uuid,text)'))
    and (
      not p.prosecdef
      or not (p.proconfig @> ARRAY['search_path=pg_catalog, public, pg_temp'])
      or has_function_privilege('anon', p.oid, 'EXECUTE')
      or has_function_privilege('authenticated', p.oid, 'EXECUTE')
      or not has_function_privilege('service_role', p.oid, 'EXECUTE')
    );

  if cardinality(v_unsafe_functions) > 0 then
    raise exception 'Legacy SECURITY DEFINER RPC hardening failed for: %',
      array_to_string(v_unsafe_functions, ', ');
  end if;
end;
$search_path_test$;

select
  p.proname,
  pg_get_function_identity_arguments(p.oid) AS arguments,
  p.proconfig AS function_settings,
  has_function_privilege('service_role', p.oid, 'EXECUTE') AS service_role_only
from pg_proc p
join pg_namespace n on n.oid = p.pronamespace
where n.nspname = 'public'
  and (p.oid = to_regprocedure('public.claim_paddle_webhook_event(text,text,timestamptz)')
    or p.oid = to_regprocedure('public.claim_vapi_assistant_provisioning(uuid,uuid)')
    or p.oid = to_regprocedure('public.complete_vapi_assistant_provisioning(uuid,uuid,text)'))
order by p.proname;

rollback;
