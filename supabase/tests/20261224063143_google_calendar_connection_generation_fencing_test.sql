-- Rollback-only assertions for Google Calendar OAuth disconnect fencing.
-- Run only on the disposable PostgreSQL release rehearsal database.

begin;

-- Only execute the behavioral fixture in the two named local/CI disposable
-- databases. This prevents an empty hosted Staging/Production project from
-- becoming a test target merely because it has no Calendar connection rows.
do $disposable_database_guard$
begin
  if current_database() not in ('febily_full_sequence', 'febily_production_baseline')
    or current_user <> 'postgres' then
    raise exception 'Disposable-only test refused: expected postgres on febily_full_sequence or febily_production_baseline';
  end if;
end;
$disposable_database_guard$;

do $fencing_test$
declare
  v_generation_table regclass := to_regclass('public.business_calendar_connection_generations');
  v_grant_table regclass := to_regclass('public.google_calendar_account_grant_states');
  v_states regclass := to_regclass('public.business_calendar_oauth_states');
  v_begin oid := to_regprocedure('public.begin_business_google_calendar_disconnect(uuid,uuid)');
  v_save oid := to_regprocedure('public.save_business_google_calendar_connection(uuid,uuid,bigint,timestamptz,text,text,text,text[])');
  v_complete oid := to_regprocedure('public.complete_business_google_calendar_grant_revocation(text,bigint)');
  v_cleanup oid := to_regprocedure('public.cleanup_stale_google_calendar_account_grant_states()');
  v_definition text;
  v_generation_attnum smallint;
  v_business_id uuid;
  v_owner_id uuid;
  v_shared_owner_id uuid := gen_random_uuid();
  v_generation bigint;
  v_before_generation bigint;
  v_result jsonb;
  v_complete_result jsonb;
  v_stored_token text;
  v_oauth_started_at timestamptz := clock_timestamp() - interval '1 minute';
  v_grant_generation bigint;
  v_shared_business_id uuid;
  v_shared_generation bigint;
  v_cleanup_count integer;
begin
  if v_generation_table is null or v_grant_table is null or v_states is null then
    raise exception 'Google Calendar generation, grant-state, or OAuth state table is missing';
  end if;

  -- This behavioral test deletes/replaces connection rows for its selected
  -- business inside the rollback-only transaction. Never run it against a
  -- populated Staging/Production database, even though the final statement is
  -- ROLLBACK: refuse before selecting a business or invoking any RPC.
  if exists (select 1 from public.business_calendar_connections) then
    raise exception 'Disposable-only test refused: business_calendar_connections contains existing rows';
  end if;

  if exists (
    select 1
    from public.google_calendar_account_grant_states
    where account_email_normalized in (
      'febily-fence-test@example.invalid',
      'febily-orphan-grant-test@example.invalid'
    )
  ) then
    raise exception 'Disposable-only test refused: synthetic Google grant fixtures already exist';
  end if;

  if not (select relrowsecurity from pg_class where oid = v_generation_table)
    or not (select relrowsecurity from pg_class where oid = v_grant_table) then
    raise exception 'Google Calendar generation and grant-state tables must have RLS enabled';
  end if;

  foreach v_definition in array array['SELECT','INSERT','UPDATE','DELETE','TRUNCATE','REFERENCES','TRIGGER']
  loop
    if has_table_privilege('anon', v_generation_table, v_definition)
      or has_table_privilege('authenticated', v_generation_table, v_definition)
      or has_table_privilege('anon', v_grant_table, v_definition)
      or has_table_privilege('authenticated', v_grant_table, v_definition) then
      raise exception 'Browser role retains % on a Google Calendar fencing table', v_definition;
    end if;
  end loop;

  foreach v_definition in array array['SELECT','INSERT','UPDATE','DELETE','TRUNCATE','REFERENCES','TRIGGER']
  loop
    if has_table_privilege('service_role', v_generation_table, v_definition) <>
         (v_definition = any(array['SELECT','INSERT','UPDATE']::text[]))
      or has_table_privilege('service_role', v_grant_table, v_definition) <>
         (v_definition = any(array['SELECT','INSERT','UPDATE']::text[])) then
      raise exception 'Google Calendar fencing table service_role privilege mismatch: %', v_definition;
    end if;
  end loop;

  select a.attnum into v_generation_attnum
  from pg_attribute a
  where a.attrelid = v_states
    and a.attname = 'connection_generation'
    and a.attnotnull
    and not a.attisdropped;

  if v_generation_attnum is null
    or not exists (
      select 1 from pg_attrdef d
      where d.adrelid = v_states
        and d.adnum = v_generation_attnum
        and pg_get_expr(d.adbin, d.adrelid) = '0'
    ) then
    raise exception 'OAuth state generation must be a NOT NULL zero-default column';
  end if;

  if v_begin is null or v_save is null or v_complete is null or v_cleanup is null then
    raise exception 'Google Calendar generation or account-grant RPCs are missing';
  end if;

  if has_function_privilege('anon', v_begin, 'EXECUTE')
    or has_function_privilege('authenticated', v_begin, 'EXECUTE')
    or has_function_privilege('anon', v_save, 'EXECUTE')
    or has_function_privilege('authenticated', v_save, 'EXECUTE')
    or has_function_privilege('anon', v_complete, 'EXECUTE')
    or has_function_privilege('authenticated', v_complete, 'EXECUTE')
    or has_function_privilege('anon', v_cleanup, 'EXECUTE')
    or has_function_privilege('authenticated', v_cleanup, 'EXECUTE')
    or not has_function_privilege('service_role', v_begin, 'EXECUTE')
    or not has_function_privilege('service_role', v_save, 'EXECUTE')
    or not has_function_privilege('service_role', v_complete, 'EXECUTE')
    or not has_function_privilege('service_role', v_cleanup, 'EXECUTE') then
    raise exception 'Google Calendar fencing RPC execution ACL is not service-role-only';
  end if;

  if not (select p.prosecdef
      and p.proconfig @> ARRAY['search_path=pg_catalog, public, pg_temp']
      from pg_proc p where p.oid = v_begin)
    or not (select p.prosecdef
      and p.proconfig @> ARRAY['search_path=pg_catalog, public, pg_temp']
      from pg_proc p where p.oid = v_save)
    or not (select p.prosecdef
      and p.proconfig @> ARRAY['search_path=pg_catalog, public, pg_temp']
      from pg_proc p where p.oid = v_complete)
    or not (select p.prosecdef
      and p.proconfig @> ARRAY['search_path=pg_catalog, public, pg_temp']
      from pg_proc p where p.oid = v_cleanup) then
    raise exception 'Google Calendar fencing RPCs must be SECURITY DEFINER with a pinned search_path';
  end if;

  select lower(pg_get_functiondef(v_begin)) into v_definition;
  if position('generation_row.generation + 1' in v_definition) = 0
    or position('connection_status = ''revoked''' in v_definition) = 0
    or position('google_calendar_account_grant_states' in v_definition) = 0
    or position('revocation_status = ''pending''' in v_definition) = 0
    or position('interval ''10 minutes''' in v_definition) = 0 then
    raise exception 'Disconnect RPC must fence business callbacks and acquire a bounded account grant-revocation lease';
  end if;

  select lower(pg_get_functiondef(v_save)) into v_definition;
  if position('for update' in v_definition) = 0
    or position('on conflict (account_email_normalized) do update' in v_definition) = 0
    or position('p_expected_generation' in v_definition) = 0
    or position('p_oauth_state_created_at' in v_definition) = 0
    or position('last_revocation_completed_at' in v_definition) = 0
    or position('google_account_grant_revocation_pending' in v_definition) = 0
    or position('google_account_grant_attempt_superseded' in v_definition) = 0 then
    raise exception 'Save RPC must serialize account grant state and reject pending or pre-revocation OAuth states';
  end if;

  select lower(pg_get_functiondef(v_complete)) into v_definition;
  if position('for update' in v_definition) = 0
    or position('active_shared_connection_found' in v_definition) = 0
    or position('last_revocation_completed_at = clock_timestamp()' in v_definition) = 0 then
    raise exception 'Completion RPC must lock the account state, recheck active connections, and stamp completion';
  end if;

  select lower(pg_get_functiondef(v_cleanup)) into v_definition;
  if position('interval ''15 minutes''' in v_definition) = 0
    or position('for update skip locked' in v_definition) = 0
    or position('not exists' in v_definition) = 0
    or position('business_calendar_connections' in v_definition) = 0
    or position('revocation_status = ''ready''' in v_definition) = 0 then
    raise exception 'Grant-state cleanup must retain pending/connected records through the OAuth expiry grace period';
  end if;

  if not exists (
    select 1 from pg_policies
    where schemaname = 'public'
      and tablename = 'business_calendar_connection_generations'
      and policyname = 'business_calendar_connection_generations_service_role_select'
      and cmd = 'SELECT'
      and roles = array['service_role']::name[]
  ) or not exists (
    select 1 from pg_policies
    where schemaname = 'public'
      and tablename = 'business_calendar_connection_generations'
      and policyname = 'business_calendar_connection_generations_service_role_insert'
      and cmd = 'INSERT'
      and roles = array['service_role']::name[]
  ) or not exists (
    select 1 from pg_policies
    where schemaname = 'public'
      and tablename = 'business_calendar_connection_generations'
      and policyname = 'business_calendar_connection_generations_service_role_update'
      and cmd = 'UPDATE'
      and roles = array['service_role']::name[]
  ) or not exists (
    select 1 from pg_policies
    where schemaname = 'public'
      and tablename = 'google_calendar_account_grant_states'
      and policyname = 'google_calendar_account_grant_states_service_role_select'
      and cmd = 'SELECT'
      and roles = array['service_role']::name[]
  ) or not exists (
    select 1 from pg_policies
    where schemaname = 'public'
      and tablename = 'google_calendar_account_grant_states'
      and policyname = 'google_calendar_account_grant_states_service_role_insert'
      and cmd = 'INSERT'
      and roles = array['service_role']::name[]
  ) or not exists (
    select 1 from pg_policies
    where schemaname = 'public'
      and tablename = 'google_calendar_account_grant_states'
      and policyname = 'google_calendar_account_grant_states_service_role_update'
      and cmd = 'UPDATE'
      and roles = array['service_role']::name[]
  ) then
    raise exception 'Service-role RLS policies for Google Calendar fencing tables are incomplete';
  end if;

  select b.id, b.owner_id
    into v_business_id, v_owner_id
  from public.businesses b
  where b.owner_id is not null
  order by b.id
  limit 1;
  if not found then
    raise exception 'A disposable owned business fixture is required for the generation-fencing behavior test';
  end if;

  select g.generation
    into v_before_generation
  from public.business_calendar_connection_generations g
  where g.business_id = v_business_id;
  if not found then
    raise exception 'The fixture business is missing its generation row';
  end if;

  v_result := public.begin_business_google_calendar_disconnect(v_business_id, v_owner_id);
  if v_result ->> 'result' IS DISTINCT FROM 'disconnected'
    or v_result ->> 'connection_status' is not null
    or (v_result ->> 'generation')::bigint IS DISTINCT FROM v_before_generation + 1
    or (v_result ->> 'google_grant_revocation_required')::boolean IS DISTINCT FROM false then
    raise exception 'Disconnect without a saved connection did not advance its generation safely';
  end if;

  v_result := public.save_business_google_calendar_connection(
    v_business_id, v_owner_id, v_before_generation, v_oauth_started_at,
    'primary', 'febily-fence-test@example.invalid', 'synthetic-encrypted-refresh-token-1',
    ARRAY['https://www.googleapis.com/auth/calendar.events']::text[]
  );
  if v_result ->> 'result' IS DISTINCT FROM 'google_connection_attempt_superseded'
    or exists (
      select 1 from public.business_calendar_connections
      where business_id = v_business_id
    ) then
    raise exception 'A pre-disconnect OAuth callback recreated a missing connection';
  end if;

  select g.generation into v_generation
  from public.business_calendar_connection_generations g
  where g.business_id = v_business_id;

  v_oauth_started_at := clock_timestamp() - interval '1 minute';
  v_result := public.save_business_google_calendar_connection(
    v_business_id, v_owner_id, v_generation, v_oauth_started_at,
    'primary', 'febily-fence-test@example.invalid', 'synthetic-encrypted-refresh-token-1',
    ARRAY['https://www.googleapis.com/auth/calendar.events']::text[]
  );
  if v_result ->> 'result' IS DISTINCT FROM 'saved' then
    raise exception 'A current OAuth generation could not save a fresh connection';
  end if;
  select g.generation into v_generation
  from public.business_calendar_connection_generations g
  where g.business_id = v_business_id;

  v_result := public.save_business_google_calendar_connection(
    v_business_id, v_owner_id, v_generation, v_oauth_started_at + interval '1 second',
    'primary', 'different-google-account@example.invalid', 'synthetic-encrypted-refresh-token-2',
    ARRAY['https://www.googleapis.com/auth/calendar.events']::text[]
  );
  if v_result ->> 'result' IS DISTINCT FROM 'existing_google_account_must_be_disconnected' then
    raise exception 'A different Google account overwrote an active stored grant';
  end if;
  select c.refresh_token_encrypted into v_stored_token
  from public.business_calendar_connections c
  where c.business_id = v_business_id;
  if v_stored_token IS DISTINCT FROM 'synthetic-encrypted-refresh-token-1' then
    raise exception 'Rejected account switching changed the stored refresh token';
  end if;

  v_before_generation := v_generation;
  v_result := public.begin_business_google_calendar_disconnect(v_business_id, v_owner_id);
  if v_result ->> 'result' IS DISTINCT FROM 'disconnected'
    or v_result ->> 'connection_status' IS DISTINCT FROM 'revoked'
    or v_result ->> 'account_email' IS DISTINCT FROM 'febily-fence-test@example.invalid'
    or v_result ->> 'refresh_token_encrypted' IS DISTINCT FROM 'synthetic-encrypted-refresh-token-1'
    or (v_result ->> 'generation')::bigint IS DISTINCT FROM v_before_generation + 1
    or (v_result ->> 'google_grant_revocation_required')::boolean IS DISTINCT FROM true
    or (v_result ->> 'google_grant_revocation_pending')::boolean IS DISTINCT FROM false then
    raise exception 'Disconnect did not atomically fence and acquire the account grant revocation lease';
  end if;
  v_grant_generation := (v_result ->> 'google_grant_revocation_generation')::bigint;

  v_result := public.save_business_google_calendar_connection(
    v_business_id, v_owner_id, v_before_generation, v_oauth_started_at,
    'primary', 'febily-fence-test@example.invalid', 'synthetic-encrypted-refresh-token-3',
    ARRAY['https://www.googleapis.com/auth/calendar.events']::text[]
  );
  if v_result ->> 'result' IS DISTINCT FROM 'google_connection_attempt_superseded' then
    raise exception 'An in-flight OAuth callback was not rejected after disconnect';
  end if;

  select g.generation into v_generation
  from public.business_calendar_connection_generations g
  where g.business_id = v_business_id;

  v_result := public.save_business_google_calendar_connection(
    v_business_id, v_owner_id, v_generation, clock_timestamp(),
    'primary', 'febily-fence-test@example.invalid', 'synthetic-encrypted-refresh-token-3',
    ARRAY['https://www.googleapis.com/auth/calendar.events']::text[]
  );
  if v_result ->> 'result' IS DISTINCT FROM 'google_account_grant_revocation_pending' then
    raise exception 'OAuth save did not remain blocked while account grant revocation is pending';
  end if;

  v_complete_result := public.complete_business_google_calendar_grant_revocation(
    'FEBILY-FENCE-TEST@example.invalid', v_grant_generation
  );
  if v_complete_result ->> 'result' IS DISTINCT FROM 'completed' then
    raise exception 'Current account grant revocation could not be completed';
  end if;

  v_result := public.save_business_google_calendar_connection(
    v_business_id, v_owner_id, v_generation, v_oauth_started_at,
    'primary', 'febily-fence-test@example.invalid', 'synthetic-encrypted-refresh-token-3',
    ARRAY['https://www.googleapis.com/auth/calendar.events']::text[]
  );
  if v_result ->> 'result' IS DISTINCT FROM 'google_account_grant_attempt_superseded' then
    raise exception 'An OAuth state created before completed grant revocation was not rejected';
  end if;

  delete from public.business_calendar_connections
  where business_id = v_business_id;
  v_oauth_started_at := clock_timestamp() + interval '1 second';
  v_result := public.save_business_google_calendar_connection(
    v_business_id, v_owner_id, v_generation, v_oauth_started_at,
    'primary', 'febily-fence-test@example.invalid', 'synthetic-encrypted-refresh-token-4',
    ARRAY['https://www.googleapis.com/auth/calendar.events']::text[]
  );
  if v_result ->> 'result' IS DISTINCT FROM 'saved' then
    raise exception 'A fresh OAuth flow could not reconnect after account-wide grant revocation completed';
  end if;
  select g.generation into v_generation
  from public.business_calendar_connection_generations g
  where g.business_id = v_business_id;

  -- A separate business owner uses the same verified Google account. This
  -- proves that grant coordination is account-wide across different Febily
  -- owners without relying on duplicate business rows for one owner.
  insert into auth.users (id) values (v_shared_owner_id);

  insert into public.businesses (
    id, owner_id, business_name, business_type, timezone
  )
  values (
    gen_random_uuid(),
    v_shared_owner_id,
    'Febily shared Google grant fixture ' || gen_random_uuid()::text,
    'salon',
    'UTC'
  )
  returning id into v_shared_business_id;

  insert into public.business_calendar_connection_generations (business_id, generation)
  values (v_shared_business_id, 0);

  v_oauth_started_at := clock_timestamp() + interval '1 second';
  v_result := public.save_business_google_calendar_connection(
    v_shared_business_id, v_shared_owner_id, 0, v_oauth_started_at,
    'secondary-calendar-fixture-id', 'FEBILY-FENCE-TEST@example.invalid', 'synthetic-shared-refresh-token',
    ARRAY['https://www.googleapis.com/auth/calendar.events']::text[]
  );
  if v_result ->> 'result' IS DISTINCT FROM 'saved' then
    raise exception 'A second business could not connect to the shared Google account';
  end if;

  v_before_generation := v_generation;
  v_result := public.begin_business_google_calendar_disconnect(v_business_id, v_owner_id);
  if v_result ->> 'result' IS DISTINCT FROM 'disconnected'
    or v_result ->> 'connection_status' IS DISTINCT FROM 'revoked'
    or (v_result ->> 'generation')::bigint IS DISTINCT FROM v_before_generation + 1
    or (v_result ->> 'google_grant_revocation_required')::boolean IS DISTINCT FROM false
    or (v_result ->> 'google_grant_revocation_pending')::boolean IS DISTINCT FROM false then
    raise exception 'Disconnect revoked a shared Google grant still used by another business';
  end if;

  if not exists (
    select 1
    from public.business_calendar_connections c
    where c.business_id = v_shared_business_id
      and c.connection_status = 'connected'
      and lower(btrim(c.account_email)) = 'febily-fence-test@example.invalid'
  ) then
    raise exception 'Disconnecting one business changed the other business shared Google connection';
  end if;

  delete from public.business_calendar_connections
  where business_id = v_business_id;

  v_result := public.begin_business_google_calendar_disconnect(v_shared_business_id, v_shared_owner_id);
  if v_result ->> 'result' IS DISTINCT FROM 'disconnected'
    or v_result ->> 'connection_status' IS DISTINCT FROM 'revoked'
    or (v_result ->> 'google_grant_revocation_required')::boolean IS DISTINCT FROM true
    or (v_result ->> 'google_grant_revocation_pending')::boolean IS DISTINCT FROM false then
    raise exception 'Final business disconnect did not acquire the shared Google grant revocation lease';
  end if;
  v_grant_generation := (v_result ->> 'google_grant_revocation_generation')::bigint;

  -- Simulate a crashed owner of the provider-revocation lease. A retry after
  -- the bounded lease expires must take over with a new generation.
  update public.google_calendar_account_grant_states
  set revocation_started_at = clock_timestamp() - interval '11 minutes'
  where account_email_normalized = 'febily-fence-test@example.invalid'
    and revocation_status = 'pending'
    and revocation_generation = v_grant_generation;

  v_result := public.begin_business_google_calendar_disconnect(v_shared_business_id, v_shared_owner_id);
  if v_result ->> 'result' IS DISTINCT FROM 'disconnected'
    or (v_result ->> 'google_grant_revocation_required')::boolean IS DISTINCT FROM true
    or (v_result ->> 'google_grant_revocation_pending')::boolean IS DISTINCT FROM false
    or (v_result ->> 'google_grant_revocation_generation')::bigint IS DISTINCT FROM v_grant_generation + 1 then
    raise exception 'An expired Google grant revocation lease was not safely taken over';
  end if;
  v_shared_generation := (v_result ->> 'google_grant_revocation_generation')::bigint;

  v_complete_result := public.complete_business_google_calendar_grant_revocation(
    'febily-fence-test@example.invalid', v_grant_generation
  );
  if v_complete_result ->> 'result' IS DISTINCT FROM 'google_account_grant_attempt_superseded' then
    raise exception 'An expired revocation lease owner was allowed to complete after takeover';
  end if;

  v_complete_result := public.complete_business_google_calendar_grant_revocation(
    'febily-fence-test@example.invalid', v_shared_generation
  );
  if v_complete_result ->> 'result' IS DISTINCT FROM 'completed' then
    raise exception 'The current Google grant revocation lease owner could not complete safely';
  end if;

  -- Even after provider revocation is complete, retain the account marker
  -- while any local connection row remains (including revoked cleanup).
  update public.google_calendar_account_grant_states
  set updated_at = clock_timestamp() - interval '16 minutes',
      last_revocation_completed_at = clock_timestamp() - interval '16 minutes'
  where account_email_normalized = 'febily-fence-test@example.invalid';
  v_cleanup_count := public.cleanup_stale_google_calendar_account_grant_states();
  if v_cleanup_count <> 0
    or not exists (
      select 1 from public.google_calendar_account_grant_states
      where account_email_normalized = 'febily-fence-test@example.invalid'
    ) then
    raise exception 'Grant-state cleanup removed an account marker while a business connection row remained';
  end if;

  delete from public.business_calendar_connections
  where business_id = v_shared_business_id;
  delete from public.businesses
  where id = v_shared_business_id;

  v_cleanup_count := public.cleanup_stale_google_calendar_account_grant_states();
  if v_cleanup_count <> 1
    or exists (
      select 1 from public.google_calendar_account_grant_states
      where account_email_normalized = 'febily-fence-test@example.invalid'
    ) then
    raise exception 'Grant-state cleanup did not delete a completed idle account record after the grace period';
  end if;

  insert into public.google_calendar_account_grant_states (
    account_email_normalized, revocation_status, revocation_generation, updated_at
  )
  values (
    'febily-orphan-grant-test@example.invalid',
    'ready',
    0,
    clock_timestamp() - interval '16 minutes'
  );
  v_cleanup_count := public.cleanup_stale_google_calendar_account_grant_states();
  if v_cleanup_count <> 1
    or exists (
      select 1 from public.google_calendar_account_grant_states
      where account_email_normalized = 'febily-orphan-grant-test@example.invalid'
    ) then
    raise exception 'Grant-state cleanup did not remove an idle stale OAuth coordination record';
  end if;
end;
$fencing_test$;

rollback;

