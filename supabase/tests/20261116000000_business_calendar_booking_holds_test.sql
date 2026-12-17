-- Febily staging-only regression test for the per-business Calendar booking ledger.
-- Run in Febily-Staging after migrations 20261116000000, 20261121000000,
-- and 20261121000100. No Google Calendar or Vapi API request is made.
-- Synthetic booking holds and contact details are rolled back at the end.

begin;

create temporary table febily_calendar_booking_holds_test (
  first_reservation_state text,
  duplicate_reservation_state text,
  duplicate_reused_booking_id boolean,
  overlapping_reservation_state text,
  wrong_owner_reservation_state text,
  declined_contact_consent_rejected boolean,
  declined_contact_was_not_saved boolean,
  explicit_contact_consent_saved boolean,
  first_completion_succeeded boolean,
  repeated_completion_idempotent boolean,
  wrong_owner_completion_rejected boolean,
  confirmed_retry_state text,
  confirmed_retry_reused_booking_id boolean,
  confirmed_booking_rows integer,
  confirmed_contact_name text,
  confirmed_contact_consent_recorded boolean,
  first_release_succeeded boolean,
  repeated_release_rejected boolean,
  released_booking_rows integer,
  service_role_can_execute boolean,
  authenticated_cannot_execute boolean,
  anon_cannot_execute boolean
);

do $$
declare
  v_business_id uuid;
  v_owner_id uuid;
  v_start timestamptz := date_trunc('minute', now() + interval '10 days') + interval '1 hour';
  v_end timestamptz := v_start + interval '30 minutes';
  v_booking_key text := 'febily-calendar-hold-' || gen_random_uuid()::text;
  v_overlap_key text := 'febily-calendar-overlap-' || gen_random_uuid()::text;
  v_wrong_owner_key text := 'febily-calendar-wrong-owner-' || gen_random_uuid()::text;
  v_release_key text := 'febily-calendar-release-' || gen_random_uuid()::text;
  v_event_id text := 'febily-test-event-' || gen_random_uuid()::text;
  v_first jsonb;
  v_duplicate jsonb;
  v_overlap jsonb;
  v_wrong_owner jsonb;
  v_confirmed_retry jsonb;
  v_release_reservation jsonb;
  v_booking_id uuid;
  v_release_booking_id uuid;
  v_contact_denied boolean;
  v_contact_denied_not_saved boolean;
  v_contact_saved boolean;
  v_first_completion boolean;
  v_repeated_completion boolean;
  v_wrong_owner_completion boolean;
  v_first_release boolean;
  v_repeated_release boolean;
  v_confirmed_rows integer;
  v_released_rows integer;
  v_saved_customer_name text;
  v_saved_contact_consent_at timestamptz;
  v_saved_status text;
  v_service_role_can_execute boolean;
  v_authenticated_cannot_execute boolean;
  v_anon_cannot_execute boolean;
  v_reserve_fn regprocedure := to_regprocedure(
    'public.reserve_business_calendar_booking(uuid,uuid,text,timestamptz,timestamptz,integer)'
  );
  v_complete_fn regprocedure := to_regprocedure(
    'public.complete_business_calendar_booking(uuid,uuid,uuid,text)'
  );
  v_release_fn regprocedure := to_regprocedure(
    'public.release_business_calendar_booking(uuid,uuid)'
  );
  v_contact_fn regprocedure := to_regprocedure(
    'public.set_business_calendar_booking_contact(uuid,uuid,text,text,boolean)'
  );
begin
  if v_reserve_fn is null
    or v_complete_fn is null
    or v_release_fn is null
    or v_contact_fn is null
  then
    raise exception 'Calendar booking RPC or contact-consent migration is missing';
  end if;

  -- Use a real staging owner/business pair but create only synthetic rows.
  -- Exactly one current subscription must exist, matching the server guard.
  select b.id, b.owner_id
    into v_business_id, v_owner_id
    from public.businesses b
    where b.owner_id is not null
      and (
        select count(*)
        from public.subscriptions s
        where s.user_id = b.owner_id
          and s.business_id = b.id
          and s.status = 'active'
          and s.paddle_subscription_id is not null
          and s.current_period_start <= now()
          and s.current_period_end > now()
      ) = 1
    limit 1;

  if v_business_id is null or v_owner_id is null then
    raise exception 'No staging business with exactly one current active Paddle subscription was found';
  end if;

  v_service_role_can_execute :=
    has_function_privilege('service_role', v_reserve_fn, 'EXECUTE')
    and has_function_privilege('service_role', v_complete_fn, 'EXECUTE')
    and has_function_privilege('service_role', v_release_fn, 'EXECUTE')
    and has_function_privilege('service_role', v_contact_fn, 'EXECUTE');

  v_authenticated_cannot_execute :=
    not has_function_privilege('authenticated', v_reserve_fn, 'EXECUTE')
    and not has_function_privilege('authenticated', v_complete_fn, 'EXECUTE')
    and not has_function_privilege('authenticated', v_release_fn, 'EXECUTE')
    and not has_function_privilege('authenticated', v_contact_fn, 'EXECUTE');

  v_anon_cannot_execute :=
    not has_function_privilege('anon', v_reserve_fn, 'EXECUTE')
    and not has_function_privilege('anon', v_complete_fn, 'EXECUTE')
    and not has_function_privilege('anon', v_release_fn, 'EXECUTE')
    and not has_function_privilege('anon', v_contact_fn, 'EXECUTE');

  if not v_service_role_can_execute
    or not v_authenticated_cannot_execute
    or not v_anon_cannot_execute
  then
    raise exception
      'Calendar RPC privilege check failed: service role %, authenticated blocked %, anon blocked %',
      v_service_role_can_execute,
      v_authenticated_cannot_execute,
      v_anon_cannot_execute;
  end if;

  -- First request claims the future time slot.
  v_first := public.reserve_business_calendar_booking(
    v_business_id,
    v_owner_id,
    v_booking_key,
    v_start,
    v_end,
    180
  );

  if v_first->>'state' is distinct from 'claimed'
    or nullif(v_first->>'bookingId', '') is null
  then
    raise exception 'First booking reservation failed: %', v_first;
  end if;

  v_booking_id := (v_first->>'bookingId')::uuid;

  -- Replaying the same tool/idempotency key must reuse the same hold.
  v_duplicate := public.reserve_business_calendar_booking(
    v_business_id,
    v_owner_id,
    v_booking_key,
    v_start,
    v_end,
    180
  );

  -- A different key cannot claim an overlapping slot.
  v_overlap := public.reserve_business_calendar_booking(
    v_business_id,
    v_owner_id,
    v_overlap_key,
    v_start,
    v_end,
    180
  );

  -- A caller cannot reserve against a business it does not own.
  v_wrong_owner := public.reserve_business_calendar_booking(
    v_business_id,
    gen_random_uuid(),
    v_wrong_owner_key,
    v_start + interval '2 hours',
    v_end + interval '2 hours',
    180
  );

  -- A declined permission must not persist callback details.
  v_contact_denied := not public.set_business_calendar_booking_contact(
    v_business_id,
    v_booking_id,
    'Febily Test Customer',
    '+14155550123',
    false
  );

  select customer_name, customer_contact_consent_at
    into v_saved_customer_name, v_saved_contact_consent_at
    from public.business_calendar_booking_holds
    where id = v_booking_id
      and business_id = v_business_id;

  v_contact_denied_not_saved :=
    v_saved_customer_name is null
    and v_saved_contact_consent_at is null;

  -- A clear affirmative consent is stored with the booking hold.
  v_contact_saved := public.set_business_calendar_booking_contact(
    v_business_id,
    v_booking_id,
    'Febily Test Customer',
    '+14155550123',
    true
  );

  select customer_name, customer_contact_consent_at
    into v_saved_customer_name, v_saved_contact_consent_at
    from public.business_calendar_booking_holds
    where id = v_booking_id
      and business_id = v_business_id;

  if v_contact_denied is not true
    or v_contact_denied_not_saved is not true
    or v_contact_saved is not true
    or v_saved_customer_name is distinct from 'Febily Test Customer'
    or v_saved_contact_consent_at is null
  then
    raise exception
      'Booking contact consent failed: denied %, denied not saved %, affirmative saved %, name %, consent timestamp %',
      v_contact_denied,
      v_contact_denied_not_saved,
      v_contact_saved,
      v_saved_customer_name,
      v_saved_contact_consent_at;
  end if;

  -- Completing the hold models a successful Google Calendar confirmation;
  -- the synthetic event ID is local test data and no Google request is made.
  v_first_completion := public.complete_business_calendar_booking(
    v_business_id,
    v_owner_id,
    v_booking_id,
    v_event_id
  );

  -- The same completion must be safe to repeat after a lost response.
  v_repeated_completion := public.complete_business_calendar_booking(
    v_business_id,
    v_owner_id,
    v_booking_id,
    v_event_id
  );

  -- A different owner cannot confirm another business's booking.
  v_wrong_owner_completion := public.complete_business_calendar_booking(
    v_business_id,
    gen_random_uuid(),
    v_booking_id,
    v_event_id
  );

  -- A retry after confirmation returns the original booking, not a new hold.
  v_confirmed_retry := public.reserve_business_calendar_booking(
    v_business_id,
    v_owner_id,
    v_booking_key,
    v_start,
    v_end,
    180
  );

  select count(*), max(status), max(customer_name), max(customer_contact_consent_at)
    into v_confirmed_rows, v_saved_status, v_saved_customer_name, v_saved_contact_consent_at
    from public.business_calendar_booking_holds
    where business_id = v_business_id
      and idempotency_key = v_booking_key;

  if v_first_completion is not true
    or v_repeated_completion is not true
    or v_wrong_owner_completion is not false
    or v_confirmed_retry->>'state' is distinct from 'already_booked'
    or (v_confirmed_retry->>'bookingId')::uuid is distinct from v_booking_id
    or v_confirmed_rows <> 1
    or v_saved_status is distinct from 'confirmed'
    or v_saved_customer_name is distinct from 'Febily Test Customer'
    or v_saved_contact_consent_at is null
  then
    raise exception
      'Booking completion/idempotency failed: first %, repeat %, wrong owner %, retry %, rows %, status %, customer %, consent %',
      v_first_completion,
      v_repeated_completion,
      v_wrong_owner_completion,
      v_confirmed_retry,
      v_confirmed_rows,
      v_saved_status,
      v_saved_customer_name,
      v_saved_contact_consent_at;
  end if;

  -- An abandoned, unconfirmed hold can be released once; a repeat is harmless.
  v_release_reservation := public.reserve_business_calendar_booking(
    v_business_id,
    v_owner_id,
    v_release_key,
    v_start + interval '1 hour',
    v_end + interval '1 hour',
    180
  );

  if v_release_reservation->>'state' is distinct from 'claimed'
    or nullif(v_release_reservation->>'bookingId', '') is null
  then
    raise exception 'Could not create temporary release-test booking: %', v_release_reservation;
  end if;

  v_release_booking_id := (v_release_reservation->>'bookingId')::uuid;

  v_first_release := public.release_business_calendar_booking(
    v_business_id,
    v_release_booking_id
  );

  v_repeated_release := public.release_business_calendar_booking(
    v_business_id,
    v_release_booking_id
  );

  select count(*)
    into v_released_rows
    from public.business_calendar_booking_holds
    where id = v_release_booking_id;

  if v_first_release is not true
    or v_repeated_release is not false
    or v_released_rows <> 0
  then
    raise exception
      'Booking release failed: first %, repeated %, remaining rows %',
      v_first_release,
      v_repeated_release,
      v_released_rows;
  end if;

  insert into febily_calendar_booking_holds_test values (
    v_first->>'state',
    v_duplicate->>'state',
    (v_duplicate->>'bookingId')::uuid = v_booking_id,
    v_overlap->>'state',
    v_wrong_owner->>'state',
    v_contact_denied,
    v_contact_denied_not_saved,
    v_contact_saved,
    v_first_completion,
    v_repeated_completion,
    v_wrong_owner_completion is false,
    v_confirmed_retry->>'state',
    (v_confirmed_retry->>'bookingId')::uuid = v_booking_id,
    v_confirmed_rows,
    v_saved_customer_name,
    v_saved_contact_consent_at is not null,
    v_first_release,
    v_repeated_release is false,
    v_released_rows,
    v_service_role_can_execute,
    v_authenticated_cannot_execute,
    v_anon_cannot_execute
  );

  if v_duplicate->>'state' is distinct from 'in_progress'
    or (v_duplicate->>'bookingId')::uuid is distinct from v_booking_id
    or v_overlap->>'state' is distinct from 'time_conflict'
    or v_wrong_owner->>'state' is distinct from 'business_not_owned'
  then
    raise exception
      'Booking reservation integrity failed: duplicate %, overlap %, wrong owner %',
      v_duplicate,
      v_overlap,
      v_wrong_owner;
  end if;
end
$$;

select * from febily_calendar_booking_holds_test;

rollback;
