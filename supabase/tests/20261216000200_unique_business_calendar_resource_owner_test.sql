-- Febily Staging-only regression test for unique Google Calendar resource ownership.
-- No Google API, OAuth, or provider call is made. All fixtures are temporary.

begin;

create temporary table febily_calendar_resource_owner_test (
  account_email text,
  calendar_id text not null,
  calendar_resource_key text generated always as (
    case
      when lower(btrim(calendar_id)) = 'primary'
        then nullif(lower(btrim(account_email)), '')
      when position('@' in btrim(calendar_id)) > 0
        then lower(btrim(calendar_id))
      else nullif(btrim(calendar_id), '')
    end
  ) stored
);

create unique index febily_calendar_resource_owner_test_uidx
  on febily_calendar_resource_owner_test (calendar_resource_key)
  where calendar_resource_key is not null;

create temporary table febily_calendar_resource_owner_test_results (
  generated_column_installed boolean,
  unique_index_installed boolean,
  different_primary_calendars_allowed boolean,
  primary_alias_matches_canonical_email boolean,
  shared_secondary_calendar_rejected boolean,
  separate_secondary_calendars_allowed boolean,
  existing_resource_duplicates integer
);

do $$
declare
  v_generated boolean;
  v_index boolean;
  v_different_primary_allowed boolean := false;
  v_primary_alias_rejected boolean := false;
  v_shared_calendar_rejected boolean := false;
  v_separate_secondary_allowed boolean := false;
  v_duplicates integer;
begin
  select exists (
    select 1
    from pg_attribute a
    join pg_class t on t.oid = a.attrelid
    join pg_namespace n on n.oid = t.relnamespace
    where n.nspname = 'public'
      and t.relname = 'business_calendar_connections'
      and a.attname = 'calendar_resource_key'
      and a.attgenerated = 's'
      and not a.attisdropped
  ) into v_generated;

  select exists (
    select 1
    from pg_indexes
    where schemaname = 'public'
      and indexname = 'business_calendar_connections_resource_owner_uidx'
  ) into v_index;

  if not v_generated or not v_index then
    raise exception 'Unique Google Calendar ownership migration is not installed';
  end if;

  if not exists (
    select 1
    from pg_constraint c
    join pg_class t on t.oid = c.conrelid
    join pg_namespace n on n.oid = t.relnamespace
    where n.nspname = 'public'
      and t.relname = 'business_calendar_connections'
      and c.conname = 'business_calendar_connections_calendar_resource_valid_check'
      and c.contype = 'c'
  ) then
    raise exception 'Google Calendar resource identity validation constraint is missing';
  end if;

  insert into febily_calendar_resource_owner_test (account_email, calendar_id)
  values ('owner-one@gmail.com', 'primary');

  insert into febily_calendar_resource_owner_test (account_email, calendar_id)
  values ('owner-two@gmail.com', 'primary');
  v_different_primary_allowed := true;

  begin
    insert into febily_calendar_resource_owner_test (account_email, calendar_id)
    values ('another-login@gmail.com', 'OWNER-ONE@gmail.com');
  exception when unique_violation then
    v_primary_alias_rejected := true;
  end;

  insert into febily_calendar_resource_owner_test (account_email, calendar_id)
  values ('owner-one@gmail.com', 'salon-one@group.calendar.google.com');
  v_separate_secondary_allowed := true;

  begin
    insert into febily_calendar_resource_owner_test (account_email, calendar_id)
    values ('owner-three@gmail.com', 'salon-one@group.calendar.google.com');
  exception when unique_violation then
    v_shared_calendar_rejected := true;
  end;

  select count(*)
    into v_duplicates
    from (
      select calendar_resource_key
      from public.business_calendar_connections
      where calendar_resource_key is not null
      group by calendar_resource_key
      having count(*) > 1
    ) d;

  insert into febily_calendar_resource_owner_test_results values (
    v_generated,
    v_index,
    v_different_primary_allowed,
    v_primary_alias_rejected,
    v_shared_calendar_rejected,
    v_separate_secondary_allowed,
    v_duplicates
  );

  if not v_different_primary_allowed
    or not v_primary_alias_rejected
    or not v_shared_calendar_rejected
    or not v_separate_secondary_allowed
    or v_duplicates <> 0
  then
    raise exception
      'Calendar resource ownership assertion failed: different primary %, primary alias rejected %, shared secondary rejected %, separate secondary allowed %, existing duplicate resources %',
      v_different_primary_allowed,
      v_primary_alias_rejected,
      v_shared_calendar_rejected,
      v_separate_secondary_allowed,
      v_duplicates;
  end if;
end
$$;

select * from febily_calendar_resource_owner_test_results;

rollback;
