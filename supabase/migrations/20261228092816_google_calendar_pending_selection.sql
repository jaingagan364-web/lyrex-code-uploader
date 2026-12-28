-- Stage a newly granted Google refresh token until the owner explicitly selects
-- a writable Calendar. OAuth must not assume "primary": it may already belong
-- to a different Febily business under the same Google account.

do $preflight$
begin
  if current_user <> 'postgres' then
    raise exception 'Create pending Google Calendar selections as postgres';
  end if;
  if to_regclass('public.businesses') is null
    or to_regclass('public.business_calendar_connection_generations') is null
    or to_regclass('public.business_calendar_connections') is null then
    raise exception 'Required business and Calendar connection tables must exist';
  end if;
end;
$preflight$;

create table public.business_calendar_pending_connections (
  business_id uuid primary key references public.businesses(id) on delete cascade,
  owner_id uuid not null references auth.users(id) on delete cascade,
  connection_generation bigint not null check (connection_generation >= 0),
  oauth_state_created_at timestamptz not null,
  account_email text not null check (length(btrim(account_email)) between 3 and 320),
  refresh_token_encrypted text not null check (length(btrim(refresh_token_encrypted)) between 1 and 4096),
  granted_scopes text[] not null default '{}',
  expires_at timestamptz not null,
  created_at timestamptz not null default clock_timestamp(),
  check (expires_at > created_at)
);

create index business_calendar_pending_connections_expiry_idx
  on public.business_calendar_pending_connections (expires_at);

alter table public.business_calendar_pending_connections enable row level security;
alter table public.business_calendar_pending_connections force row level security;

revoke all privileges on table public.business_calendar_pending_connections
  from public, anon, authenticated, service_role;
grant select, insert, update, delete
  on table public.business_calendar_pending_connections to service_role;

create policy business_calendar_pending_connections_service_role_select
  on public.business_calendar_pending_connections for select to service_role using (true);
create policy business_calendar_pending_connections_service_role_insert
  on public.business_calendar_pending_connections for insert to service_role with check (true);
create policy business_calendar_pending_connections_service_role_update
  on public.business_calendar_pending_connections for update to service_role using (true) with check (true);
create policy business_calendar_pending_connections_service_role_delete
  on public.business_calendar_pending_connections for delete to service_role using (true);

comment on table public.business_calendar_pending_connections is
  'Short-lived encrypted Google OAuth credentials waiting for the owner to select a writable Calendar. One pending selection per business; a pending credential is not an active connection. Service-role only.';
comment on column public.business_calendar_pending_connections.refresh_token_encrypted is
  'AES-256-GCM encrypted Google refresh token, used only to list writable Calendars and save the connection after owner selection.';
comment on column public.business_calendar_pending_connections.expires_at is
  'Pending Calendar selection expires after 15 minutes. Expired credentials are deleted when the owner returns or starts another connection.';
