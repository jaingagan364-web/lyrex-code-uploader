-- Serialize Calendar connection mutations against a live booking write lease.
-- A reservation locks the generation row while it creates its short-lived
-- status='creating' hold. Connection-changing RPCs take the conflicting
-- generation-row lock, then refuse to switch/disconnect/reauthorize while that
-- lease is live. This keeps the selected Calendar stable until the external
-- provider write either confirms, releases, or moves to the durable uncertain
-- state. Expired creating leases are not treated as live; existing owner-review
-- reconciliation remains responsible for those ambiguous/stalled outcomes.

do $booking_lease_connection_change_preflight$
begin
  if current_user <> 'postgres'
    or to_regclass('public.business_calendar_connection_generations') is null
    or to_regclass('public.business_calendar_booking_holds') is null
    or to_regprocedure('public.begin_business_google_calendar_disconnect(uuid,uuid)') is null
    or to_regprocedure('public.select_business_google_calendar_calendar(uuid,uuid,bigint,text)') is null
    or to_regprocedure('public.save_business_google_calendar_connection(uuid,uuid,bigint,timestamp with time zone,text,text,text,text[])') is null
    or to_regprocedure('public.record_business_google_calendar_refresh_result(uuid,bigint,boolean)') is null then
    raise exception 'Calendar live-booking lease preflight failed';
  end if;
end;
$booking_lease_connection_change_preflight$;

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

  -- Global lock order: business -> connection generation -> account grant -> connection.
  -- Keep the generation lock while checking live booking leases so a reserve RPC
  -- cannot start between the check and the connection-generation advance.
  insert into public.business_calendar_connection_generations (business_id, generation)
  values (p_business_id, 0)
  on conflict (business_id) do nothing;

  select g.generation into v_generation
  from public.business_calendar_connection_generations g
  where g.business_id = p_business_id
  for update;

  if exists (
    select 1
    from public.business_calendar_booking_holds h
    where h.business_id = p_business_id
      and h.status = 'creating'
      and (h.lease_expires_at is null or h.lease_expires_at > clock_timestamp())
  ) then
    return jsonb_build_object(
      'result', 'booking_operation_in_progress',
      'generation', v_generation
    );
  end if;

  update public.business_calendar_connection_generations as generation_row
  set generation = generation_row.generation + 1,
      updated_at = clock_timestamp()
  where generation_row.business_id = p_business_id
  returning generation_row.generation into v_generation;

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

revoke all on function public.begin_business_google_calendar_disconnect(uuid, uuid)
  from public, anon, authenticated, service_role;
grant execute on function public.begin_business_google_calendar_disconnect(uuid, uuid)
  to service_role;
comment on function public.begin_business_google_calendar_disconnect(uuid, uuid) is
  'Begins owner-authorized Calendar disconnect only when no live creating booking lease exists. Locks the persistent generation before advancing it and acquiring the account-wide revocation lease. Service-role only.';

create or replace function public.select_business_google_calendar_calendar(
  p_business_id uuid,
  p_owner_id uuid,
  p_expected_generation bigint,
  p_calendar_id text
)
returns jsonb
language plpgsql
security definer
set search_path = pg_catalog, public, pg_temp
as $select_calendar$
declare
  v_generation bigint;
  v_current_calendar_id text;
begin
  if p_business_id is null
    or p_owner_id is null
    or p_expected_generation is null
    or p_expected_generation < 0
    or nullif(btrim(coalesce(p_calendar_id, '')), '') is null
    or length(p_calendar_id) > 1024
  then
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

  insert into public.business_calendar_connection_generations (business_id, generation)
  values (p_business_id, 0)
  on conflict (business_id) do nothing;

  select g.generation into v_generation
  from public.business_calendar_connection_generations g
  where g.business_id = p_business_id
  for update;

  if v_generation is distinct from p_expected_generation then
    return jsonb_build_object(
      'result', 'connection_attempt_superseded',
      'generation', v_generation
    );
  end if;

  select c.calendar_id into v_current_calendar_id
  from public.business_calendar_connections c
  where c.business_id = p_business_id
    and c.connection_status = 'connected'
  for update;
  if not found then
    return jsonb_build_object('result', 'not_connected');
  end if;

  if v_current_calendar_id is distinct from p_calendar_id then
    if exists (
      select 1
      from public.business_calendar_booking_holds h
      where h.business_id = p_business_id
        and h.status = 'creating'
        and (h.lease_expires_at is null or h.lease_expires_at > clock_timestamp())
    ) then
      return jsonb_build_object(
        'result', 'booking_operation_in_progress',
        'generation', v_generation
      );
    end if;

    begin
      update public.business_calendar_connections c
      set calendar_id = p_calendar_id,
          updated_at = clock_timestamp()
      where c.business_id = p_business_id
        and c.connection_status = 'connected';

      if not found then
        return jsonb_build_object('result', 'not_connected');
      end if;

      update public.business_calendar_connection_generations g
      set generation = g.generation + 1,
          updated_at = clock_timestamp()
      where g.business_id = p_business_id
      returning g.generation into v_generation;
    exception
      when unique_violation then
        return jsonb_build_object('result', 'calendar_already_assigned');
    end;
  end if;

  return jsonb_build_object('result', 'selected', 'generation', v_generation);
end;
$select_calendar$;

revoke all on function public.select_business_google_calendar_calendar(uuid, uuid, bigint, text)
  from public, anon, authenticated, service_role;
grant execute on function public.select_business_google_calendar_calendar(uuid, uuid, bigint, text)
  to service_role;
comment on function public.select_business_google_calendar_calendar(uuid, uuid, bigint, text) is
  'Selects a verified writable Calendar only for the owner and exact expected generation. Refuses a Calendar switch while a live creating booking lease exists; advances generation atomically after the lease clears. Service-role only.';

create or replace function public.save_business_google_calendar_connection(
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
as $save_calendar_connection$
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

  if exists (
    select 1
    from public.business_calendar_booking_holds h
    where h.business_id = p_business_id
      and h.status = 'creating'
      and (h.lease_expires_at is null or h.lease_expires_at > clock_timestamp())
  ) then
    return jsonb_build_object(
      'result', 'booking_operation_in_progress',
      'generation', v_generation
    );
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

  update public.business_calendar_connection_generations g
  set generation = g.generation + 1,
      updated_at = clock_timestamp()
  where g.business_id = p_business_id
  returning g.generation into v_generation;

  return jsonb_build_object('result', 'saved', 'generation', v_generation);
end;
$save_calendar_connection$;

revoke all on function public.save_business_google_calendar_connection(uuid, uuid, bigint, timestamp with time zone, text, text, text, text[])
  from public, anon, authenticated, service_role;
grant execute on function public.save_business_google_calendar_connection(uuid, uuid, bigint, timestamp with time zone, text, text, text, text[])
  to service_role;
comment on function public.save_business_google_calendar_connection(uuid, uuid, bigint, timestamp with time zone, text, text, text, text[]) is
  'Saves a verified Google Calendar connection only for the current OAuth generation and non-revoking account grant. Refuses same-account reauthorization while a live creating booking lease exists. Every successful save advances the per-business generation. Service-role only.';

create or replace function public.record_business_google_calendar_refresh_result(
  p_business_id uuid,
  p_expected_generation bigint,
  p_reconnect_required boolean
)
returns boolean
language plpgsql
security definer
set search_path = pg_catalog, public, pg_temp
as $record_calendar_refresh_result$
declare
  v_generation bigint;
  v_updated integer;
begin
  if p_business_id is null
    or p_expected_generation is null
    or p_expected_generation < 0
    or p_reconnect_required is null then
    return false;
  end if;

  perform 1
  from public.businesses b
  where b.id = p_business_id
  for share;
  if not found then
    return false;
  end if;

  if p_reconnect_required then
    -- A failed refresh must not invalidate a connection while a booking has
    -- already acquired the live write lease. Its provider result is handled
    -- by that booking attempt and any ambiguous outcome remains owner-reviewable.
    select g.generation into v_generation
    from public.business_calendar_connection_generations g
    where g.business_id = p_business_id
    for update;
  else
    select g.generation into v_generation
    from public.business_calendar_connection_generations g
    where g.business_id = p_business_id
    for share;
  end if;

  if not found or v_generation is distinct from p_expected_generation then
    return false;
  end if;

  if p_reconnect_required and exists (
    select 1
    from public.business_calendar_booking_holds h
    where h.business_id = p_business_id
      and h.status = 'creating'
      and (h.lease_expires_at is null or h.lease_expires_at > clock_timestamp())
  ) then
    return false;
  end if;

  if p_reconnect_required then
    update public.business_calendar_connections c
    set connection_status = 'reconnect_required',
        last_error_code = 'reconnect_required',
        updated_at = clock_timestamp()
    where c.business_id = p_business_id
      and c.connection_status = 'connected';
  else
    update public.business_calendar_connections c
    set last_verified_at = clock_timestamp(),
        last_error_code = null
    where c.business_id = p_business_id
      and c.connection_status = 'connected';
  end if;

  get diagnostics v_updated = row_count;
  return v_updated = 1;
end;
$record_calendar_refresh_result$;

revoke all on function public.record_business_google_calendar_refresh_result(uuid, bigint, boolean)
  from public, anon, authenticated, service_role;
grant execute on function public.record_business_google_calendar_refresh_result(uuid, bigint, boolean)
  to service_role;
comment on function public.record_business_google_calendar_refresh_result(uuid, bigint, boolean) is
  'Records token refresh only for the exact current connection generation. A reconnect-required result is refused while a live creating booking lease exists so it cannot invalidate a connection during an external booking write. Service-role only.';

do $booking_lease_connection_change_postflight$
begin
  if has_function_privilege('anon', 'public.begin_business_google_calendar_disconnect(uuid,uuid)', 'EXECUTE')
    or has_function_privilege('authenticated', 'public.begin_business_google_calendar_disconnect(uuid,uuid)', 'EXECUTE')
    or not has_function_privilege('service_role', 'public.begin_business_google_calendar_disconnect(uuid,uuid)', 'EXECUTE')
    or has_function_privilege('anon', 'public.select_business_google_calendar_calendar(uuid,uuid,bigint,text)', 'EXECUTE')
    or has_function_privilege('authenticated', 'public.select_business_google_calendar_calendar(uuid,uuid,bigint,text)', 'EXECUTE')
    or not has_function_privilege('service_role', 'public.select_business_google_calendar_calendar(uuid,uuid,bigint,text)', 'EXECUTE')
    or has_function_privilege('anon', 'public.save_business_google_calendar_connection(uuid,uuid,bigint,timestamptz,text,text,text,text[])', 'EXECUTE')
    or has_function_privilege('authenticated', 'public.save_business_google_calendar_connection(uuid,uuid,bigint,timestamptz,text,text,text,text[])', 'EXECUTE')
    or not has_function_privilege('service_role', 'public.save_business_google_calendar_connection(uuid,uuid,bigint,timestamptz,text,text,text,text[])', 'EXECUTE')
    or has_function_privilege('anon', 'public.record_business_google_calendar_refresh_result(uuid,bigint,boolean)', 'EXECUTE')
    or has_function_privilege('authenticated', 'public.record_business_google_calendar_refresh_result(uuid,bigint,boolean)', 'EXECUTE')
    or not has_function_privilege('service_role', 'public.record_business_google_calendar_refresh_result(uuid,bigint,boolean)', 'EXECUTE') then
    raise exception 'Calendar live-booking lease postflight detected unsafe RPC permissions';
  end if;
end;
$booking_lease_connection_change_postflight$;
