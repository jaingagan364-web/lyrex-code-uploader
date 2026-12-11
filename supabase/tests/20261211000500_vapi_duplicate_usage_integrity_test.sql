-- Febily staging-only verification for migration 20261211000500.
-- Run in the Febily-Staging Supabase SQL Editor after migration 005.
-- Every inserted row is rolled back. No real call or provider request is made.

begin;

create temporary table febily_duplicate_integrity_test (
  first_state text,
  duplicate_state text,
  conflicting_report_rejected boolean,
  usage_rows integer,
  stored_duration_seconds integer,
  stored_ended_at timestamptz,
  reservation_status text
);

do $$
declare
  v_phone public.business_vapi_phone_numbers%rowtype;
  v_subscription public.subscriptions%rowtype;
  v_subscription_count integer;
  v_call_id text := 'febily-duplicate-integrity-' || gen_random_uuid()::text;
  v_reservation jsonb;
  v_reservation_id uuid;
  v_started_at timestamptz;
  v_ended_at timestamptz;
  v_first jsonb;
  v_duplicate jsonb;
  v_conflicting jsonb;
  v_conflicting_report_rejected boolean := false;
  v_usage_rows integer;
  v_stored_duration integer;
  v_stored_ended_at timestamptz;
  v_reservation_status text;
begin
  select *
    into v_phone
    from public.business_vapi_phone_numbers
    where phone_number = '+15413200014'
      and status = 'active';

  if not found then
    raise exception 'Active staging phone mapping +15413200014 was not found';
  end if;

  select count(*)
    into v_subscription_count
    from public.subscriptions
    where business_id = v_phone.business_id
      and status = 'active'
      and paddle_subscription_id is not null
      and current_period_start <= now()
      and current_period_end > now();

  if v_subscription_count <> 1 then
    raise exception 'Expected exactly one active subscription, found %', v_subscription_count;
  end if;

  select *
    into v_subscription
    from public.subscriptions
    where business_id = v_phone.business_id
      and status = 'active'
      and paddle_subscription_id is not null
      and current_period_start <= now()
      and current_period_end > now();

  v_reservation := public.reserve_vapi_inbound_call_minutes(
    v_phone.vapi_phone_number_id,
    v_phone.phone_number,
    v_call_id,
    v_subscription.price_id,
    v_subscription.price_id,
    v_subscription.price_id
  );

  if v_reservation->>'state' <> 'reserved' then
    raise exception 'Could not create temporary reservation: %', v_reservation;
  end if;

  v_reservation_id := (v_reservation->>'reservation_id')::uuid;
  v_started_at := greatest(
    v_subscription.current_period_start,
    now() - interval '1 minute'
  );
  v_ended_at := v_started_at + interval '30 seconds';

  v_first := public.record_vapi_call_usage_and_settle(
    v_reservation_id,
    v_call_id,
    v_phone.business_id,
    v_subscription.id,
    v_subscription.current_period_start,
    v_subscription.current_period_end,
    v_started_at,
    v_ended_at,
    30,
    0::numeric,
    'rollback-duplicate-integrity-test'
  );

  v_duplicate := public.record_vapi_call_usage_and_settle(
    v_reservation_id,
    v_call_id,
    v_phone.business_id,
    v_subscription.id,
    v_subscription.current_period_start,
    v_subscription.current_period_end,
    v_started_at,
    v_ended_at,
    30,
    0::numeric,
    'rollback-duplicate-integrity-test'
  );

  -- A retry reusing the same call ID but changing the duration/end timestamp
  -- must raise an exception. Catch it inside a subtransaction so this test can
  -- inspect the original row and reservation before the outer ROLLBACK.
  begin
    v_conflicting := public.record_vapi_call_usage_and_settle(
      v_reservation_id,
      v_call_id,
      v_phone.business_id,
      v_subscription.id,
      v_subscription.current_period_start,
      v_subscription.current_period_end,
      v_started_at,
      v_ended_at + interval '1 second',
      31,
      0::numeric,
      'rollback-duplicate-integrity-test'
    );
  exception
    when others then
      v_conflicting_report_rejected := true;
  end;

  select count(*), max(duration_seconds), max(ended_at)
    into v_usage_rows, v_stored_duration, v_stored_ended_at
    from public.vapi_call_usage
    where vapi_call_id = v_call_id;

  select status
    into v_reservation_status
    from public.vapi_call_reservations
    where id = v_reservation_id;

  if v_first->>'state' <> 'recorded'
    or v_duplicate->>'state' <> 'duplicate'
    or not v_conflicting_report_rejected
    or v_usage_rows <> 1
    or v_stored_duration <> 30
    or v_stored_ended_at <> v_ended_at
    or v_reservation_status <> 'recorded'
  then
    raise exception
      'Duplicate-integrity test failed. First %, duplicate %, conflict rejected %, rows %, duration %, end %, reservation %',
      v_first,
      v_duplicate,
      v_conflicting_report_rejected,
      v_usage_rows,
      v_stored_duration,
      v_stored_ended_at,
      v_reservation_status;
  end if;

  insert into febily_duplicate_integrity_test values (
    v_first->>'state',
    v_duplicate->>'state',
    v_conflicting_report_rejected,
    v_usage_rows,
    v_stored_duration,
    v_stored_ended_at,
    v_reservation_status
  );
end
$$;

select * from febily_duplicate_integrity_test;

rollback;
