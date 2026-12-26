-- Febily: one Google Calendar resource may be assigned to only one business.
-- Canonicalize the special "primary" alias to the verified Google account email.
-- Calendar IDs are globally unique resource identifiers; email-shaped primary IDs
-- are compared case-insensitively, while opaque Google calendar IDs remain exact.

alter table public.business_calendar_connections
  add column if not exists calendar_resource_key text
  generated always as (
    case
      when lower(btrim(calendar_id)) = 'primary'
        then nullif(lower(btrim(account_email)), '')
      when position('@' in btrim(calendar_id)) > 0
        then lower(btrim(calendar_id))
      else nullif(btrim(calendar_id), '')
    end
  ) stored;

do $$
declare
  v_duplicate_resources integer;
begin
  select count(*)
    into v_duplicate_resources
    from (
      select calendar_resource_key
      from public.business_calendar_connections
      where calendar_resource_key is not null
      group by calendar_resource_key
      having count(*) > 1
    ) duplicates;

  if v_duplicate_resources > 0 then
    raise exception
      'Cannot enforce unique Google Calendar ownership: % calendar resource(s) are already assigned to multiple businesses. Resolve duplicate business calendar selections first.',
      v_duplicate_resources;
  end if;
end
$$;

do $$
begin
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
    alter table public.business_calendar_connections
      add constraint business_calendar_connections_calendar_resource_valid_check
      check (
        length(btrim(calendar_id)) > 0
        and (
          lower(btrim(calendar_id)) <> 'primary'
          or nullif(btrim(account_email), '') is not null
        )
      );
  end if;
end
$$;

create unique index if not exists business_calendar_connections_resource_owner_uidx
  on public.business_calendar_connections (calendar_resource_key)
  where calendar_resource_key is not null;

comment on column public.business_calendar_connections.calendar_resource_key is
  'Generated canonical Google Calendar resource ID. The special primary alias resolves to the verified account email; unique index prevents one Google Calendar resource from being assigned to multiple Febily businesses.';

comment on index public.business_calendar_connections_resource_owner_uidx is
  'Enforces one Febily business per Google Calendar resource, including primary-calendar aliases.';
