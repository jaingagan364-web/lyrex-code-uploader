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
  v_released boolean;
  v_repeated_release boolean;
  v_remaining integer;
  v_release_fn regprocedure := to_regprocedure(
    'public.release_business_calendar_booking_uncertain(uuid,uuid,uuid,text)'
  );
begin
  if v_release_fn is null then
    raise exception 'Owner-resolution RPC is missing';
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

  insert into public.business_calendar_booking_holds (
    id,
    business_id,
    idempotency_key,
    starts_at,
    ends_at,
    status,
    lease_expires_at
  )
  values (
    v_booking_id,
    v_business_id,
    v_booking_key,
    now() + interval '10 days',
    now() + interval '10 days 30 minutes',
    'uncertain',
    null
  );

  if not has_function_privilege('service_role', v_release_fn, 'EXECUTE')
    or has_function_privilege('authenticated', v_release_fn, 'EXECUTE')
    or has_function_privilege('anon', v_release_fn, 'EXECUTE') then
    raise exception 'Owner-resolution RPC must be service-role-only';
  end if;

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

  if v_wrong_owner_result is not false
    or v_wrong_key_result is not false
    or v_remaining <> 1 then
    raise exception 'Wrong owner or wrong booking key released an uncertain hold: owner %, key %, remaining %',
      v_wrong_owner_result, v_wrong_key_result, v_remaining;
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

  if v_released is not true
    or v_repeated_release is not false
    or v_remaining <> 0 then
    raise exception 'Valid owner release failed or was not idempotent: first %, repeated %, remaining %',
      v_released, v_repeated_release, v_remaining;
  end if;
end;
$owner_resolution_test$;

rollback;
