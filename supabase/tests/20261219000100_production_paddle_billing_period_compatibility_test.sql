-- Febily Production Paddle billing compatibility regression test.
-- Run only in an isolated/local rehearsal after applying the candidate migration.
-- The test verifies both RPC overloads, their restricted grants, the nullable
-- period-start column, and fail-closed handling of a subscription without an owner.
-- All test mutations are rolled back. Never run this test in Production.

begin;

create temporary table febily_production_paddle_compatibility_test (
  has_period_start_column boolean,
  seven_argument_rpc_present boolean,
  eight_argument_rpc_present boolean,
  seven_argument_owner_guard_present boolean,
  eight_argument_owner_guard_present boolean,
  both_rpc_security_definer boolean,
  service_role_can_execute_both boolean,
  authenticated_cannot_execute_both boolean,
  anon_cannot_execute_both boolean,
  seven_argument_missing_owner_rejected boolean,
  seven_argument_missing_owner_not_inserted boolean,
  eight_argument_missing_owner_rejected boolean,
  eight_argument_missing_owner_not_inserted boolean
);

do $$
declare
  v_subscription_id_7 text := 'sub_fably_compat_7_' || gen_random_uuid()::text;
  v_subscription_id_8 text := 'sub_fably_compat_8_' || gen_random_uuid()::text;
  v_result_7 jsonb;
  v_result_8 jsonb;
  v_has_period_start boolean;
  v_seven_present boolean;
  v_eight_present boolean;
  v_seven_owner_guard boolean;
  v_eight_owner_guard boolean;
  v_both_security_definer boolean;
  v_service_execute boolean;
  v_authenticated_denied boolean;
  v_anon_denied boolean;
  v_seven_not_inserted boolean;
  v_eight_not_inserted boolean;
begin
  select exists (
    select 1
    from information_schema.columns
    where table_schema = 'public'
      and table_name = 'subscriptions'
      and column_name = 'current_period_start'
      and data_type = 'timestamp with time zone'
  ) into v_has_period_start;

  v_seven_present := to_regprocedure(
    'public.apply_paddle_subscription_event(text,uuid,text,text,text,timestamptz,timestamptz)'
  ) is not null;

  v_eight_present := to_regprocedure(
    'public.apply_paddle_subscription_event(text,uuid,text,text,text,timestamptz,timestamptz,timestamptz)'
  ) is not null;

  if not v_has_period_start or not v_seven_present or not v_eight_present then
    raise exception 'Paddle compatibility schema incomplete: period_start %, seven RPC %, eight RPC %',
      v_has_period_start, v_seven_present, v_eight_present;
  end if;

  select
    bool_and(p.prosecdef),
    bool_and(
      position('v_subscription.user_id is null and p_user_id is null' in lower(p.prosrc)) > 0
      and position('if p_user_id is null then' in lower(p.prosrc)) > 0
    )
  into v_both_security_definer, v_seven_owner_guard
  from pg_proc p
  join pg_namespace n on n.oid = p.pronamespace
  where n.nspname = 'public'
    and p.proname = 'apply_paddle_subscription_event'
    and p.pronargs in (7, 8);

  select
    position('v_subscription.user_id is null and p_user_id is null' in lower(p.prosrc)) > 0
    and position('if p_user_id is null then' in lower(p.prosrc)) > 0
  into v_eight_owner_guard
  from pg_proc p
  join pg_namespace n on n.oid = p.pronamespace
  where n.nspname = 'public'
    and p.proname = 'apply_paddle_subscription_event'
    and p.pronargs = 8;

  v_service_execute :=
    has_function_privilege(
      'service_role',
      'public.apply_paddle_subscription_event(text,uuid,text,text,text,timestamptz,timestamptz)',
      'EXECUTE'
    )
    and has_function_privilege(
      'service_role',
      'public.apply_paddle_subscription_event(text,uuid,text,text,text,timestamptz,timestamptz,timestamptz)',
      'EXECUTE'
    );

  v_authenticated_denied :=
    not has_function_privilege(
      'authenticated',
      'public.apply_paddle_subscription_event(text,uuid,text,text,text,timestamptz,timestamptz)',
      'EXECUTE'
    )
    and not has_function_privilege(
      'authenticated',
      'public.apply_paddle_subscription_event(text,uuid,text,text,text,timestamptz,timestamptz,timestamptz)',
      'EXECUTE'
    );

  v_anon_denied :=
    not has_function_privilege(
      'anon',
      'public.apply_paddle_subscription_event(text,uuid,text,text,text,timestamptz,timestamptz)',
      'EXECUTE'
    )
    and not has_function_privilege(
      'anon',
      'public.apply_paddle_subscription_event(text,uuid,text,text,text,timestamptz,timestamptz,timestamptz)',
      'EXECUTE'
    );

  if not v_both_security_definer
    or not v_seven_owner_guard
    or not v_eight_owner_guard
    or not v_service_execute
    or not v_authenticated_denied
    or not v_anon_denied
  then
    raise exception 'Paddle RPC security or owner-guard verification failed';
  end if;

  -- A seven-argument legacy call without a server-verified user must fail closed.
  v_result_7 := public.apply_paddle_subscription_event(
    v_subscription_id_7,
    null,
    'ctm_fably_compat_test',
    'active',
    null,
    now() + interval '30 days',
    now() + interval '1 second'
  );

  select not exists (
    select 1 from public.subscriptions
    where paddle_subscription_id = v_subscription_id_7
  ) into v_seven_not_inserted;

  -- The release webhook's eight-argument call must fail closed in the same case.
  v_result_8 := public.apply_paddle_subscription_event(
    v_subscription_id_8,
    null,
    'ctm_fably_compat_test',
    'active',
    null,
    now(),
    now() + interval '30 days',
    now() + interval '2 seconds'
  );

  select not exists (
    select 1 from public.subscriptions
    where paddle_subscription_id = v_subscription_id_8
  ) into v_eight_not_inserted;

  if v_result_7->>'accepted' is distinct from 'false'
    or v_result_7->>'reason' is distinct from 'verified_owner_required'
    or not v_seven_not_inserted
  then
    raise exception 'Seven-argument RPC did not reject ownerless subscription: %, inserted=%',
      v_result_7, not v_seven_not_inserted;
  end if;

  if v_result_8->>'accepted' is distinct from 'false'
    or v_result_8->>'reason' is distinct from 'verified_owner_required'
    or not v_eight_not_inserted
  then
    raise exception 'Eight-argument RPC did not reject ownerless subscription: %, inserted=%',
      v_result_8, not v_eight_not_inserted;
  end if;

  insert into febily_production_paddle_compatibility_test values (
    v_has_period_start,
    v_seven_present,
    v_eight_present,
    v_seven_owner_guard,
    v_eight_owner_guard,
    v_both_security_definer,
    v_service_execute,
    v_authenticated_denied,
    v_anon_denied,
    v_result_7->>'accepted' = 'false',
    v_seven_not_inserted,
    v_result_8->>'accepted' = 'false',
    v_eight_not_inserted
  );
end
$$;

select * from febily_production_paddle_compatibility_test;

rollback;
