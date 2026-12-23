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
end;
$fencing_test$;

rollback;
