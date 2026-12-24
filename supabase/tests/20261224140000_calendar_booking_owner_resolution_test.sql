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
  v_too_early_result boolean;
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
    'public.release_business_calendar_booking_uncertain(uuid,uuid,uuid,text)'
  );
  v_list_fn regprocedure := to_regprocedure(
    'public.list_business_uncertain_calendar_bookings(uuid,uuid)'
  );
begin
  if v_release_fn is null or v_list_fn is null then
    raise exception 'Owner-resolution or uncertain-booking list RPC is missing';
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

  insert into public.business_calendar_connections (
    business_id, calendar_id, account_email, refresh_token_encrypted, connection_status
  ) values (
    v_business_id, 'owner-resolution-calendar', 'owner-resolution@example.test',
    'synthetic-encrypted-refresh-token', 'connected'
  );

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
    or has_function_privilege('anon', v_list_fn, 'EXECUTE') then
    raise exception 'Owner-resolution and uncertain-booking list RPCs must be service-role-only';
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
    v_booking_key
  );
  if v_too_early_result is not false then
    raise exception 'Fresh uncertain hold was released before the settling window elapsed';
  end if;

  update public.business_calendar_booking_holds
    set updated_at = now() - interval '3 minutes'
    where id = v_booking_id;

  update public.business_calendar_connections
    set calendar_id = 'switched-calendar'
    where business_id = v_business_id;

  v_wrong_calendar_result := public.release_business_calendar_booking_uncertain(
    v_business_id, v_owner_id, v_booking_id, v_booking_key
  );

  update public.business_calendar_connections
    set calendar_id = 'owner-resolution-calendar'
    where business_id = v_business_id;

  v_wrong_owner_result := public.release_business_calendar_booking_uncertain(
    v_business_id,
    gen_random_uuid(),
    v_booking_id,
    v_booking_key
  );
  v_wrong_key_result := public.release_business_calendar_booking_uncertain(
    v_business_id,
    v_owner_id,
    v_booking_id,
    repeat('b', 64)
  );

  select count(*) into v_remaining
    from public.business_calendar_booking_holds
    where id = v_booking_id;

  if v_too_early_result is not false
    or v_wrong_calendar_result is not false
    or v_wrong_owner_result is not false
    or v_wrong_key_result is not false
    or v_remaining <> 1 then
    raise exception 'Wrong calendar, owner, or wrong booking key released an uncertain hold: calendar %, owner %, key %, remaining %',
      v_wrong_calendar_result, v_wrong_owner_result, v_wrong_key_result, v_remaining;
  end if;

  v_released := public.release_business_calendar_booking_uncertain(
    v_business_id,
    v_owner_id,
    v_booking_id,
    v_booking_key
  );
  v_repeated_release := public.release_business_calendar_booking_uncertain(
    v_business_id,
    v_owner_id,
    v_booking_id,
    v_booking_key
  );

  select count(*) into v_remaining
    from public.business_calendar_booking_holds
    where id = v_booking_id;

  v_fresh_expired_release := public.release_business_calendar_booking_uncertain(
    v_business_id,
    v_owner_id,
    v_expired_booking_id,
    v_expired_booking_key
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
