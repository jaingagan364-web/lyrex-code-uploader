-- Rollback-only regression for uncertain Google Calendar booking holds.
-- An expired creating lease is not proof that Google rejected or did not commit
-- the event. Uncertain holds must keep their overlap lock until exact reconciliation.
-- Run only on the disposable PostgreSQL release rehearsal databases.

begin;

do $disposable_database_guard$
begin
  if current_database() not in ('febily_full_sequence', 'febily_production_baseline')
    or current_user <> 'postgres' then
    raise exception 'Disposable-only test refused: expected postgres on febily_full_sequence or febily_production_baseline';
  end if;
end;
$disposable_database_guard$;

do $uncertain_booking_hold_test$
declare
  v_business_id uuid;
  v_owner_id uuid;
  v_subscription_id uuid;
  v_start timestamptz := date_trunc('minute', now() + interval '10 days') + interval '1 hour';
  v_end timestamptz;
  v_key text := 'febily-uncertain-booking-' || gen_random_uuid()::text;
  v_expired_key text := 'febily-expired-booking-' || gen_random_uuid()::text;
  v_conflicting_key text := 'febily-overlap-booking-' || gen_random_uuid()::text;
  v_second_conflict_key text := 'febily-overlap-expired-booking-' || gen_random_uuid()::text;
  v_first jsonb;
  v_expired jsonb;
  v_conflict jsonb;
  v_second_conflict jsonb;
  v_stale_calendar jsonb;
  v_booking_id uuid;
  v_expired_booking_id uuid;
  v_marked boolean;
  v_release_uncertain boolean;
  v_completed boolean;
  v_repeated_completion boolean;
  v_uncertain_status text;
  v_uncertain_lease timestamptz;
  v_expired_status text;
  v_expired_lease timestamptz;
  v_connection_generation bigint := 0;
  v_event_id text := 'febily-verified-calendar-event-' || gen_random_uuid()::text;
  v_mark_fn regprocedure := to_regprocedure(
    'public.mark_business_calendar_booking_uncertain(uuid,uuid)'
  );
  v_reserve_fn regprocedure := to_regprocedure(
    'public.reserve_business_calendar_booking(uuid,uuid,text,timestamptz,timestamptz,text,text,bigint,integer)'
  );
  v_complete_fn regprocedure := to_regprocedure(
    'public.complete_business_calendar_booking(uuid,uuid,uuid,text,bigint)'
  );
begin
  if v_mark_fn is null or v_reserve_fn is null or v_complete_fn is null then
    raise exception 'Uncertain booking RPCs are missing';
  end if;

  -- The synthetic full-sequence baseline is intentionally empty. Seed the
  -- minimum owner/business/subscription rows needed for the booking RPC, then
  -- roll everything back with this test transaction.
  v_owner_id := gen_random_uuid();
  v_business_id := gen_random_uuid();
  v_subscription_id := gen_random_uuid();

  insert into auth.users (id) values (v_owner_id);

  insert into public.businesses (
    id, owner_id, business_name, business_type, timezone
  )
  values (
    v_business_id,
    v_owner_id,
    'Febily uncertain booking fixture',
    'salon',
    'UTC'
  );

  insert into public.business_calendar_connections (
    business_id, calendar_id, account_email, refresh_token_encrypted, connection_status
  ) values (
    v_business_id, 'calendar-uncertain-test', 'owner-uncertain@example.test',
    'synthetic-encrypted-refresh-token', 'connected'
  );

  insert into public.subscriptions (
    id,
    user_id,
    business_id,
    paddle_customer_id,
    paddle_subscription_id,
    status,
    price_id,
    current_period_start,
    current_period_end
  )
  values (
    v_subscription_id,
    v_owner_id,
    v_business_id,
    'cus_uncertain_booking_' || gen_random_uuid()::text,
    'sub_uncertain_booking_' || gen_random_uuid()::text,
    'active',
    'pri_growth_test',
    now() - interval '1 day',
    now() + interval '30 days'
  );

  v_end := v_start + interval '30 minutes';

  if not has_function_privilege('service_role', v_mark_fn, 'EXECUTE')
    or has_function_privilege('authenticated', v_mark_fn, 'EXECUTE')
    or has_function_privilege('anon', v_mark_fn, 'EXECUTE') then
    raise exception 'Uncertain booking RPC must be service-role-only';
  end if;

  v_stale_calendar := public.reserve_business_calendar_booking(
    v_business_id, v_owner_id, v_key, v_start, v_end,
    'different-calendar', 'owner-uncertain@example.test', v_connection_generation, 180
  );
  v_first := public.reserve_business_calendar_booking(
    v_business_id, v_owner_id, v_key, v_start, v_end,
    'calendar-uncertain-test', 'owner-uncertain@example.test', v_connection_generation, 180
  );
  if v_stale_calendar->>'state' is distinct from 'calendar_connection_changed'
    or v_first->>'state' <> 'claimed' then
    raise exception 'Stale calendar identity was not rejected or initial booking hold failed: stale %, first %', v_stale_calendar, v_first;
  end if;
  v_booking_id := (v_first->>'bookingId')::uuid;

  v_marked := public.mark_business_calendar_booking_uncertain(v_business_id, v_booking_id);
  v_release_uncertain := public.release_business_calendar_booking(v_business_id, v_booking_id);

  select status, lease_expires_at
    into v_uncertain_status, v_uncertain_lease
    from public.business_calendar_booking_holds
    where id = v_booking_id and business_id = v_business_id;

  v_conflict := public.reserve_business_calendar_booking(
    v_business_id, v_owner_id, v_conflicting_key, v_start, v_end,
    'calendar-uncertain-test', 'owner-uncertain@example.test', v_connection_generation, 180
  );

  if v_marked is not true
    or v_release_uncertain is not false
    or v_uncertain_status is distinct from 'uncertain'
    or v_uncertain_lease is not null
    or v_conflict->>'state' is distinct from 'time_conflict'
  then
    raise exception 'Explicit uncertain hold was not preserved: marked %, release %, status %, lease %, conflict %',
      v_marked, v_release_uncertain, v_uncertain_status, v_uncertain_lease, v_conflict;
  end if;

  -- A verified exact Google event may reconcile the same uncertain hold.
  v_completed := public.complete_business_calendar_booking(
    v_business_id, v_owner_id, v_booking_id, v_event_id, v_connection_generation
  );
  v_repeated_completion := public.complete_business_calendar_booking(
    v_business_id, v_owner_id, v_booking_id, v_event_id, v_connection_generation
  );

  if v_completed is not true or v_repeated_completion is not true then
    raise exception 'Verified uncertain hold could not be completed idempotently: first %, repeated %',
      v_completed, v_repeated_completion;
  end if;

  -- An expired creating lease is promoted automatically, never deleted.
  v_expired := public.reserve_business_calendar_booking(
    v_business_id, v_owner_id, v_expired_key,
    v_start + interval '2 hours', v_end + interval '2 hours',
    'calendar-uncertain-test', 'owner-uncertain@example.test', v_connection_generation, 180
  );
  if v_expired->>'state' <> 'claimed' then
    raise exception 'Could not create expiring booking hold: %', v_expired;
  end if;
  v_expired_booking_id := (v_expired->>'bookingId')::uuid;

  update public.business_calendar_booking_holds
    set lease_expires_at = now() - interval '1 minute'
    where id = v_expired_booking_id;

  v_expired := public.reserve_business_calendar_booking(
    v_business_id, v_owner_id, v_expired_key,
    v_start + interval '2 hours', v_end + interval '2 hours',
    'calendar-uncertain-test', 'owner-uncertain@example.test', v_connection_generation, 180
  );

  select status, lease_expires_at
    into v_expired_status, v_expired_lease
    from public.business_calendar_booking_holds
    where id = v_expired_booking_id;

  v_second_conflict := public.reserve_business_calendar_booking(
    v_business_id, v_owner_id, v_second_conflict_key,
    v_start + interval '2 hours', v_end + interval '2 hours',
    'calendar-uncertain-test', 'owner-uncertain@example.test', v_connection_generation, 180
  );

  if v_expired->>'state' is distinct from 'reconciliation_required'
    or v_expired_status is distinct from 'uncertain'
    or v_expired_lease is not null
    or v_second_conflict->>'state' is distinct from 'time_conflict'
  then
    raise exception 'Expired creating lease was not converted to a durable lock: result %, status %, lease %, conflict %',
      v_expired, v_expired_status, v_expired_lease, v_second_conflict;
  end if;
end;
$uncertain_booking_hold_test$;

rollback;
