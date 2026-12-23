-- Rollback-only assertions for Google Calendar OAuth disconnect fencing.
-- Run only on the disposable PostgreSQL release rehearsal database.

begin;

do $fencing_test$
declare
  v_table regclass := to_regclass('public.business_calendar_connection_generations');
  v_states regclass := to_regclass('public.business_calendar_oauth_states');
  v_begin oid := to_regprocedure('public.begin_business_google_calendar_disconnect(uuid,uuid)');
  v_save oid := to_regprocedure('public.save_business_google_calendar_connection(uuid,uuid,bigint,text,text,text,text[])');
  v_definition text;
  v_generation_attnum smallint;
  v_business_id uuid;
  v_owner_id uuid;
  v_generation bigint;
  v_before_generation bigint;
  v_result jsonb;
  v_stored_token text;
begin
  if v_table is null or v_states is null then
    raise exception 'Google Calendar generation or OAuth state table is missing';
  end if;

  if not (select relrowsecurity from pg_class where oid = v_table) then
    raise exception 'Google Calendar generation table must have RLS enabled';
  end if;

  foreach v_definition in array array['SELECT','INSERT','UPDATE','DELETE','TRUNCATE','REFERENCES','TRIGGER']
  loop
    if has_table_privilege('anon', v_table, v_definition)
      or has_table_privilege('authenticated', v_table, v_definition) then
      raise exception 'Browser role retains % on Google Calendar generation table', v_definition;
    end if;
  end loop;

  foreach v_definition in array array['SELECT','INSERT','UPDATE','DELETE','TRUNCATE','REFERENCES','TRIGGER']
  loop
    if has_table_privilege('service_role', v_table, v_definition) <>
      (v_definition = any(array['SELECT','INSERT','UPDATE']::text[])) then
      raise exception 'Google Calendar generation table service_role privilege mismatch: %', v_definition;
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

  if v_begin is null or v_save is null then
    raise exception 'Generation fencing RPCs are missing';
  end if;

  if has_function_privilege('anon', v_begin, 'EXECUTE')
    or has_function_privilege('authenticated', v_begin, 'EXECUTE')
    or has_function_privilege('anon', v_save, 'EXECUTE')
    or has_function_privilege('authenticated', v_save, 'EXECUTE')
    or not has_function_privilege('service_role', v_begin, 'EXECUTE')
    or not has_function_privilege('service_role', v_save, 'EXECUTE') then
    raise exception 'Generation fencing RPC execution ACL is not service-role-only';
  end if;

  if not (select p.prosecdef
      and p.proconfig @> ARRAY['search_path=pg_catalog, public, pg_temp']
      from pg_proc p where p.oid = v_begin)
    or not (select p.prosecdef
      and p.proconfig @> ARRAY['search_path=pg_catalog, public, pg_temp']
      from pg_proc p where p.oid = v_save) then
    raise exception 'Generation fencing RPCs must be SECURITY DEFINER with a pinned search_path';
  end if;

  select lower(pg_get_functiondef(v_begin)) into v_definition;
  if position('generation_row.generation + 1' in v_definition) = 0
    or position('connection_status = ''revoked''' in v_definition) = 0 then
    raise exception 'Disconnect RPC must increment the generation and mark the saved connection revoked';
  end if;

  select lower(pg_get_functiondef(v_save)) into v_definition;
  if position('for update' in v_definition) = 0
    or position('p_expected_generation' in v_definition) = 0
    or position('google_connection_attempt_superseded' in v_definition) = 0 then
    raise exception 'Save RPC must lock and compare the OAuth generation before writing';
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
  ) then
    raise exception 'Service-role RLS policies for generation fencing are incomplete';
  end if;

  -- Exercise the RPC state transitions on the disposable baseline's first
  -- owned business. This is rollback-only: no existing provider credential is
  -- present in the synthetic fixture, and the whole test ends with ROLLBACK.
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

  -- Disconnect must advance the generation even when no connection row
  -- exists, so an OAuth callback started earlier cannot recreate a grant.
  v_result := public.begin_business_google_calendar_disconnect(v_business_id, v_owner_id);
  if v_result ->> 'result' IS DISTINCT FROM 'disconnected'
    or v_result ->> 'connection_status' is not null
    or (v_result ->> 'generation')::bigint IS DISTINCT FROM v_before_generation + 1 then
    raise exception 'Disconnect without a saved connection did not advance the generation';
  end if;

  v_result := public.save_business_google_calendar_connection(
    v_business_id, v_owner_id, v_before_generation, 'primary',
    'febily-fence-test@example.invalid', 'synthetic-encrypted-refresh-token-1',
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

  -- The current generation may create a fresh connection after disconnect
  -- completed and there is no revoked row left to clean up.
  v_result := public.save_business_google_calendar_connection(
    v_business_id, v_owner_id, v_generation, 'primary',
    'febily-fence-test@example.invalid', 'synthetic-encrypted-refresh-token-1',
    ARRAY['https://www.googleapis.com/auth/calendar.events']::text[]
  );
  if v_result ->> 'result' IS DISTINCT FROM 'saved' then
    raise exception 'A current OAuth generation could not save a fresh connection';
  end if;

  -- A different account cannot overwrite a still-connected account grant.
  v_result := public.save_business_google_calendar_connection(
    v_business_id, v_owner_id, v_generation, 'primary',
    'different-google-account@example.invalid', 'synthetic-encrypted-refresh-token-2',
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

  -- Disconnecting an existing grant advances the generation and atomically
  -- marks the row revoked before provider revocation occurs outside SQL.
  v_before_generation := v_generation;
  v_result := public.begin_business_google_calendar_disconnect(v_business_id, v_owner_id);
  if v_result ->> 'result' <> 'disconnected'
    or v_result ->> 'connection_status' IS DISTINCT FROM 'revoked'
    or v_result ->> 'refresh_token_encrypted' IS DISTINCT FROM 'synthetic-encrypted-refresh-token-1'
    or (v_result ->> 'generation')::bigint <> v_before_generation + 1 then
    raise exception 'Disconnect did not atomically fence and return the disabled grant';
  end if;

  v_result := public.save_business_google_calendar_connection(
    v_business_id, v_owner_id, v_before_generation, 'primary',
    'febily-fence-test@example.invalid', 'synthetic-encrypted-refresh-token-3',
    ARRAY['https://www.googleapis.com/auth/calendar.events']::text[]
  );
  if v_result ->> 'result' <> 'google_connection_attempt_superseded' then
    raise exception 'An in-flight OAuth callback was not rejected after disconnect';
  end if;

  select g.generation into v_generation
  from public.business_calendar_connection_generations g
  where g.business_id = v_business_id;
  v_result := public.save_business_google_calendar_connection(
    v_business_id, v_owner_id, v_generation, 'primary',
    'febily-fence-test@example.invalid', 'synthetic-encrypted-refresh-token-3',
    ARRAY['https://www.googleapis.com/auth/calendar.events']::text[]
  );
  if v_result ->> 'result' IS DISTINCT FROM 'google_disconnect_cleanup_pending' then
    raise exception 'OAuth save did not remain blocked while the revoked connection awaits cleanup';
  end if;

  -- Model successful external revocation and local cleanup, then ensure the
  -- current generation can reconnect with a new account/grant.
  delete from public.business_calendar_connections
  where business_id = v_business_id;
  v_result := public.save_business_google_calendar_connection(
    v_business_id, v_owner_id, v_generation, 'primary',
    'new-google-account@example.invalid', 'synthetic-encrypted-refresh-token-4',
    ARRAY['https://www.googleapis.com/auth/calendar.events']::text[]
  );
  if v_result ->> 'result' <> 'saved' then
    raise exception 'A new Google account could not connect after cleanup completed';
  end if;
end;
$fencing_test$;

rollback;
