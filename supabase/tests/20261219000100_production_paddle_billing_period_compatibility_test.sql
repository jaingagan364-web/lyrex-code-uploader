-- Febily Production Paddle billing compatibility regression test.
-- Run only in an isolated/local rehearsal after applying the candidate migration.
-- The test verifies both RPC overloads, their restricted grants, the nullable
-- period-start column, and fail-closed handling of a subscription without an owner.
-- All test mutations are rolled back. Never run this test in Production.

begin;

-- The production migration must restore the server-side business-profile
-- operations required by the current release while leaving browser access
-- owner-scoped and removing broad table-level privileges.
do $business_access$
declare
  v_rls_enabled boolean;
begin
  select coalesce((
    select c.relrowsecurity
    from pg_class c
    join pg_namespace n on n.oid = c.relnamespace
    where n.nspname = 'public'
      and c.relname = 'businesses'
  ), false) into v_rls_enabled;

  if not v_rls_enabled then
    raise exception 'Businesses RLS must remain enabled';
  end if;

  if not has_table_privilege('service_role', 'public.businesses', 'SELECT')
    or not has_table_privilege('service_role', 'public.businesses', 'INSERT')
    or not has_table_privilege('service_role', 'public.businesses', 'UPDATE')
  then
    raise exception 'service_role is missing required SELECT/INSERT/UPDATE access to businesses';
  end if;

  if has_table_privilege('service_role', 'public.businesses', 'DELETE')
    or has_table_privilege('service_role', 'public.businesses', 'TRUNCATE')
    or has_table_privilege('service_role', 'public.businesses', 'REFERENCES')
    or has_table_privilege('service_role', 'public.businesses', 'TRIGGER')
  then
    raise exception 'service_role retains unnecessary businesses privileges';
  end if;

  if has_table_privilege('anon', 'public.businesses', 'SELECT')
    or has_table_privilege('anon', 'public.businesses', 'INSERT')
    or has_table_privilege('anon', 'public.businesses', 'UPDATE')
    or has_table_privilege('anon', 'public.businesses', 'DELETE')
    or has_table_privilege('anon', 'public.businesses', 'TRUNCATE')
    or has_table_privilege('anon', 'public.businesses', 'REFERENCES')
    or has_table_privilege('anon', 'public.businesses', 'TRIGGER')
  then
    raise exception 'anon retains businesses table privileges';
  end if;

  if not has_table_privilege('authenticated', 'public.businesses', 'SELECT') then
    raise exception 'authenticated lost owner-scoped businesses SELECT access';
  end if;

  if has_table_privilege('authenticated', 'public.businesses', 'INSERT')
    or has_table_privilege('authenticated', 'public.businesses', 'UPDATE')
    or has_table_privilege('authenticated', 'public.businesses', 'DELETE')
    or has_table_privilege('authenticated', 'public.businesses', 'TRUNCATE')
    or has_table_privilege('authenticated', 'public.businesses', 'REFERENCES')
    or has_table_privilege('authenticated', 'public.businesses', 'TRIGGER')
  then
    raise exception 'authenticated retains direct business-profile write or excess privileges';
  end if;

  if not exists (
    select 1 from pg_policies
    where schemaname = 'public'
      and tablename = 'businesses'
      and policyname = 'Owners can view businesses'
      and cmd = 'SELECT'
  ) then
    raise exception 'Owner-scoped business SELECT policy is missing';
  end if;

  if exists (
    select 1 from pg_policies
    where schemaname = 'public'
      and tablename = 'businesses'
      and policyname in ('Owners can create businesses', 'Owners can update businesses')
  ) then
    raise exception 'Direct authenticated business INSERT/UPDATE policies remain';
  end if;
end;
$business_access$;

create temporary table febily_production_paddle_compatibility_test (
  has_period_start_column boolean,
  seven_argument_rpc_present boolean,
  eight_argument_rpc_present boolean,
  seven_argument_owner_guard_present boolean,
  eight_argument_owner_guard_present boolean,
  both_rpc_security_definer boolean,
  both_rpc_safe_search_path boolean,
  service_role_can_execute_both boolean,
  authenticated_cannot_execute_both boolean,
  anon_cannot_execute_both boolean,
  seven_argument_missing_owner_rejected boolean,
  seven_argument_missing_owner_not_inserted boolean,
  seven_argument_uuid_owner_cannot_create boolean,
  seven_argument_uuid_owner_not_inserted boolean,
  eight_argument_missing_owner_rejected boolean,
  eight_argument_missing_owner_not_inserted boolean,
  seven_argument_orphan_rejected boolean,
  seven_argument_orphan_unchanged boolean,
  seven_argument_orphan_uuid_rejected boolean,
  seven_argument_orphan_uuid_unchanged boolean,
  eight_argument_orphan_rejected boolean,
  eight_argument_orphan_unchanged boolean,
  ledger_rls_enabled boolean,
  ledger_has_no_policies boolean,
  ledger_public_has_no_privileges boolean,
  service_role_can_select_ledger boolean,
  service_role_can_insert_ledger boolean,
  service_role_can_update_ledger boolean,
  service_role_cannot_delete_ledger boolean,
  service_role_cannot_truncate_ledger boolean,
  service_role_cannot_reference_ledger boolean,
  service_role_cannot_trigger_ledger boolean,
  browser_roles_have_no_ledger_privileges boolean
);

do $$
declare
  v_subscription_id_7 text := 'sub_fably_compat_7_' || gen_random_uuid()::text;
  v_subscription_id_8 text := 'sub_fably_compat_8_' || gen_random_uuid()::text;
  v_orphan_subscription_id_7 text := 'sub_fably_orphan_7_' || gen_random_uuid()::text;
  v_orphan_subscription_id_8 text := 'sub_fably_orphan_8_' || gen_random_uuid()::text;
  v_result_7 jsonb;
  v_result_7_with_uuid jsonb;
  v_result_8 jsonb;
  v_has_period_start boolean;
  v_seven_present boolean;
  v_eight_present boolean;
  v_seven_owner_guard boolean;
  v_eight_owner_guard boolean;
  v_both_security_definer boolean;
  v_both_search_path_safe boolean;
  v_service_execute boolean;
  v_authenticated_denied boolean;
  v_anon_denied boolean;
  v_seven_not_inserted boolean;
  v_eight_not_inserted boolean;
  v_orphan_period_end timestamptz := now() + interval '45 days';
  v_fixture_price_id text;
  v_fixture_user_id uuid;
  v_uuid_owner_not_inserted boolean;
  v_orphan_7_result jsonb;
  v_orphan_7_uuid_result jsonb;
  v_orphan_8_result jsonb;
  v_orphan_7_unchanged boolean;
  v_orphan_7_uuid_unchanged boolean;
  v_orphan_8_unchanged boolean;
  v_ledger_rls_enabled boolean;
  v_ledger_has_no_policies boolean;
  v_ledger_public_denied boolean;
  v_service_select_ledger boolean;
  v_service_insert_ledger boolean;
  v_service_update_ledger boolean;
  v_service_delete_denied boolean;
  v_service_truncate_denied boolean;
  v_service_references_denied boolean;
  v_service_trigger_denied boolean;
  v_browser_ledger_denied boolean;
begin
  select coalesce((
    select c.relrowsecurity
    from pg_class c
    join pg_namespace n on n.oid = c.relnamespace
    where n.nspname = 'public'
      and c.relname = 'paddle_webhook_events'
  ), false) into v_ledger_rls_enabled;

  select not exists (
    select 1
    from pg_policies
    where schemaname = 'public'
      and tablename = 'paddle_webhook_events'
  ) into v_ledger_has_no_policies;

  select not exists (
    select 1
    from pg_class c
    join pg_namespace n on n.oid = c.relnamespace
    cross join lateral aclexplode(coalesce(c.relacl, acldefault('r', c.relowner))) a
    where n.nspname = 'public'
      and c.relname = 'paddle_webhook_events'
      and a.grantee = 0
  ) into v_ledger_public_denied;

  v_service_select_ledger := has_table_privilege('service_role', 'public.paddle_webhook_events', 'SELECT');
  v_service_insert_ledger := has_table_privilege('service_role', 'public.paddle_webhook_events', 'INSERT');
  v_service_update_ledger := has_table_privilege('service_role', 'public.paddle_webhook_events', 'UPDATE');
  v_service_delete_denied := not has_table_privilege('service_role', 'public.paddle_webhook_events', 'DELETE');
  v_service_truncate_denied := not has_table_privilege('service_role', 'public.paddle_webhook_events', 'TRUNCATE');
  v_service_references_denied := not has_table_privilege('service_role', 'public.paddle_webhook_events', 'REFERENCES');
  v_service_trigger_denied := not has_table_privilege('service_role', 'public.paddle_webhook_events', 'TRIGGER');

  v_browser_ledger_denied :=
    not has_table_privilege('anon', 'public.paddle_webhook_events', 'SELECT')
    and not has_table_privilege('anon', 'public.paddle_webhook_events', 'INSERT')
    and not has_table_privilege('anon', 'public.paddle_webhook_events', 'UPDATE')
    and not has_table_privilege('anon', 'public.paddle_webhook_events', 'DELETE')
    and not has_table_privilege('anon', 'public.paddle_webhook_events', 'TRUNCATE')
    and not has_table_privilege('authenticated', 'public.paddle_webhook_events', 'SELECT')
    and not has_table_privilege('authenticated', 'public.paddle_webhook_events', 'INSERT')
    and not has_table_privilege('authenticated', 'public.paddle_webhook_events', 'UPDATE')
    and not has_table_privilege('authenticated', 'public.paddle_webhook_events', 'DELETE')
    and not has_table_privilege('authenticated', 'public.paddle_webhook_events', 'TRUNCATE');

  if not v_ledger_rls_enabled
    or not v_ledger_has_no_policies
    or not v_ledger_public_denied
    or not v_service_select_ledger
    or not v_service_insert_ledger
    or not v_service_update_ledger
    or not v_service_delete_denied
    or not v_service_truncate_denied
    or not v_service_references_denied
    or not v_service_trigger_denied
    or not v_browser_ledger_denied
  then
    raise exception 'Paddle webhook ledger grants/RLS verification failed';
  end if;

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

  select bool_and(p.prosecdef)
    into v_both_security_definer
    from pg_proc p
    join pg_namespace n on n.oid = p.pronamespace
    where n.nspname = 'public'
      and p.proname = 'apply_paddle_subscription_event'
      and p.pronargs in (7, 8);

  select bool_and(p.proconfig @> ARRAY['search_path=pg_catalog, public, pg_temp'])
    into v_both_search_path_safe
    from pg_proc p
    join pg_namespace n on n.oid = p.pronamespace
    where n.nspname = 'public'
      and p.proname = 'apply_paddle_subscription_event'
      and p.pronargs in (7, 8);

  -- Both SECURITY DEFINER overloads must search pg_catalog before public.
  if not coalesce(v_both_search_path_safe, false) then
    raise exception 'Paddle RPC overloads must use search_path=pg_catalog, public, pg_temp';
  end if;

  -- The legacy overload must refuse new rows and refuse to claim existing orphans.
  select
    position('if not found then' in lower(p.prosrc)) > 0
    and position('if v_subscription.user_id is null then' in lower(p.prosrc)) > 0
  into v_seven_owner_guard
  from pg_proc p
  join pg_namespace n on n.oid = p.pronamespace
  where n.nspname = 'public'
    and p.proname = 'apply_paddle_subscription_event'
    and p.pronargs = 7;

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
    or not v_both_search_path_safe
    or not v_seven_owner_guard
    or not v_eight_owner_guard
    or not v_service_execute
    or not v_authenticated_denied
    or not v_anon_denied
  then
    raise exception 'Paddle RPC security or owner-guard verification failed';
  end if;

  -- Use the owner UUID already present on a business in the restored Production
  -- baseline. This is only an untrusted, UUID-shaped test payload; it is not HMAC
  -- proof. A fixed test price ID avoids depending on a live/legacy subscription.
  select owner_id
    into v_fixture_user_id
    from public.businesses
    where owner_id is not null
    order by id
    limit 1;

  v_fixture_price_id := 'pri_fably_compat_test';

  if v_fixture_user_id is null then
    raise exception 'A business-owner UUID fixture is required for the legacy UUID test';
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

  -- A UUID-shaped legacy custom_data value is not proof of checkout ownership.
  v_result_7_with_uuid := public.apply_paddle_subscription_event(
    v_subscription_id_7 || '_uuid',
    v_fixture_user_id,
    'ctm_fably_compat_test',
    'active',
    v_fixture_price_id,
    now() + interval '30 days',
    now() + interval '3 seconds'
  );

  select not exists (
    select 1 from public.subscriptions
    where paddle_subscription_id = v_subscription_id_7 || '_uuid'
  ) into v_uuid_owner_not_inserted;

  if v_result_7_with_uuid->>'accepted' is distinct from 'false'
    or v_result_7_with_uuid->>'reason' is distinct from 'eight_argument_rpc_required'
    or not v_uuid_owner_not_inserted
  then
    raise exception 'Legacy seven-argument RPC trusted a UUID-shaped owner: %, inserted=%',
      v_result_7_with_uuid, not v_uuid_owner_not_inserted;
  end if;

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
    or v_result_7->>'reason' is distinct from 'eight_argument_rpc_required'
    or not v_seven_not_inserted
  then
    raise exception 'Seven-argument RPC did not reject creation without a verified identity: %, inserted=%',
      v_result_7, not v_seven_not_inserted;
  end if;

  if v_result_8->>'accepted' is distinct from 'false'
    or v_result_8->>'reason' is distinct from 'verified_owner_required'
    or not v_eight_not_inserted
  then
    raise exception 'Eight-argument RPC did not reject ownerless subscription: %, inserted=%',
      v_result_8, not v_eight_not_inserted;
  end if;

  -- Reproduce the Production anomaly: an existing subscription row with no
  -- user_id and no business_id. Both RPC signatures must reject a webhook with
  -- no verified owner and leave that orphan row untouched.
  insert into public.subscriptions (
    user_id,
    business_id,
    paddle_customer_id,
    paddle_subscription_id,
    status,
    price_id,
    current_period_end,
    paddle_subscription_event_occurred_at,
    created_at,
    updated_at
  )
  values
    (null, null, 'ctm_fably_orphan_test', v_orphan_subscription_id_7, 'active',
      v_fixture_price_id, v_orphan_period_end, now() - interval '2 seconds', now(), now()),
    (null, null, 'ctm_fably_orphan_test', v_orphan_subscription_id_8, 'active',
      v_fixture_price_id, v_orphan_period_end, now() - interval '2 seconds', now(), now());

  v_orphan_7_result := public.apply_paddle_subscription_event(
    v_orphan_subscription_id_7,
    null,
    'ctm_fably_orphan_test',
    'canceled',
    null,
    now() + interval '46 days',
    now() + interval '1 second'
  );

  -- Even a UUID-shaped legacy owner must not claim an existing orphan row.
  v_orphan_7_uuid_result := public.apply_paddle_subscription_event(
    v_orphan_subscription_id_7,
    v_fixture_user_id,
    'ctm_fably_orphan_test',
    'canceled',
    v_fixture_price_id,
    now() + interval '46 days',
    now() + interval '2 seconds'
  );

  select
    user_id is null
    and business_id is null
    and status = 'active'
    and current_period_end = v_orphan_period_end
  into v_orphan_7_uuid_unchanged
  from public.subscriptions
  where paddle_subscription_id = v_orphan_subscription_id_7;

  v_orphan_8_result := public.apply_paddle_subscription_event(
    v_orphan_subscription_id_8,
    null,
    'ctm_fably_orphan_test',
    'canceled',
    null,
    null,
    now() + interval '1 second',
    now() + interval '1 second'
  );

  select
    user_id is null
    and business_id is null
    and status = 'active'
    and current_period_end = v_orphan_period_end
  into v_orphan_7_unchanged
  from public.subscriptions
  where paddle_subscription_id = v_orphan_subscription_id_7;

  select
    user_id is null
    and business_id is null
    and status = 'active'
    and current_period_end = v_orphan_period_end
  into v_orphan_8_unchanged
  from public.subscriptions
  where paddle_subscription_id = v_orphan_subscription_id_8;

  if v_orphan_7_result->>'accepted' is distinct from 'false'
    or v_orphan_7_result->>'reason' is distinct from 'verified_owner_required'
    or not v_orphan_7_unchanged
  then
    raise exception 'Seven-argument RPC changed/reaccepted an ownerless existing row: %, unchanged=%',
      v_orphan_7_result, v_orphan_7_unchanged;
  end if;

  if v_orphan_7_uuid_result->>'accepted' is distinct from 'false'
    or v_orphan_7_uuid_result->>'reason' is distinct from 'verified_owner_required'
    or not v_orphan_7_uuid_unchanged
  then
    raise exception 'Legacy seven-argument RPC claimed an orphan using a UUID-shaped owner: %, unchanged=%',
      v_orphan_7_uuid_result, v_orphan_7_uuid_unchanged;
  end if;

  if v_orphan_8_result->>'accepted' is distinct from 'false'
    or v_orphan_8_result->>'reason' is distinct from 'verified_owner_required'
    or not v_orphan_8_unchanged
  then
    raise exception 'Eight-argument RPC changed/reaccepted an ownerless existing row: %, unchanged=%',
      v_orphan_8_result, v_orphan_8_unchanged;
  end if;

  insert into febily_production_paddle_compatibility_test values (
    v_has_period_start,
    v_seven_present,
    v_eight_present,
    v_seven_owner_guard,
    v_eight_owner_guard,
    v_both_security_definer,
    v_both_search_path_safe,
    v_service_execute,
    v_authenticated_denied,
    v_anon_denied,
    v_result_7->>'accepted' = 'false',
    v_seven_not_inserted,
    v_result_7_with_uuid->>'accepted' = 'false',
    v_uuid_owner_not_inserted,
    v_result_8->>'accepted' = 'false',
    v_eight_not_inserted,
    v_orphan_7_result->>'accepted' = 'false',
    v_orphan_7_unchanged,
    v_orphan_7_uuid_result->>'accepted' = 'false',
    v_orphan_7_uuid_unchanged,
    v_orphan_8_result->>'accepted' = 'false',
    v_orphan_8_unchanged,
    v_ledger_rls_enabled,
    v_ledger_has_no_policies,
    v_ledger_public_denied,
    v_service_select_ledger,
    v_service_insert_ledger,
    v_service_update_ledger,
    v_service_delete_denied,
    v_service_truncate_denied,
    v_service_references_denied,
    v_service_trigger_denied,
    v_browser_ledger_denied
  );
end
$$;

select * from febily_production_paddle_compatibility_test;

rollback;
