-- Rollback-only regression for owner-scoped release of uncertain Calendar holds.
-- The application must verify the selected writable Google Calendar and exact
-- event 404 before calling the RPC. This SQL test enforces the independent DB
-- ownership/key/status boundary using synthetic rows only.

begin;

do $disposable_database_guard$
begin
  if current_database() not in ('febily_full_sequence', 'febily_production_baseline')
    or current_user <> 'postgres' then
    raise exception 'Disposable-only test refused: expected postgres on febily_full_sequence or febily_production_baseline';
  end if;
end;
$disposable_database_guard$;

do $owner_resolution_test$
declare
  v_owner_id uuid := gen_random_uuid();
  v_business_id uuid := gen_random_uuid();
  v_booking_id uuid := gen_random_uuid();
  v_booking_key text := repeat('a', 64);
  v_wrong_owner_result boolean;
  v_wrong_key_result boolean;
  v_wrong_calendar_result boolean;
  v_stale_generation_result boolean;
  v_reconnect_stale_result boolean;
  v_reauthorization_stale_result boolean;
  v_stale_refresh_result boolean;
  v_too_early_result boolean;
  v_select_result jsonb;
  v_disconnect_result jsonb;
  v_save_result jsonb;
  v_expected_generation bigint := 0;
  v_before_disconnect_generation bigint;
  v_reauthorization_status text;
  v_reauthorization_generation bigint;
  v_current_generation bigint;
  v_fresh_expired_release boolean;
  v_list_count integer;
  v_wrong_owner_list_count integer;
  v_expired_status text;
  v_expired_lease timestamptz;
  v_expired_booking_id uuid := gen_random_uuid();
  v_expired_booking_key text := repeat('c', 64);
  v_released boolean;
  v_repeated_release boolean;
  v_remaining integer;
  v_release_fn regprocedure := to_regprocedure(
    'public.release_business_calendar_booking_uncertain(uuid,uuid,uuid,text,bigint)'
  );
  v_list_fn regprocedure := to_regprocedure(
    'public.list_business_uncertain_calendar_bookings(uuid,uuid)'
  );
  v_select_fn regprocedure := to_regprocedure(
    'public.select_business_google_calendar_calendar(uuid,uuid,bigint,text)'
  );
  v_save_fn regprocedure := to_regprocedure(
    'public.save_business_google_calendar_connection(uuid,uuid,bigint,timestamptz,text,text,text,text[])'
  );
  v_refresh_result_fn regprocedure := to_regprocedure(
    'public.record_business_google_calendar_refresh_result(uuid,bigint,boolean)'
  );
begin
  if v_release_fn is null or v_list_fn is null or v_select_fn is null
    or v_save_fn is null or v_refresh_result_fn is null then
    raise exception 'Owner-resolution, Calendar selection, OAuth save, refresh-result, or uncertain-booking list RPC is missing';
  end if;

  insert into auth.users (id) values (v_owner_id);
  insert into public.businesses (
    id, owner_id, business_name, business_type, timezone
  )
  values (
    v_business_id,
    v_owner_id,
    'Febily uncertain booking owner-resolution fixture',
    'salon',
    'UTC'
  );

  insert into public.business_calendar_connection_generations (business_id, generation)
  values (v_business_id, 0);

  insert into public.business_calendar_connections (
    business_id, calendar_id, account_email, refresh_token_encrypted, connection_status
  ) values (
    v_business_id, 'owner-resolution-calendar', 'owner-resolution@example.test',
    'synthetic-encrypted-refresh-token', 'connected'
  );

  if public.record_business_google_calendar_refresh_result(
    v_business_id, v_expected_generation, false
  ) is not true then
    raise exception 'The current connection generation could not record a successful token refresh';
  end if;

  insert into public.business_calendar_booking_holds (
    id,
    business_id,
    idempotency_key,
    starts_at,
    ends_at,
    status,
    lease_expires_at,
    google_calendar_id,
    google_calendar_account_email
  )
  values (
    v_booking_id,
    v_business_id,
    v_booking_key,
    now() + interval '10 days',
    now() + interval '10 days 30 minutes',
    'uncertain',
    null,
    'owner-resolution-calendar',
    'owner-resolution@example.test'
  );

  if not has_function_privilege('service_role', v_release_fn, 'EXECUTE')
    or has_function_privilege('authenticated', v_release_fn, 'EXECUTE')
    or has_function_privilege('anon', v_release_fn, 'EXECUTE')
    or not has_function_privilege('service_role', v_list_fn, 'EXECUTE')
    or has_function_privilege('authenticated', v_list_fn, 'EXECUTE')
    or has_function_privilege('anon', v_list_fn, 'EXECUTE')
    or not has_function_privilege('service_role', v_select_fn, 'EXECUTE')
    or has_function_privilege('authenticated', v_select_fn, 'EXECUTE')
    or has_function_privilege('anon', v_select_fn, 'EXECUTE')
    or not has_function_privilege('service_role', v_save_fn, 'EXECUTE')
    or has_function_privilege('authenticated', v_save_fn, 'EXECUTE')
    or has_function_privilege('anon', v_save_fn, 'EXECUTE')
    or not has_function_privilege('service_role', v_refresh_result_fn, 'EXECUTE')
    or has_function_privilege('authenticated', v_refresh_result_fn, 'EXECUTE')
    or has_function_privilege('anon', v_refresh_result_fn, 'EXECUTE') then
    raise exception 'Owner-resolution, Calendar selection, OAuth save, and refresh-result RPCs must be service-role-only';
  end if;

  -- An expired creating lease that never reached the explicit mark RPC must
  -- still surface in the owner review list and become a durable uncertain hold.
  insert into public.business_calendar_booking_holds (
    id,
    business_id,
    idempotency_key,
    starts_at,
    ends_at,
    status,
    lease_expires_at,
    google_calendar_id,
    google_calendar_account_email
  )
  values (
    v_expired_booking_id,
    v_business_id,
    v_expired_booking_key,
    now() + interval '11 days',
    now() + interval '11 days 30 minutes',
    'creating',
    now() - interval '5 minutes',
    'owner-resolution-calendar',
    'owner-resolution@example.test'
  );

  select count(*) into v_list_count
    from public.list_business_uncertain_calendar_bookings(v_business_id, v_owner_id);
  select count(*) into v_wrong_owner_list_count
    from public.list_business_uncertain_calendar_bookings(v_business_id, gen_random_uuid());
  select status, lease_expires_at
    into v_expired_status, v_expired_lease
    from public.business_calendar_booking_holds
    where id = v_expired_booking_id;

  if v_list_count <> 2
    or v_wrong_owner_list_count <> 0
    or v_expired_status is distinct from 'uncertain'
    or v_expired_lease is not null then
    raise exception 'Expired creating lease was not promoted and returned owner-scoped: list %, wrong owner %, status %, lease %',
      v_list_count, v_wrong_owner_list_count, v_expired_status, v_expired_lease;
  end if;

  -- Fresh uncertain state must not be releasable immediately even if an
  -- owner just observed a Google event 404. The database independently
  -- enforces the provider settling window.
  v_too_early_result := public.release_business_calendar_booking_uncertain(
    v_business_id,
    v_owner_id,
    v_booking_id,
    v_booking_key,
    v_expected_generation
  );
  if v_too_early_result is not false then
    raise exception 'Fresh uncertain hold was released before the settling window elapsed';
  end if;

  update public.business_calendar_booking_holds
    set updated_at = now() - interval '3 minutes'
    where id = v_booking_id;

  -- Switching away from the booking calendar advances the persistent
  -- connection generation; the old request cannot release even if its 404
  -- arrives after the selected calendar has changed.
  v_select_result := public.select_business_google_calendar_calendar(
    v_business_id, v_owner_id, v_expected_generation, 'switched-calendar'
  );
  if v_select_result->>'result' is distinct from 'selected' then
    raise exception 'Calendar switch failed in the generation-fencing fixture: %', v_select_result;
  end if;
  select generation into v_current_generation
    from public.business_calendar_connection_generations
    where business_id = v_business_id;
  v_wrong_calendar_result := public.release_business_calendar_booking_uncertain(
    v_business_id, v_owner_id, v_booking_id, v_booking_key, v_current_generation
  );

  -- Switching back to the original account/calendar must not revive an old
  -- in-flight request. The generation remains monotonic across both changes.
  v_select_result := public.select_business_google_calendar_calendar(
    v_business_id, v_owner_id, v_current_generation, 'owner-resolution-calendar'
  );
  if v_select_result->>'result' is distinct from 'selected' then
    raise exception 'Calendar restore failed in the generation-fencing fixture: %', v_select_result;
  end if;
  select generation into v_before_disconnect_generation
    from public.business_calendar_connection_generations
    where business_id = v_business_id;
  v_stale_generation_result := public.release_business_calendar_booking_uncertain(
    v_business_id, v_owner_id, v_booking_id, v_booking_key, v_expected_generation
  );

  -- Re-authorizing the same Google account replaces the saved credential row.
  -- That successful save must advance the generation even without disconnect.
  v_save_result := public.save_business_google_calendar_connection(
    v_business_id,
    v_owner_id,
    v_before_disconnect_generation,
    clock_timestamp(),
    'owner-resolution-calendar',
    'owner-resolution@example.test',
    'synthetic-reauthorized-refresh-token',
    ARRAY[
      'openid',
      'email',
      'https://www.googleapis.com/auth/calendar.events',
      'https://www.googleapis.com/auth/calendar.calendarlist.readonly'
    ]::text[]
  );
  if v_save_result->>'result' is distinct from 'saved' then
    raise exception 'Same-account Google OAuth reauthorization failed: %', v_save_result;
  end if;
  select generation into v_reauthorization_generation
    from public.business_calendar_connection_generations
    where business_id = v_business_id;
  v_reauthorization_stale_result := public.release_business_calendar_booking_uncertain(
    v_business_id, v_owner_id, v_booking_id, v_booking_key, v_before_disconnect_generation
  );
  v_stale_refresh_result := public.record_business_google_calendar_refresh_result(
    v_business_id, v_before_disconnect_generation, true
  );
  select connection_status into v_reauthorization_status
    from public.business_calendar_connections
    where business_id = v_business_id;
  if v_reauthorization_generation <> v_before_disconnect_generation + 1
    or v_reauthorization_stale_result is not false
    or v_stale_refresh_result is not false
    or v_reauthorization_status is distinct from 'connected' then
    raise exception 'Same-account OAuth reauthorization failed to fence an old release/refresh: before %, after %, stale release %, stale refresh %, status %',
      v_before_disconnect_generation, v_reauthorization_generation,
      v_reauthorization_stale_result, v_stale_refresh_result, v_reauthorization_status;
  end if;
  v_before_disconnect_generation := v_reauthorization_generation;

  -- Simulate a complete disconnect/reconnect to the exact same Google account
  -- and calendar through the atomic OAuth save RPC. The persistent generation
  -- must survive connection-row deletion and advance again after fresh save.
  v_disconnect_result := public.begin_business_google_calendar_disconnect(
    v_business_id, v_owner_id
  );
  if v_disconnect_result->>'result' is distinct from 'disconnected' then
    raise exception 'Synthetic Google Calendar disconnect failed: %', v_disconnect_result;
  end if;
  update public.google_calendar_account_grant_states
    set revocation_status = 'ready',
        revocation_started_at = null,
        last_revocation_completed_at = clock_timestamp(),
        updated_at = clock_timestamp()
    where account_email_normalized = 'owner-resolution@example.test';
  delete from public.business_calendar_connections
    where business_id = v_business_id;
  select generation into v_current_generation
    from public.business_calendar_connection_generations
    where business_id = v_business_id;
  v_save_result := public.save_business_google_calendar_connection(
    v_business_id,
    v_owner_id,
    v_current_generation,
    clock_timestamp() + interval '1 second',
    'owner-resolution-calendar',
    'owner-resolution@example.test',
    'synthetic-reconnected-refresh-token',
    ARRAY[
      'openid',
      'email',
      'https://www.googleapis.com/auth/calendar.events',
      'https://www.googleapis.com/auth/calendar.calendarlist.readonly'
    ]::text[]
  );
  if v_save_result->>'result' is distinct from 'saved' then
    raise exception 'Fresh same-account OAuth reconnect failed: %', v_save_result;
  end if;
  select generation into v_current_generation
    from public.business_calendar_connection_generations
    where business_id = v_business_id;
  v_reconnect_stale_result := public.release_business_calendar_booking_uncertain(
    v_business_id, v_owner_id, v_booking_id, v_booking_key, v_before_disconnect_generation
  );

  v_wrong_owner_result := public.release_business_calendar_booking_uncertain(
    v_business_id,
    gen_random_uuid(),
    v_booking_id,
    v_booking_key,
    v_current_generation
  );
  v_wrong_key_result := public.release_business_calendar_booking_uncertain(
    v_business_id,
    v_owner_id,
    v_booking_id,
    repeat('b', 64),
    v_current_generation
  );

  select count(*) into v_remaining
    from public.business_calendar_booking_holds
    where id = v_booking_id;

  if v_too_early_result is not false
    or v_wrong_calendar_result is not false
    or v_stale_generation_result is not false
    or v_reauthorization_stale_result is not false
    or v_stale_refresh_result is not false
    or v_reconnect_stale_result is not false
    or v_wrong_owner_result is not false
    or v_wrong_key_result is not false
    or v_remaining <> 1 then
    raise exception 'Stale generation, OAuth reauthorization/reconnect, changed calendar, wrong owner, or wrong key released an uncertain hold: calendar %, stale generation %, reauthorization %, refresh %, reconnect %, owner %, key %, remaining %',
      v_wrong_calendar_result, v_stale_generation_result, v_reauthorization_stale_result,
      v_stale_refresh_result, v_reconnect_stale_result, v_wrong_owner_result,
      v_wrong_key_result, v_remaining;
  end if;

  v_released := public.release_business_calendar_booking_uncertain(
    v_business_id,
    v_owner_id,
    v_booking_id,
    v_booking_key,
    v_current_generation
  );
  v_repeated_release := public.release_business_calendar_booking_uncertain(
    v_business_id,
    v_owner_id,
    v_booking_id,
    v_booking_key,
    v_current_generation
  );

  select count(*) into v_remaining
    from public.business_calendar_booking_holds
    where id = v_booking_id;

  v_fresh_expired_release := public.release_business_calendar_booking_uncertain(
    v_business_id,
    v_owner_id,
    v_expired_booking_id,
    v_expired_booking_key,
    v_current_generation
  );

  if v_released is not true
    or v_repeated_release is not false
    or v_remaining <> 0 then
    raise exception 'Valid owner release failed or was not idempotent: first %, repeated %, remaining %',
      v_released, v_repeated_release, v_remaining;
  end if;

  if v_fresh_expired_release is not false or not exists (
    select 1 from public.business_calendar_booking_holds
    where id = v_expired_booking_id
      and status = 'uncertain'
      and lease_expires_at is null
      and updated_at > now() - interval '2 minutes'
  ) then
    raise exception 'Recently promoted expired booking lease was not retained during the settling window';
  end if;
end;
$owner_resolution_test$;

rollback;
