-- Fence in-flight Google OAuth callbacks against a concurrent disconnect.
--
-- A callback consumes an OAuth state before exchanging its code. Without a
-- persistent per-business generation, a callback that already read an active
-- connection can finish after disconnect has revoked and deleted that row,
-- then recreate the connection with a new refresh token. The generation row
-- survives connection deletion and serializes callback saves with disconnects.

do $preflight$
begin
  if current_user <> 'postgres' then
    raise exception 'Run Google Calendar generation fencing as postgres';
  end if;
  if to_regclass('public.businesses') is null
    or to_regclass('public.business_calendar_connections') is null
    or to_regclass('public.business_calendar_oauth_states') is null then
    raise exception 'Required business and Google Calendar tables must exist before generation fencing';
  end if;
end;
$preflight$;

create table public.business_calendar_connection_generations (
  business_id uuid primary key references public.businesses(id) on delete cascade,
  generation bigint not null default 0 check (generation >= 0),
  updated_at timestamptz not null default clock_timestamp()
);

alter table public.business_calendar_connection_generations enable row level security;

revoke all privileges on table public.business_calendar_connection_generations
  from public, anon, authenticated, service_role;
grant select, insert, update
  on table public.business_calendar_connection_generations
  to service_role;

create policy business_calendar_connection_generations_service_role_select
  on public.business_calendar_connection_generations
  for select to service_role using (true);
create policy business_calendar_connection_generations_service_role_insert
  on public.business_calendar_connection_generations
  for insert to service_role with check (true);
create policy business_calendar_connection_generations_service_role_update
  on public.business_calendar_connection_generations
  for update to service_role using (true) with check (true);

insert into public.business_calendar_connection_generations (business_id, generation)
select id, 0
from public.businesses
on conflict (business_id) do nothing;

alter table public.business_calendar_oauth_states
  add column connection_generation bigint not null default 0
  check (connection_generation >= 0);

comment on table public.business_calendar_connection_generations is
  'Persistent per-business fencing generation for Google Calendar OAuth. Disconnect increments this row even when no connection record exists; stale callbacks cannot recreate a disconnected connection.';
comment on column public.business_calendar_oauth_states.connection_generation is
  'Generation captured when OAuth starts. The callback may save credentials only if the current business generation still matches.';

create or replace function public.begin_business_google_calendar_disconnect(
  p_business_id uuid,
  p_owner_id uuid
)
returns jsonb
language plpgsql
security definer
set search_path = pg_catalog, public, pg_temp
as $function$
declare
  v_generation bigint;
  v_connection_status text;
  v_account_email text;
  v_refresh_token_encrypted text;
begin
  if p_business_id is null or p_owner_id is null then
    return jsonb_build_object('result', 'invalid_request');
  end if;

  perform 1
  from public.businesses b
  where b.id = p_business_id
    and b.owner_id = p_owner_id
  for share;

  if not found then
    return jsonb_build_object('result', 'business_ownership_check_failed');
  end if;

  -- The conflict update acquires the generation-row lock. Callback saves take
  -- the same lock before writing a connection, so exactly one operation wins.
  insert into public.business_calendar_connection_generations as generation_row
    (business_id, generation)
  values (p_business_id, 1)
  on conflict (business_id) do update
    set generation = generation_row.generation + 1,
        updated_at = clock_timestamp()
  returning generation into v_generation;

  update public.business_calendar_connections c
  set connection_status = 'revoked',
      updated_at = clock_timestamp()
  where c.business_id = p_business_id
  returning c.connection_status, c.account_email, c.refresh_token_encrypted
    into v_connection_status, v_account_email, v_refresh_token_encrypted;

  return jsonb_build_object(
    'result', 'disconnected',
    'generation', v_generation,
    'connection_status', v_connection_status,
    'account_email', v_account_email,
    'refresh_token_encrypted', v_refresh_token_encrypted
  );
end;
$function$;

create or replace function public.save_business_google_calendar_connection(
  p_business_id uuid,
  p_owner_id uuid,
  p_expected_generation bigint,
  p_calendar_id text,
  p_account_email text,
  p_refresh_token_encrypted text,
  p_granted_scopes text[]
)
returns jsonb
language plpgsql
security definer
set search_path = pg_catalog, public, pg_temp
as $function$
declare
  v_owner_id uuid;
  v_generation bigint;
  v_existing_status text;
  v_existing_email text;
  v_existing_refresh_token text;
begin
  if p_business_id is null
    or p_owner_id is null
    or p_expected_generation is null
    or p_expected_generation < 0
    or nullif(btrim(coalesce(p_calendar_id, '')), '') is null
    or nullif(btrim(coalesce(p_account_email, '')), '') is null
    or nullif(btrim(coalesce(p_refresh_token_encrypted, '')), '') is null
    or p_granted_scopes is null then
    return jsonb_build_object('result', 'invalid_request');
  end if;

  select b.owner_id into v_owner_id
  from public.businesses b
  where b.id = p_business_id
  for share;

  if not found or v_owner_id is distinct from p_owner_id then
    return jsonb_build_object('result', 'business_ownership_check_failed');
  end if;

  insert into public.business_calendar_connection_generations (business_id, generation)
  values (p_business_id, 0)
  on conflict (business_id) do nothing;

  -- Lock order is always generation row, then connection row. Disconnect uses
  -- the same order, preventing a stale callback from recreating a deleted row.
  select g.generation into v_generation
  from public.business_calendar_connection_generations g
  where g.business_id = p_business_id
  for update;

  if v_generation is distinct from p_expected_generation then
    return jsonb_build_object('result', 'google_connection_attempt_superseded');
  end if;

  select c.connection_status, c.account_email, c.refresh_token_encrypted
    into v_existing_status, v_existing_email, v_existing_refresh_token
  from public.business_calendar_connections c
  where c.business_id = p_business_id
  for update;

  if found then
    if v_existing_status = 'revoked' then
      return jsonb_build_object('result', 'google_disconnect_cleanup_pending');
    end if;

    if v_existing_refresh_token is not null
      and lower(btrim(coalesce(v_existing_email, ''))) <>
          lower(btrim(p_account_email)) then
      return jsonb_build_object('result', 'existing_google_account_must_be_disconnected');
    end if;
  end if;

  begin
    insert into public.business_calendar_connections (
      business_id,
      provider,
      calendar_id,
      account_email,
      refresh_token_encrypted,
      granted_scopes,
      connection_status,
      connected_at,
      last_verified_at,
      last_error_code,
      updated_at
    )
    values (
      p_business_id,
      'google',
      p_calendar_id,
      p_account_email,
      p_refresh_token_encrypted,
      p_granted_scopes,
      'connected',
      clock_timestamp(),
      clock_timestamp(),
      null,
      clock_timestamp()
    )
    on conflict (business_id) do update
      set provider = excluded.provider,
          calendar_id = excluded.calendar_id,
          account_email = excluded.account_email,
          refresh_token_encrypted = excluded.refresh_token_encrypted,
          granted_scopes = excluded.granted_scopes,
          connection_status = 'connected',
          connected_at = excluded.connected_at,
          last_verified_at = excluded.last_verified_at,
          last_error_code = null,
          updated_at = excluded.updated_at;
  exception
    when unique_violation then
      return jsonb_build_object('result', 'calendar_already_assigned');
  end;

  return jsonb_build_object('result', 'saved');
end;
$function$;

revoke all privileges on function public.begin_business_google_calendar_disconnect(uuid, uuid)
  from public, anon, authenticated, service_role;
revoke all privileges on function public.save_business_google_calendar_connection(uuid, uuid, bigint, text, text, text, text[])
  from public, anon, authenticated, service_role;
grant execute on function public.begin_business_google_calendar_disconnect(uuid, uuid)
  to service_role;
grant execute on function public.save_business_google_calendar_connection(uuid, uuid, bigint, text, text, text, text[])
  to service_role;

comment on function public.begin_business_google_calendar_disconnect(uuid, uuid) is
  'Atomically advances the per-business OAuth generation and disables the saved connection before external Google grant revocation.';
comment on function public.save_business_google_calendar_connection(uuid, uuid, bigint, text, text, text, text[]) is
  'Atomically saves a verified Google Calendar connection only when its OAuth state generation is still current.';
