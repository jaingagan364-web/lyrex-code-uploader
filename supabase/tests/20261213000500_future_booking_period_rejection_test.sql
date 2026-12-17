-- Febily staging-only test: Calendar booking holds reject future-start billing periods.
-- The application layer already gates Calendar tools; this verifies the database RPC
-- independently. Uses an existing staging subscription and rolls changes back.

begin;

create temporary table febily_future_booking_period_test (
  eligible_subscriptions_before integer,
  future_period_start_rejected boolean,
  reservation_state text,
  matching_booking_holds integer
);

do $$
declare
  v_subscription public.subscriptions%rowtype;
  v_active_count integer;
  v_future_start timestamptz := now() + interval '1 hour';
  v_booking_start timestamptz := date_trunc('minute', now() + interval '10 days');
  v_idempotency_key text := 'febily-future-booking-' || gen_random_uuid()::text;
  v_result jsonb;
  v_matching_holds integer;
begin
  select s.*
    into v_subscription
    from public.subscriptions s
    join public.businesses b
      on b.id = s.business_id
     and b.owner_id = s.user_id
    where s.status = 'active'
      and s.paddle_subscription_id is not null
      and s.current_period_start <= now()
      and s.current_period_end > now() + interval '1 day'
    order by s.updated_at desc
    limit 1
    for update;

  if not found then
    raise exception 'No linked staging Paddle subscription with an active billing period was found';
  end if;

  select count(*)
    into v_active_count
    from public.subscriptions s
    where s.user_id = v_subscription.user_id
      and s.business_id = v_subscription.business_id
      and s.status = 'active'
      and s.paddle_subscription_id is not null
      and s.current_period_start <= now()
      and s.current_period_end > now();

  if v_active_count <> 1 then
    raise exception 'Expected exactly one currently eligible subscription for the test business; found %',
      v_active_count;
  end if;

  -- Move the staging subscription start into the future, preserving its end.
  update public.subscriptions
    set current_period_start = v_future_start
    where id = v_subscription.id;

  v_result := public.reserve_business_calendar_booking(
    v_subscription.business_id,
    v_subscription.user_id,
    v_idempotency_key,
    v_booking_start,
    v_booking_start + interval '30 minutes',
    180
  );

  select count(*)
    into v_matching_holds
    from public.business_calendar_booking_holds
    where business_id = v_subscription.business_id
      and idempotency_key = v_idempotency_key;

  if v_result->>'state' is distinct from 'subscription_not_eligible'
    or v_matching_holds <> 0
  then
    raise exception 'Future-start billing period was not rejected: result %, holds %',
      v_result, v_matching_holds;
  end if;

  insert into febily_future_booking_period_test values (
    v_active_count,
    true,
    v_result->>'state',
    v_matching_holds
  );
end
$$;

select * from febily_future_booking_period_test;

rollback;
