-- Production Vapi usage-ledger migration regression test.
-- Run only in an isolated/local rehearsal after the Production-specific migration.
-- It asserts the legacy billing-period start is NOT guessed from period_end.
-- This test is rollback-only and must never be run against Production.

begin;

create temporary table febily_production_vapi_usage_migration_test (
  current_period_start_column_present boolean,
  current_period_start_nullable boolean,
  legacy_unknown_period_start_preserved_null boolean,
  vapi_usage_table_present boolean,
  usage_table_rls_enabled boolean,
  service_role_has_no_direct_usage_table_privileges boolean,
  authenticated_cannot_read_usage boolean,
  anon_cannot_read_usage boolean,
  usage_function_present boolean,
  usage_function_security_definer boolean,
  service_role_can_execute_usage_function boolean,
  authenticated_cannot_execute_usage_function boolean,
  anon_cannot_execute_usage_function boolean
);

do $$
declare
  v_result record;
begin
  select
    exists (
      select 1 from information_schema.columns
      where table_schema = 'public'
        and table_name = 'subscriptions'
        and column_name = 'current_period_start'
    ) as start_present,
    exists (
      select 1 from information_schema.columns
      where table_schema = 'public'
        and table_name = 'subscriptions'
        and column_name = 'current_period_start'
        and is_nullable = 'YES'
        and data_type = 'timestamp with time zone'
    ) as start_nullable,
    (
      exists (
        select 1 from public.subscriptions
        where current_period_end is not null
      )
      and not exists (
        select 1 from public.subscriptions
        where current_period_start is not null
      )
    ) as legacy_null_preserved,
    to_regclass('public.vapi_call_usage') is not null as usage_table_present,
    coalesce((
      select c.relrowsecurity
      from pg_class c
      join pg_namespace n on n.oid = c.relnamespace
      where n.nspname = 'public'
        and c.relname = 'vapi_call_usage'
    ), false) as usage_rls_enabled,
    (
      not has_table_privilege('service_role', 'public.vapi_call_usage', 'SELECT')
      and not has_table_privilege('service_role', 'public.vapi_call_usage', 'INSERT')
      and not has_table_privilege('service_role', 'public.vapi_call_usage', 'UPDATE')
      and not has_table_privilege('service_role', 'public.vapi_call_usage', 'DELETE')
      and not has_table_privilege('service_role', 'public.vapi_call_usage', 'TRUNCATE')
      and not has_table_privilege('service_role', 'public.vapi_call_usage', 'REFERENCES')
      and not has_table_privilege('service_role', 'public.vapi_call_usage', 'TRIGGER')
    ) as service_no_direct_table_privileges,
    not has_table_privilege('authenticated', 'public.vapi_call_usage', 'SELECT') as authenticated_denied,
    not has_table_privilege('anon', 'public.vapi_call_usage', 'SELECT') as anon_denied,
    to_regprocedure('public.get_vapi_subscription_usage_seconds(uuid,timestamptz)') is not null as usage_function_present,
    coalesce((
      select p.prosecdef
      from pg_proc p
      join pg_namespace n on n.oid = p.pronamespace
      where n.nspname = 'public'
        and p.proname = 'get_vapi_subscription_usage_seconds'
        and p.pronargs = 2
    ), false) as usage_function_security_definer,
    has_function_privilege(
      'service_role',
      'public.get_vapi_subscription_usage_seconds(uuid,timestamptz)',
      'EXECUTE'
    ) as service_execute,
    not has_function_privilege(
      'authenticated',
      'public.get_vapi_subscription_usage_seconds(uuid,timestamptz)',
      'EXECUTE'
    ) as authenticated_execute_denied,
    not has_function_privilege(
      'anon',
      'public.get_vapi_subscription_usage_seconds(uuid,timestamptz)',
      'EXECUTE'
    ) as anon_execute_denied
  into v_result;

  if not v_result.start_present
    or not v_result.start_nullable
    or not v_result.legacy_null_preserved
    or not v_result.usage_table_present
    or not v_result.usage_rls_enabled
    or not v_result.service_no_direct_table_privileges
    or not v_result.authenticated_denied
    or not v_result.anon_denied
    or not v_result.usage_function_present
    or not v_result.usage_function_security_definer
    or not v_result.service_execute
    or not v_result.authenticated_execute_denied
    or not v_result.anon_execute_denied
  then
    raise exception 'Production Vapi usage migration verification failed: %', row_to_json(v_result);
  end if;

  insert into febily_production_vapi_usage_migration_test values (
    v_result.start_present,
    v_result.start_nullable,
    v_result.legacy_null_preserved,
    v_result.usage_table_present,
    v_result.usage_rls_enabled,
    v_result.service_no_direct_table_privileges,
    v_result.authenticated_denied,
    v_result.anon_denied,
    v_result.usage_function_present,
    v_result.usage_function_security_definer,
    v_result.service_execute,
    v_result.authenticated_execute_denied,
    v_result.anon_execute_denied
  );
end
$$;

select * from febily_production_vapi_usage_migration_test;

rollback;
