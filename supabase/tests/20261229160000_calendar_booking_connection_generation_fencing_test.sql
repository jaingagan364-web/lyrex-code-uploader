-- Rollback-only regression for generation-fenced Calendar booking RPCs.
-- A request holding an old token/connection snapshot must not reserve or
-- confirm a booking after disconnect/reconnect, same-account reauthorization,
-- or Calendar switch-away/switch-back advanced the persistent generation.
-- Run only on disposable PostgreSQL release-rehearsal databases.

begin;

do $disposable_database_guard$
begin
  if current_database() not in ('febily_full_sequence', 'febily_production_baseline')
    or current_user <> 'postgres' then
    raise exception 'Disposable-only test refused: expected postgres on febily_full_sequence or febily_production_baseline';
  end if;
end;
$disposable_database_guard$;

do $calendar_booking_generation_test$
declare
  v_owner_id uuid := gen_random_uuid();
  v_business_id uuid := gen_random_uuid();
  v_subscription_id uuid := gen_random_uuid();
  v_start timestamptz := date_trunc('minute', now() + interval '12 days') + interval '1 hour';
  v_end timestamptz;
  v_first_key text := replace(gen_random_uuid()::text, '-', '');
  v_stale_key text := replace(gen_random_uuid()::text, '-', '');
  v_fresh_key text := replace(gen_random_uuid()::text, '-', '');
  v_first jsonb;
  v_stale_reserve jsonb;
  v_fresh_reserve jsonb;
  v_calendar_switch jsonb;
  v_reauthorization jsonb;
  v_disconnect_result jsonb;
  v_refresh_failure_recorded boolean;
  v_fixture_calendar_id text;
  v_fixture_status text;
  v_fixture_refresh_token text;
  v_booking_id uuid;
  v_fresh_booking_id uuid;
  v_generation bigint := 0;
  v_current_generation bigint;
  v_stale_completion boolean;
  v_fresh_completion boolean;
  v_repeated_completion boolean;
  v_after_reconnect_completion boolean;
  v_first_status text;
  v_fresh_status text;
  v_reserve_fn regprocedure := to_regprocedure(
    'public.reserve_business_calendar_booking(uuid,uuid,text,timestamptz,timestamptz,text,text,bigint,integer)'
  );
  v_complete_fn regprocedure := to_regprocedure(
    'public.complete_business_calendar_booking(uuid,uuid,uuid,text,bigint)'
  );
begin
  if v_reserve_fn is null or v_complete_fn is null then
    raise exception 'Generation-fenced Calendar booking RPC signatures are missing';
  end if;

  if to_regprocedure(
      'public.reserve_business_calendar_booking(uuid,uuid,text,timestamptz,timestamptz,text,text,integer)'
    ) is not null
    or to_regprocedure(
      'public.complete_business_calendar_booking(uuid,uuid,uuid,text)'
    ) is not null then
    raise exception 'The obsolete unfenced Calendar booking RPC overloads remain callable';
  end if;

  if not has_function_privilege('service_role', v_reserve_fn, 'EXECUTE')
    or has_function_privilege('authenticated', v_reserve_fn, 'EXECUTE')
    or has_function_privilege('anon', v_reserve_fn, 'EXECUTE')
    or has_function_privilege('public', v_reserve_fn, 'EXECUTE')
    or not has_function_privilege('service_role', v_complete_fn, 'EXECUTE')
    or has_function_privilege('authenticated', v_complete_fn, 'EXECUTE')
    or has_function_privilege('anon', v_complete_fn, 'EXECUTE')
    or has_function_privilege('public', v_complete_fn, 'EXECUTE') then
    raise exception 'Generation-fenced Calendar booking RPCs must be service-role-only';
  end if;

  insert into auth.users (id) values (v_owner_id);

  insert into public.businesses (
    id, owner_id, business_name, business_type, timezone
  )
  values (
    v_business_id,
    v_owner_id,
    'Febily Calendar generation fixture',
    'salon',
    'UTC'
  );

  insert into public.business_calendar_connection_generations (business_id, generation)
  values (v_business_id, v_generation);

  insert into public.business_calendar_connections (
    business_id, calendar_id, account_email, refresh_token_encrypted, connection_status
  ) values (
    v_business_id,
    'generation-fenced-calendar',
    'generation-owner@example.test',
    'synthetic-encrypted-refresh-token',
    'connected'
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
    'cus_generation_fence_' || gen_random_uuid()::text,
    'sub_generation_fence_' || gen_random_uuid()::text,
    'active',
    'pri_growth_test',
    now() - interval '1 day',
    now() + interval '30 days'
  );

  v_end := v_start + interval '30 minutes';

  -- A request on the current generation can reserve its exact connected
  -- Calendar identity.
  v_first := public.reserve_business_calendar_booking(
    v_business_id,
    v_owner_id,
    v_first_key,
    v_start,
    v_end,
    'generation-fenced-calendar',
    'generation-owner@example.test',
    v_generation,
    180
  );

  if v_first->>'state' is distinct from 'claimed'
    or nullif(v_first->>'bookingId', '') is null then
    raise exception 'Current-generation reservation failed: %', v_first;
  end if;
  v_booking_id := (v_first->>'bookingId')::uuid;

  -- The live creating lease must serialize connection mutation against the
  -- actual provider POST. A calendar switch, same-account OAuth save,
  -- disconnect, or reconnect-required refresh result must be refused while
  -- this booking is still in its external-write window.
  v_calendar_switch := public.select_business_google_calendar_calendar(
    v_business_id,
    v_owner_id,
    v_generation,
    'generation-fenced-calendar-temporary'
  );
  v_reauthorization := public.save_business_google_calendar_connection(
    v_business_id,
    v_owner_id,
    v_generation,
    clock_timestamp(),
    'generation-fenced-calendar',
    'generation-owner@example.test',
    'synthetic-encrypted-refresh-token-must-not-be-saved',
    array[
      'openid',
      'email',
      'https://www.googleapis.com/auth/calendar.events',
      'https://www.googleapis.com/auth/calendar.calendarlist.readonly'
    ]
  );
  v_disconnect_result := public.begin_business_google_calendar_disconnect(
    v_business_id,
    v_owner_id
  );
  v_refresh_failure_recorded := public.record_business_google_calendar_refresh_result(
    v_business_id,
    v_generation,
    true
  );

  select c.calendar_id, c.connection_status, c.refresh_token_encrypted
    into v_fixture_calendar_id, v_fixture_status, v_fixture_refresh_token
  from public.business_calendar_connections c
  where c.business_id = v_business_id;

  if v_calendar_switch->>'result' is distinct from 'booking_operation_in_progress'
    or v_reauthorization->>'result' is distinct from 'booking_operation_in_progress'
    or v_disconnect_result->>'result' is distinct from 'booking_operation_in_progress'
    or v_refresh_failure_recorded is not false
    or v_fixture_calendar_id is distinct from 'generation-fenced-calendar'
    or v_fixture_status is distinct from 'connected'
    or v_fixture_refresh_token is distinct from 'synthetic-encrypted-refresh-token' then
    raise exception
      'A live booking lease did not fence connection mutations: select %, save %, disconnect %, refresh %, calendar %, status %',
      v_calendar_switch, v_reauthorization, v_disconnect_result,
      v_refresh_failure_recorded, v_fixture_calendar_id, v_fixture_status;
  end if;

  -- Once the exact event is confirmed, the live lease is gone and owner
  -- connection changes may proceed. Use the same event ID below to assert
  -- current-generation completion remains idempotent.
  v_fresh_completion := public.complete_business_calendar_booking(
    v_business_id,
    v_owner_id,
    v_booking_id,
    'febily-generation-fenced-event',
    v_generation
  );
  if v_fresh_completion is not true then
    raise exception 'A live-lease booking could not complete on its current generation';
  end if;

  -- Exercise the real owner Calendar-selection RPC: switch away from the
  -- original resource, then switch back to the same Calendar ID. The account
  -- and resource identifiers return to their original values, but the
  -- persistent generation must still advance twice.
  v_calendar_switch := public.select_business_google_calendar_calendar(
    v_business_id,
    v_owner_id,
    v_generation,
    'generation-fenced-calendar-temporary'
  );
  if v_calendar_switch->>'result' is distinct from 'selected'
    or (v_calendar_switch->>'generation')::bigint <> v_generation + 1 then
    raise exception 'Calendar switch-away did not advance the generation: %', v_calendar_switch;
  end if;
  v_current_generation := (v_calendar_switch->>'generation')::bigint;

  v_calendar_switch := public.select_business_google_calendar_calendar(
    v_business_id,
    v_owner_id,
    v_current_generation,
    'generation-fenced-calendar'
  );
  if v_calendar_switch->>'result' is distinct from 'selected'
    or (v_calendar_switch->>'generation')::bigint <> v_generation + 2 then
    raise exception 'Calendar switch-back did not advance the generation: %', v_calendar_switch;
  end if;
  v_current_generation := (v_calendar_switch->>'generation')::bigint;

  -- Exercise the real OAuth save RPC for same-account reauthorization. It
  -- replaces the credentials while retaining the same account and selected
  -- Calendar ID, and must advance the same persistent generation again.
  v_reauthorization := public.save_business_google_calendar_connection(
    v_business_id,
    v_owner_id,
    v_current_generation,
    clock_timestamp(),
    'generation-fenced-calendar',
    'generation-owner@example.test',
    'synthetic-encrypted-refresh-token-reauthorized',
    array[
      'openid',
      'email',
      'https://www.googleapis.com/auth/calendar.events',
      'https://www.googleapis.com/auth/calendar.calendarlist.readonly'
    ]
  );
  if v_reauthorization->>'result' is distinct from 'saved'
    or (v_reauthorization->>'generation')::bigint <> v_current_generation + 1 then
    raise exception 'Same-account OAuth reauthorization did not advance the generation: %',
      v_reauthorization;
  end if;
  v_current_generation := (v_reauthorization->>'generation')::bigint;

  v_stale_reserve := public.reserve_business_calendar_booking(
    v_business_id,
    v_owner_id,
    v_stale_key,
    v_start + interval '2 hours',
    v_end + interval '2 hours',
    'generation-fenced-calendar',
    'generation-owner@example.test',
    v_generation,
    180
  );

  v_stale_completion := public.complete_business_calendar_booking(
    v_business_id,
    v_owner_id,
    v_booking_id,
    'febily-generation-fenced-event',
    v_generation
  );

  select status into v_first_status
  from public.business_calendar_booking_holds
  where id = v_booking_id
    and business_id = v_business_id;

  if v_stale_reserve->>'state' is distinct from 'calendar_connection_changed'
    or v_stale_completion is not false
    or v_first_status is distinct from 'confirmed'
    or exists (
      select 1 from public.business_calendar_booking_holds
      where business_id = v_business_id
        and idempotency_key = v_stale_key
    ) then
    raise exception
      'Stale connection generation reserved or confirmed a booking: reserve %, completion %, hold status %',
      v_stale_reserve, v_stale_completion, v_first_status;
  end if;

  -- A newly authenticated owner review/booking path with the current
  -- generation may verify and complete the existing event/hold.
  v_fresh_completion := public.complete_business_calendar_booking(
    v_business_id,
    v_owner_id,
    v_booking_id,
    'febily-generation-fenced-event',
    v_current_generation
  );

  v_repeated_completion := public.complete_business_calendar_booking(
    v_business_id,
    v_owner_id,
    v_booking_id,
    'febily-generation-fenced-event',
    v_current_generation
  );

  if v_fresh_completion is not true or v_repeated_completion is not true then
    raise exception
      'Current-generation completion or idempotent retry failed: first %, repeated %',
      v_fresh_completion, v_repeated_completion;
  end if;

  -- A second real same-account OAuth save fences a delayed idempotent
  -- response from the previous generation even though the hold is confirmed.
  v_reauthorization := public.save_business_google_calendar_connection(
    v_business_id,
    v_owner_id,
    v_current_generation,
    clock_timestamp(),
    'generation-fenced-calendar',
    'generation-owner@example.test',
    'synthetic-encrypted-refresh-token-reauthorized-again',
    array[
      'openid',
      'email',
      'https://www.googleapis.com/auth/calendar.events',
      'https://www.googleapis.com/auth/calendar.calendarlist.readonly'
    ]
  );
  if v_reauthorization->>'result' is distinct from 'saved'
    or (v_reauthorization->>'generation')::bigint <> v_current_generation + 1 then
    raise exception 'Repeated same-account OAuth save did not advance the generation: %',
      v_reauthorization;
  end if;
  v_current_generation := (v_reauthorization->>'generation')::bigint;

  v_after_reconnect_completion := public.complete_business_calendar_booking(
    v_business_id,
    v_owner_id,
    v_booking_id,
    'febily-generation-fenced-event',
    v_current_generation - 1
  );

  select status into v_first_status
  from public.business_calendar_booking_holds
  where id = v_booking_id
    and business_id = v_business_id;

  if v_after_reconnect_completion is not false
    or v_first_status is distinct from 'confirmed' then
    raise exception
      'An idempotent response from an older connection generation was accepted: result %, hold status %',
      v_after_reconnect_completion, v_first_status;
  end if;

  -- The latest generation remains able to reserve another non-overlapping
  -- appointment on the same currently connected account/calendar.
  v_fresh_reserve := public.reserve_business_calendar_booking(
    v_business_id,
    v_owner_id,
    v_fresh_key,
    v_start + interval '4 hours',
    v_end + interval '4 hours',
    'generation-fenced-calendar',
    'generation-owner@example.test',
    v_current_generation,
    180
  );

  if v_fresh_reserve->>'state' is distinct from 'claimed'
    or nullif(v_fresh_reserve->>'bookingId', '') is null then
    raise exception 'Latest-generation reservation failed: %', v_fresh_reserve;
  end if;

  v_fresh_booking_id := (v_fresh_reserve->>'bookingId')::uuid;

  -- Finish this external-write window before testing a later reauthorization.
  -- The live creating hold must block the OAuth save above; a completed hold
  -- releases that barrier while preserving the booking's durable confirmation.
  v_fresh_completion := public.complete_business_calendar_booking(
    v_business_id,
    v_owner_id,
    v_fresh_booking_id,
    'febily-second-generation-event',
    v_current_generation
  );
  if v_fresh_completion is not true then
    raise exception 'Latest-generation reservation could not complete before reauthorization';
  end if;

  v_reauthorization := public.save_business_google_calendar_connection(
    v_business_id,
    v_owner_id,
    v_current_generation,
    clock_timestamp(),
    'generation-fenced-calendar',
    'generation-owner@example.test',
    'synthetic-encrypted-refresh-token-final',
    array[
      'openid',
      'email',
      'https://www.googleapis.com/auth/calendar.events',
      'https://www.googleapis.com/auth/calendar.calendarlist.readonly'
    ]
  );
  if v_reauthorization->>'result' is distinct from 'saved'
    or (v_reauthorization->>'generation')::bigint <> v_current_generation + 1 then
    raise exception 'Final same-account OAuth save did not advance the generation: %',
      v_reauthorization;
  end if;
  v_generation := (v_reauthorization->>'generation')::bigint;

  if public.complete_business_calendar_booking(
    v_business_id,
    v_owner_id,
    v_fresh_booking_id,
    'febily-second-generation-event',
    v_generation - 1
  ) is not false then
    raise exception 'A reservation made on the previous generation was confirmed after reauthorization';
  end if;

  select status into v_fresh_status
  from public.business_calendar_booking_holds
  where id = v_fresh_booking_id
    and business_id = v_business_id;

  if v_fresh_status is distinct from 'confirmed' then
    raise exception 'Stale completion mutated the confirmed reservation state: %', v_fresh_status;
  end if;
end;
$calendar_booking_generation_test$;

rollback;
