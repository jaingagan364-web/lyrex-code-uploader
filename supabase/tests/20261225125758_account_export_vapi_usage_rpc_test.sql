-- Rollback-only ACL and ownership assertions for the account-export usage RPC.
-- The function is installed by migration 30 after the Production ACL migration;
-- this test therefore runs only after the complete ordered sequence.

begin;

do $disposable_database_guard$
begin
  if current_database() not in ('febily_full_sequence', 'febily_production_baseline')
    or current_user <> 'postgres' then
    raise exception 'Disposable-only test refused: expected postgres on febily_full_sequence or febily_production_baseline';
  end if;
end;
$disposable_database_guard$;

do $owner_scoped_export_test$
declare
  v_function oid := to_regprocedure('public.export_vapi_call_usage_for_owner(uuid)');
  v_owner oid;
  v_security_definer boolean;
  v_settings text[];
  v_source text;
  v_role text;
  v_privilege text;
  v_table_privileges text[] := array[
    'SELECT','INSERT','UPDATE','DELETE','TRUNCATE','REFERENCES','TRIGGER','MAINTAIN'
  ];
begin
  if v_function is null then
    raise exception 'Owner-scoped Vapi usage export RPC is missing after migration 30';
  end if;

  select p.proowner, p.prosecdef, p.proconfig,
         lower(regexp_replace(p.prosrc, '[[:space:]]+', ' ', 'g'))
    into v_owner, v_security_definer, v_settings, v_source
  from pg_proc p
  where p.oid = v_function;

  if v_owner <> 'postgres'::regrole
    or v_security_definer is not true
    or coalesce(v_settings @> array['search_path=pg_catalog, public, pg_temp']::text[], false) is not true
    or position('from public.vapi_call_usage as usage' in v_source) = 0
    or position('join public.businesses as business' in v_source) = 0
    or position('where business.owner_id = p_owner_id' in v_source) = 0
  then
    raise exception 'Vapi usage export RPC must be postgres-owned, SECURITY DEFINER, search-path pinned, and owner-filtered';
  end if;

  if not has_function_privilege('service_role', v_function, 'EXECUTE')
    or has_function_privilege('anon', v_function, 'EXECUTE')
    or has_function_privilege('authenticated', v_function, 'EXECUTE')
    or exists (
      select 1
      from aclexplode(coalesce(
        (select p.proacl from pg_proc p where p.oid = v_function),
        acldefault('f', v_owner)
      )) a
      where a.grantee = 0 and a.privilege_type = 'EXECUTE'
    ) then
    raise exception 'Vapi usage export RPC must be executable only by service_role and its postgres owner';
  end if;

  foreach v_role in array array['anon', 'authenticated', 'service_role']
  loop
    foreach v_privilege in array v_table_privileges
    loop
      if has_table_privilege(v_role, 'public.vapi_call_usage', v_privilege) then
        raise exception 'Role % retains direct % access to public.vapi_call_usage', v_role, v_privilege;
      end if;
    end loop;
  end loop;
end;
$owner_scoped_export_test$;

rollback;
