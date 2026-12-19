-- Owner-scoped Vapi dashboard call-history RPC regression test.
-- Run only after 20261219000400_vapi_dashboard_recent_call_history.sql
-- in an isolated/local database. All synthetic usage rows are rolled back.

begin;

create temporary table febily_vapi_dashboard_history_test (
  function_present boolean,
  function_security_definer boolean,
  service_role_can_execute boolean,
  authenticated_cannot_execute boolean,
  anon_cannot_execute boolean,
  usage_rls_enabled boolean,
  service_role_cannot_read_usage_table boolean,
  authenticated_cannot_read_usage_table boolean,
  anon_cannot_read_usage_table boolean,
  owner_receives_eight_rows boolean,
  result_is_limited_to_newest_row boolean,
  wrong_owner_receives_no_rows boolean
);

do $$
declare
  v_business_id uuid;
  v_owner_id uuid;
  v_subscription_id uuid;
  v_fn regprocedure := to_regprocedure(
    'public.get_vapi_recent_call_history(uuid,uuid,integer)'
  );
  v_function_security_definer boolean;
  v_service_role_can_execute boolean;
  v_authenticated_cannot_execute boolean;
  v_anon_cannot_execute boolean;
  v_usage_rls_enabled boolean;
  v_service_role_cannot_read_usage_table boolean;
  v_authenticated_cannot_read_usage_table boolean;
  v_anon_cannot_read_usage_table boolean;
  v_owner_eight_rows boolean;
  v_newest_only boolean;
  v_wrong_owner_empty boolean;
  v_row_count integer;
  v_newest_duration integer;
begin
  if v_fn is null then
    raise exception 'Dashboard recent-call-history RPC is missing';
  end if;

  select b.id, b.owner_id
    into v_business_id, v_owner_id
  from public.businesses b
  where b.owner_id is not null
  limit 1;

  if v_business_id is null or v_owner_id is null then
    raise exception 'A business with an owner is required for the dashboard RPC test';
  end if;

  -- vapi_call_usage.subscription_id has a foreign key to subscriptions.id.
  -- This dashboard-history test validates the business owner check, not the
  -- legacy subscription-to-business association. The restored Production
  -- baseline may contain an ownerless/orphan subscription, so use any existing
  -- subscription row only to satisfy the foreign key; never repair or mutate it.
  select s.id
    into v_subscription_id
  from public.subscriptions s
  order by s.id
  limit 1;

  if v_subscription_id is null then
    raise exception 'A subscription row is required to satisfy the vapi_call_usage foreign key for the dashboard RPC test';
  end if;

  v_function_security_definer := (
    select p.prosecdef
    from pg_proc p
    where p.oid = v_fn
  );
  v_service_role_can_execute := has_function_privilege('service_role', v_fn, 'EXECUTE');
  v_authenticated_cannot_execute := not has_function_privilege('authenticated', v_fn, 'EXECUTE');
  v_anon_cannot_execute := not has_function_privilege('anon', v_fn, 'EXECUTE');

  select c.relrowsecurity
    into v_usage_rls_enabled
  from pg_class c
  where c.oid = 'public.vapi_call_usage'::regclass;

  v_service_role_cannot_read_usage_table :=
    not has_table_privilege('service_role', 'public.vapi_call_usage', 'SELECT');
  v_authenticated_cannot_read_usage_table :=
    not has_table_privilege('authenticated', 'public.vapi_call_usage', 'SELECT');
  v_anon_cannot_read_usage_table :=
    not has_table_privilege('anon', 'public.vapi_call_usage', 'SELECT');

  if not v_function_security_definer
     or not v_service_role_can_execute
     or not v_authenticated_cannot_execute
     or not v_anon_cannot_execute
     or not v_usage_rls_enabled
     or not v_service_role_cannot_read_usage_table
     or not v_authenticated_cannot_read_usage_table
     or not v_anon_cannot_read_usage_table then
    raise exception 'Dashboard RPC privilege/RLS check failed';
  end if;

  insert into public.vapi_call_usage (
    vapi_call_id,
    business_id,
    subscription_id,
    billing_period_start,
    billing_period_end,
    started_at,
    ended_at,
    duration_seconds,
    provider_cost_usd,
    call_type
  )
  select
    'febily-dashboard-history-' || g::text,
    v_business_id,
    v_subscription_id,
    now() - interval '1 day',
    now() + interval '1 day',
    now() - make_interval(mins => g),
    now() - make_interval(mins => g) + make_interval(secs => g * 10),
    g * 10,
    null,
    'dashboard-regression'
  from generate_series(1, 10) as g;

  select count(*)
    into v_row_count
  from public.get_vapi_recent_call_history(v_business_id, v_owner_id, 100);

  v_owner_eight_rows := v_row_count = 8;

  select count(*), max(h.duration_seconds)
    into v_row_count, v_newest_duration
  from public.get_vapi_recent_call_history(v_business_id, v_owner_id, 1) h;

  v_newest_only := v_row_count = 1 and v_newest_duration = 10;

  select count(*)
    into v_row_count
  from public.get_vapi_recent_call_history(v_business_id, gen_random_uuid(), 8);

  v_wrong_owner_empty := v_row_count = 0;

  if not v_owner_eight_rows or not v_newest_only or not v_wrong_owner_empty then
    raise exception
      'Dashboard history behavior failed: eight rows %, newest-only %, wrong-owner-empty %',
      v_owner_eight_rows,
      v_newest_only,
      v_wrong_owner_empty;
  end if;

  insert into febily_vapi_dashboard_history_test values (
    v_fn is not null,
    v_function_security_definer,
    v_service_role_can_execute,
    v_authenticated_cannot_execute,
    v_anon_cannot_execute,
    v_usage_rls_enabled,
    v_service_role_cannot_read_usage_table,
    v_authenticated_cannot_read_usage_table,
    v_anon_cannot_read_usage_table,
    v_owner_eight_rows,
    v_newest_only,
    v_wrong_owner_empty
  );
end
$$;

select * from febily_vapi_dashboard_history_test;

rollback;
