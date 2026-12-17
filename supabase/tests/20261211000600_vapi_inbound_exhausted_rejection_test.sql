-- Febily staging-only verification for inbound calls with less than 10 minutes left.
-- Run in Febily-Staging after migrations 003-005.
-- A synthetic usage row may be inserted to leave exactly 599 seconds, but the
-- entire transaction is rolled back. No real call or provider request is made.

begin;

create temporary table febily_inbound_exhaustion_test (
  phone_count integer,
  subscription_count integer,
  remaining_before_test bigint,
  synthetic_usage_seconds integer,
  reservation_state text,
  reservation_rows integer
);

do $$
declare
  v_phone public.business_vapi_phone_numbers%rowtype;
  v_subscription public.subscriptions%rowtype;
  v_subscription_count integer;
  v_call_id text := 'febily-inbound-exhaustion-' || gen_random_uuid()::text;
  v_usage_seconds bigint;
  v_reserved_seconds bigint;
  v_remaining_seconds bigint;
  v_padding_seconds bigint := 0;
  v_test_started_at timestamptz;
  v_test_ended_at timestamptz;
  v_result jsonb;
  v_reservation_rows integer;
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
    raise exception 'Expected exactly one current active subscription, found %', v_subscription_count;
  end if;

  select *
    into v_subscription
    from public.subscriptions
    where business_id = v_phone.business_id
      and status = 'active'
      and paddle_subscription_id is not null
      and current_period_start <= now()
      and current_period_end > now();

  if v_subscription.price_id is null then
    raise exception 'Current subscription has no Paddle price ID';
  end if;

  select coalesce(sum(duration_seconds), 0)
    into v_usage_seconds
    from public.vapi_call_usage
    where subscription_id = v_subscription.id
      and billing_period_start = v_subscription.current_period_start;

  select coalesce(sum(reserved_seconds), 0)
    into v_reserved_seconds
    from public.vapi_call_reservations
    where subscription_id = v_subscription.id
      and billing_period_start = v_subscription.current_period_start
      and (
        status = 'active'
        or (status = 'reserved' and expires_at > now())
      );

  -- Pass the same current price ID in all three plan slots so the RPC resolves
  -- the test account to the 150-minute Starter allowance deterministically.
  v_remaining_seconds := 150 * 60 - v_usage_seconds - v_reserved_seconds;

  -- If the account already has fewer than 600 seconds available, no padding is
  -- needed. Otherwise add only enough rollback-only usage to leave 599 seconds.
  if v_remaining_seconds >= 600 then
    v_padding_seconds := v_remaining_seconds - 599;
    v_test_started_at := v_subscription.current_period_start + interval '1 second';
    v_test_ended_at := v_test_started_at + make_interval(secs => v_padding_seconds::double precision);

    if v_test_ended_at >= v_subscription.current_period_end then
      raise exception 'Current billing period is too short for the rollback-only exhaustion fixture';
    end if;

    insert into public.vapi_call_usage (
      vapi_call_id,
      business_id,
      subscription_id,
      billing_period_start,
      billing_period_end,
      started_at,
      ended_at,
      duration_seconds,
      provider_cost_usd,
      call_type
    )
    values (
      'febily-exhaustion-padding-' || gen_random_uuid()::text,
      v_phone.business_id,
      v_subscription.id,
      v_subscription.current_period_start,
      v_subscription.current_period_end,
      v_test_started_at,
      v_test_ended_at,
      v_padding_seconds::integer,
      0,
      'rollback-inbound-exhaustion-test'
    );
  end if;

  v_result := public.reserve_vapi_inbound_call_minutes(
    v_phone.vapi_phone_number_id,
    v_phone.phone_number,
    v_call_id,
    v_subscription.price_id,
    v_subscription.price_id,
    v_subscription.price_id
  );

  select count(*)
    into v_reservation_rows
    from public.vapi_call_reservations
    where vapi_call_id = v_call_id;

  if v_result->>'state' <> 'exhausted' or v_reservation_rows <> 0 then
    raise exception
      'Expected exhausted with no reservation row; got result %, reservation rows %',
      v_result,
      v_reservation_rows;
  end if;

  insert into febily_inbound_exhaustion_test values (
    1,
    v_subscription_count,
    v_remaining_seconds,
    v_padding_seconds::integer,
    v_result->>'state',
    v_reservation_rows
  );
end
$$;

select * from febily_inbound_exhaustion_test;

rollback;
