-- Fence in-flight Google OAuth callbacks against concurrent disconnects,
-- including the account-wide Google grant shared by multiple Febily businesses.
--
-- The per-business generation prevents an old callback from recreating one
-- business connection after disconnect. The account grant row serializes all
-- businesses using the same verified Google account while its global OAuth
-- grant is being revoked. OAuth-state timestamps prevent callbacks created
-- before/during revocation from saving after the provider call completes.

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

create table public.google_calendar_account_grant_states (
  account_email_normalized text primary key
    check (account_email_normalized = lower(btrim(account_email_normalized))
      and account_email_normalized <> ''),
  revocation_status text not null default 'ready'
    check (revocation_status in ('ready', 'pending')),
  revocation_generation bigint not null default 0
    check (revocation_generation >= 0),
  revocation_started_at timestamptz,
  last_revocation_completed_at timestamptz,
  updated_at timestamptz not null default clock_timestamp()
);

alter table public.google_calendar_account_grant_states enable row level security;

revoke all privileges on table public.google_calendar_account_grant_states
  from public, anon, authenticated, service_role;
grant select, insert, update
  on table public.google_calendar_account_grant_states
  to service_role;

create policy google_calendar_account_grant_states_service_role_select
  on public.google_calendar_account_grant_states
  for select to service_role using (true);
create policy google_calendar_account_grant_states_service_role_insert
  on public.google_calendar_account_grant_states
  for insert to service_role with check (true);
create policy google_calendar_account_grant_states_service_role_update
  on public.google_calendar_account_grant_states
  for update to service_role using (true) with check (true);

alter table public.business_calendar_oauth_states
  add column connection_generation bigint not null default 0
  check (connection_generation >= 0);

comment on table public.business_calendar_connection_generations is
  'Persistent per-business fencing generation for Google Calendar OAuth. Disconnect increments this row even when no connection record exists; stale callbacks cannot recreate a disconnected connection.';
comment on column public.business_calendar_oauth_states.connection_generation is
  'Generation captured when OAuth starts. The callback may save credentials only if the current business generation still matches.';
comment on table public.google_calendar_account_grant_states is
  'Serializes account-wide Google OAuth grant revocation across every Febily business using the same normalized verified Google email. Pending revocation blocks new saves; completion timestamps fence OAuth flows started before or during revocation.';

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
  v_normalized_email text;
  v_refresh_token_encrypted text;
  v_grant_status text;
  v_grant_generation bigint;
  v_grant_started_at timestamptz;
  v_other_active_connection boolean;
  v_revocation_required boolean := false;
  v_revocation_pending boolean := false;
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

  -- Global lock order: business generation, account grant, then connection.
  -- OAuth saves use the same order, serializing all businesses sharing a grant.
  insert into public.business_calendar_connection_generations as generation_row
    (business_id, generation)
  values (p_business_id, 1)
  on conflict (business_id) do update
    set generation = generation_row.generation + 1,
        updated_at = clock_timestamp()
  returning generation into v_generation;

  select c.account_email, c.refresh_token_encrypted
    into v_account_email, v_refresh_token_encrypted
  from public.business_calendar_connections c
  where c.business_id = p_business_id;

  if not found then
    return jsonb_build_object(
      'result', 'disconnected',
      'generation', v_generation,
      'connection_status', null,
      'account_email', null,
      'refresh_token_encrypted', null,
      'google_grant_revocation_required', false,
      'google_grant_revocation_pending', false,
      'google_grant_revocation_generation', null
    );
  end if;

  v_normalized_email := lower(btrim(coalesce(v_account_email, '')));
  if v_normalized_email = '' then
    update public.business_calendar_connections c
    set connection_status = 'revoked',
        updated_at = clock_timestamp()
    where c.business_id = p_business_id
    returning c.connection_status into v_connection_status;

    return jsonb_build_object(
      'result', 'disconnected',
      'generation', v_generation,
      'connection_status', v_connection_status,
      'account_email', v_account_email,
      'refresh_token_encrypted', v_refresh_token_encrypted,
      'google_grant_revocation_required', false,
      'google_grant_revocation_pending', false,
      'google_grant_revocation_generation', null
    );
  end if;

  insert into public.google_calendar_account_grant_states (account_email_normalized)
  values (v_normalized_email)
  on conflict (account_email_normalized) do update
    set updated_at = clock_timestamp();

  select s.revocation_status, s.revocation_generation, s.revocation_started_at
    into v_grant_status, v_grant_generation, v_grant_started_at
  from public.google_calendar_account_grant_states s
  where s.account_email_normalized = v_normalized_email
  for update;

  if v_grant_status = 'pending' then
    -- One request owns the provider call. A retry may take over only after the
    -- bounded lease expires; an older completion then fails its generation check.
    if v_grant_started_at is not null
      and v_grant_started_at > clock_timestamp() - interval '10 minutes' then
      v_revocation_pending := true;
    else
      update public.google_calendar_account_grant_states s
      set revocation_generation = s.revocation_generation + 1,
          revocation_started_at = clock_timestamp(),
          updated_at = clock_timestamp()
      where s.account_email_normalized = v_normalized_email
      returning s.revocation_generation into v_grant_generation;
      v_revocation_required := true;
    end if;
  else
    select exists (
      select 1
      from public.business_calendar_connections other_connection
      where other_connection.business_id <> p_business_id
        and other_connection.connection_status = 'connected'
        and lower(btrim(coalesce(other_connection.account_email, ''))) = v_normalized_email
    ) into v_other_active_connection;

    if v_other_active_connection then
      v_revocation_required := false;
    else
      update public.google_calendar_account_grant_states s
      set revocation_status = 'pending',
          revocation_generation = s.revocation_generation + 1,
          revocation_started_at = clock_timestamp(),
          updated_at = clock_timestamp()
      where s.account_email_normalized = v_normalized_email
      returning s.revocation_generation into v_grant_generation;
      v_revocation_required := true;
    end if;
  end if;

  update public.business_calendar_connections c
  set connection_status = 'revoked',
      updated_at = clock_timestamp()
  where c.business_id = p_business_id
  returning c.connection_status into v_connection_status;

  return jsonb_build_object(
    'result', 'disconnected',
    'generation', v_generation,
    'connection_status', v_connection_status,
    'account_email', v_account_email,
    'refresh_token_encrypted', v_refresh_token_encrypted,
    'google_grant_revocation_required', v_revocation_required,
    'google_grant_revocation_pending', v_revocation_pending,
    'google_grant_revocation_generation', v_grant_generation
  );
end;
$function$;

drop function if exists public.save_business_google_calendar_connection(
  uuid, uuid, bigint, text, text, text, text[]
);

create function public.save_business_google_calendar_connection(
  p_business_id uuid,
  p_owner_id uuid,
  p_expected_generation bigint,
  p_oauth_state_created_at timestamptz,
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
  v_normalized_email text;
  v_grant_status text;
  v_last_revocation_completed_at timestamptz;
  v_existing_status text;
  v_existing_email text;
  v_existing_refresh_token text;
begin
  if p_business_id is null
    or p_owner_id is null
    or p_expected_generation is null
    or p_expected_generation < 0
    or p_oauth_state_created_at is null
    or nullif(btrim(coalesce(p_calendar_id, '')), '') is null
    or nullif(btrim(coalesce(p_account_email, '')), '') is null
    or nullif(btrim(coalesce(p_refresh_token_encrypted, '')), '') is null
    or p_granted_scopes is null then
    return jsonb_build_object('result', 'invalid_request');
  end if;

  v_normalized_email := lower(btrim(p_account_email));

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

  select g.generation into v_generation
  from public.business_calendar_connection_generations g
  where g.business_id = p_business_id
  for update;

  if v_generation is distinct from p_expected_generation then
    return jsonb_build_object('result', 'google_connection_attempt_superseded');
  end if;

  insert into public.google_calendar_account_grant_states (account_email_normalized)
  values (v_normalized_email)
  on conflict (account_email_normalized) do update
    set updated_at = clock_timestamp();

  select s.revocation_status, s.last_revocation_completed_at
    into v_grant_status, v_last_revocation_completed_at
  from public.google_calendar_account_grant_states s
  where s.account_email_normalized = v_normalized_email
  for update;

  if v_grant_status = 'pending' then
    return jsonb_build_object('result', 'google_account_grant_revocation_pending');
  end if;

  if v_last_revocation_completed_at is not null
    and p_oauth_state_created_at <= v_last_revocation_completed_at then
    return jsonb_build_object('result', 'google_account_grant_attempt_superseded');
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
          v_normalized_email then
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

create or replace function public.complete_business_google_calendar_grant_revocation(
  p_account_email text,
  p_expected_generation bigint
)
returns jsonb
language plpgsql
security definer
set search_path = pg_catalog, public, pg_temp
as $function$
declare
  v_normalized_email text;
  v_status text;
  v_generation bigint;
  v_last_completed_at timestamptz;
  v_other_active_connection boolean;
begin
  if nullif(btrim(coalesce(p_account_email, '')), '') is null
    or p_expected_generation is null
    or p_expected_generation < 1 then
    return jsonb_build_object('result', 'invalid_request');
  end if;

  v_normalized_email := lower(btrim(p_account_email));

  select s.revocation_status, s.revocation_generation, s.last_revocation_completed_at
    into v_status, v_generation, v_last_completed_at
  from public.google_calendar_account_grant_states s
  where s.account_email_normalized = v_normalized_email
  for update;

  if not found then
    return jsonb_build_object('result', 'invalid_request');
  end if;

  if v_generation is distinct from p_expected_generation then
    return jsonb_build_object('result', 'google_account_grant_attempt_superseded');
  end if;

  if v_status = 'ready' and v_last_completed_at is not null then
    return jsonb_build_object('result', 'already_completed');
  end if;

  if v_status is distinct from 'pending' then
    return jsonb_build_object('result', 'revocation_not_pending');
  end if;

  select exists (
    select 1
    from public.business_calendar_connections c
    where c.connection_status = 'connected'
      and lower(btrim(coalesce(c.account_email, ''))) = v_normalized_email
  ) into v_other_active_connection;

  if v_other_active_connection then
    return jsonb_build_object('result', 'active_shared_connection_found');
  end if;

  update public.google_calendar_account_grant_states s
  set revocation_status = 'ready',
      last_revocation_completed_at = clock_timestamp(),
      updated_at = clock_timestamp()
  where s.account_email_normalized = v_normalized_email;

  return jsonb_build_object('result', 'completed');
end;
$function$;

-- Grant coordination needs to survive only while an OAuth state or connection
-- can still depend on it. OAuth states expire after 10 minutes; retain the
-- state for 15 minutes after its last update, and never prune while any local
-- connection row (including revoked/reconnect_required) still exists.
create or replace function public.cleanup_stale_google_calendar_account_grant_states()
returns integer
language plpgsql
security definer
set search_path = pg_catalog, public, pg_temp
as $function$
declare
  v_deleted_count integer := 0;
  v_account_email_normalized text;
begin
  -- Save RPCs upsert and lock the same account-state row before writing a
  -- connection. Lock each stale row before checking for connections so a
  -- concurrent callback either finishes first (and is retained) or recreates
  -- the state row after cleanup commits; no active callback loses its fence.
  for v_account_email_normalized in
    select s.account_email_normalized
    from public.google_calendar_account_grant_states s
    where s.revocation_status = 'ready'
      and s.updated_at < clock_timestamp() - interval '15 minutes'
      and (
        s.last_revocation_completed_at is null
        or s.last_revocation_completed_at < clock_timestamp() - interval '15 minutes'
      )
    order by s.account_email_normalized
    for update skip locked
  loop
    if not exists (
      select 1
      from public.business_calendar_connections c
      where lower(btrim(coalesce(c.account_email, ''))) = v_account_email_normalized
    ) then
      delete from public.google_calendar_account_grant_states
      where account_email_normalized = v_account_email_normalized;
      v_deleted_count := v_deleted_count + 1;
    end if;
  end loop;

  return v_deleted_count;
end;
$function$;

revoke all privileges on function public.begin_business_google_calendar_disconnect(uuid, uuid)
  from public, anon, authenticated, service_role;
revoke all privileges on function public.save_business_google_calendar_connection(
  uuid, uuid, bigint, timestamptz, text, text, text, text[]
) from public, anon, authenticated, service_role;
revoke all privileges on function public.complete_business_google_calendar_grant_revocation(text, bigint)
  from public, anon, authenticated, service_role;

grant execute on function public.begin_business_google_calendar_disconnect(uuid, uuid)
  to service_role;
grant execute on function public.save_business_google_calendar_connection(
  uuid, uuid, bigint, timestamptz, text, text, text, text[]
) to service_role;
grant execute on function public.complete_business_google_calendar_grant_revocation(text, bigint)
  to service_role;
revoke all privileges on function public.cleanup_stale_google_calendar_account_grant_states()
  from public, anon, authenticated, service_role;
grant execute on function public.cleanup_stale_google_calendar_account_grant_states()
  to service_role;

comment on function public.cleanup_stale_google_calendar_account_grant_states() is
  'Deletes idle account-wide Google grant coordination rows only after the 10-minute OAuth-state lifetime plus a 5-minute grace period, and only when no business retains a connection row.';

comment on function public.begin_business_google_calendar_disconnect(uuid, uuid) is
  'Atomically advances the per-business OAuth generation, disables the local connection, and acquires the normalized account-wide grant-revocation lease only when no other business uses it.';
comment on function public.save_business_google_calendar_connection(uuid, uuid, bigint, timestamptz, text, text, text, text[]) is
  'Atomically saves a verified Google Calendar connection only when its business generation is current and the account-wide Google grant is not pending or superseded by a completed revoke.';
comment on function public.complete_business_google_calendar_grant_revocation(text, bigint) is
  'Marks an account-wide Google grant revocation complete only for the current lease generation and only when no Febily business still has an active connection.';

