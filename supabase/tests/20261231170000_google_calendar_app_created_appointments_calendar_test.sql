-- Rollback-only regression for the Febily-created Appointments calendar connection.
-- The migration adds a dedicated column and service-role-only atomic save RPC.
-- Run only on disposable PostgreSQL release-rehearsal databases.

begin;

do $disposable_database_guard$
begin
  if current_database() not in ('febily_full_sequence', 'febily_production_baseline')
    or current_user <> 'postgres' then
    raise exception 'Disposable-only test refused: expected postgres on febily_full_sequence or febily_production_baseline';
  end if;
end;
$disposable_database_guard$;

do $appointments_calendar_connection_test$
declare
  v_owner_id uuid := gen_random_uuid();
  v_wrong_owner_id uuid := gen_random_uuid();
  v_business_id uuid := gen_random_uuid();
  v_function regprocedure := to_regprocedure(
    'public.save_business_google_calendar_connection_with_appointments_calendar(uuid,uuid,bigint,timestamp with time zone,text,text,text,text,text[])'
  );
  v_security_definer boolean;
  v_search_path text[];
  v_function_owner text;
  v_invalid_result jsonb;
  v_wrong_owner_result jsonb;
  v_stale_generation_result jsonb;
  v_saved_result jsonb;
  v_generation bigint;
  v_calendar_id text;
  v_appointments_calendar_id text;
  v_account_email text;
  v_refresh_token_encrypted text;
  v_connection_status text;
  v_granted_scopes text[];
  v_connections integer;
begin
  if v_function is null
    or to_regprocedure(
      'public.save_business_google_calendar_connection(uuid,uuid,bigint,timestamp with time zone,text,text,text,text[])'
    ) is null
    or to_regclass('public.business_calendar_connections') is null
    or to_regclass('public.business_calendar_connection_generations') is null
    or to_regclass('public.google_calendar_account_grant_states') is null then
    raise exception 'App-created Calendar migration dependencies or RPC signatures are missing';
  end if;

  if not exists (
    select 1
    from information_schema.columns
    where table_schema = 'public'
      and table_name = 'business_calendar_connections'
      and column_name = 'appointments_calendar_id'
      and data_type = 'text'
  ) then
    raise exception 'appointments_calendar_id must be present as text';
  end if;

  select p.prosecdef, p.proconfig, r.rolname
    into v_security_definer, v_search_path, v_function_owner
  from pg_proc p
  join pg_roles r on r.oid = p.proowner
  where p.oid = v_function;

  if v_security_definer is not true
    or v_function_owner <> 'postgres'
    or not (coalesce(v_search_path, array[]::text[]) @> array['search_path=pg_catalog, public, pg_temp'])
    or not has_function_privilege('service_role', v_function, 'EXECUTE')
    or has_function_privilege('authenticated', v_function, 'EXECUTE')
    or has_function_privilege('anon', v_function, 'EXECUTE')
    or has_function_privilege('public', v_function, 'EXECUTE') then
    raise exception 'Appointments Calendar save RPC must be postgres-owned, SECURITY DEFINER, search-path pinned, and service-role-only';
  end if;

  insert into auth.users (id) values (v_owner_id), (v_wrong_owner_id);

  insert into public.businesses (
    id, owner_id, business_name, business_type, timezone
  ) values (
    v_business_id,
    v_owner_id,
    'Febily Appointments Calendar migration fixture',
    'salon',
    'UTC'
  );

  insert into public.business_calendar_connection_generations (
    business_id, generation
  ) values (v_business_id, 7);

  insert into public.google_calendar_account_grant_states (
    account_email_normalized
  ) values ('appointments-calendar-fixture@example.test');

  v_invalid_result :=
    public.save_business_google_calendar_connection_with_appointments_calendar(
      v_business_id,
      v_owner_id,
      7,
      clock_timestamp(),
      'salon-selected-calendar',
      '   ',
      'appointments-calendar-fixture@example.test',
      'synthetic-encrypted-refresh-token',
      array[
        'openid',
        'email',
        'https://www.googleapis.com/auth/calendar.events.freebusy',
        'https://www.googleapis.com/auth/calendar.app.created',
        'https://www.googleapis.com/auth/calendar.calendarlist.readonly'
      ]
    );

  select count(*) into v_connections
  from public.business_calendar_connections
  where business_id = v_business_id;

  if v_invalid_result->>'result' is distinct from 'invalid_appointments_calendar'
    or v_connections <> 0 then
    raise exception 'Blank Appointments calendar ID was not rejected without creating a connection: %, rows %',
      v_invalid_result, v_connections;
  end if;

  v_wrong_owner_result :=
    public.save_business_google_calendar_connection_with_appointments_calendar(
      v_business_id,
      v_wrong_owner_id,
      7,
      clock_timestamp(),
      'salon-selected-calendar',
      'febily-appointments-calendar',
      'appointments-calendar-fixture@example.test',
      'synthetic-encrypted-refresh-token',
      array[
        'openid',
        'email',
        'https://www.googleapis.com/auth/calendar.events.freebusy',
        'https://www.googleapis.com/auth/calendar.app.created',
        'https://www.googleapis.com/auth/calendar.calendarlist.readonly'
      ]
    );

  v_stale_generation_result :=
    public.save_business_google_calendar_connection_with_appointments_calendar(
      v_business_id,
      v_owner_id,
      6,
      clock_timestamp(),
      'salon-selected-calendar',
      'febily-appointments-calendar',
      'appointments-calendar-fixture@example.test',
      'synthetic-encrypted-refresh-token',
      array[
        'openid',
        'email',
        'https://www.googleapis.com/auth/calendar.events.freebusy',
        'https://www.googleapis.com/auth/calendar.app.created',
        'https://www.googleapis.com/auth/calendar.calendarlist.readonly'
      ]
    );

  select count(*) into v_connections
  from public.business_calendar_connections
  where business_id = v_business_id;

  if v_wrong_owner_result->>'result' is distinct from 'business_ownership_check_failed'
    or v_stale_generation_result->>'result' is distinct from 'google_connection_attempt_superseded'
    or v_connections <> 0 then
    raise exception 'Owner or stale-generation guard was not preserved: wrong owner %, stale generation %, rows %',
      v_wrong_owner_result, v_stale_generation_result, v_connections;
  end if;

  v_saved_result :=
    public.save_business_google_calendar_connection_with_appointments_calendar(
      v_business_id,
      v_owner_id,
      7,
      clock_timestamp(),
      'salon-selected-calendar',
      'febily-created-appointments-calendar',
      'appointments-calendar-fixture@example.test',
      'synthetic-encrypted-refresh-token',
      array[
        'openid',
        'email',
        'https://www.googleapis.com/auth/calendar.events.freebusy',
        'https://www.googleapis.com/auth/calendar.app.created',
        'https://www.googleapis.com/auth/calendar.calendarlist.readonly'
      ]
    );

  select
    c.calendar_id,
    c.appointments_calendar_id,
    c.account_email,
    c.refresh_token_encrypted,
    c.connection_status,
    c.granted_scopes,
    g.generation
  into
    v_calendar_id,
    v_appointments_calendar_id,
    v_account_email,
    v_refresh_token_encrypted,
    v_connection_status,
    v_granted_scopes,
    v_generation
  from public.business_calendar_connections c
  join public.business_calendar_connection_generations g
    on g.business_id = c.business_id
  where c.business_id = v_business_id;

  if v_saved_result->>'result' is distinct from 'saved'
    or (v_saved_result->>'generation')::bigint <> 8
    or v_generation <> 8
    or v_calendar_id is distinct from 'salon-selected-calendar'
    or v_appointments_calendar_id is distinct from 'febily-created-appointments-calendar'
    or v_calendar_id = v_appointments_calendar_id
    or v_account_email is distinct from 'appointments-calendar-fixture@example.test'
    or v_refresh_token_encrypted is distinct from 'synthetic-encrypted-refresh-token'
    or v_connection_status is distinct from 'connected'
    or not (v_granted_scopes @> array[
      'openid',
      'email',
      'https://www.googleapis.com/auth/calendar.events.freebusy',
      'https://www.googleapis.com/auth/calendar.app.created',
      'https://www.googleapis.com/auth/calendar.calendarlist.readonly'
    ]) then
    raise exception 'Valid Appointments Calendar connection was not atomically saved: result %, generation %, salon calendar %, appointments calendar %, email %, status %, scopes %',
      v_saved_result, v_generation, v_calendar_id, v_appointments_calendar_id,
      v_account_email, v_connection_status, v_granted_scopes;
  end if;
end;
$appointments_calendar_connection_test$;

rollback;
