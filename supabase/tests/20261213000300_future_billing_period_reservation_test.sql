-- Febily staging-only test: browser and inbound reservations reject future-start billing periods.
-- Synthetic subscription change and any fixture records are rolled back.
-- Run after migration 20261213000300_require_current_billing_period_start.sql.

begin;

create temporary table febily_future_period_reservation_test (
  browser_state text,
  inbound_state text,
  reservation_rows_before integer,
  reservation_rows_after integer,
  inbound_rows integer
);

do $$
declare
  v_phone public.business_vapi_phone_numbers%rowtype;
  v_subscription public.subscriptions%rowtype;
  v_future_start timestamptz := now() + interval '1 hour';
  v_call_id text := 'febily-future-period-' || gen_random_uuid()::text;
  v_browser_result jsonb;
  v_inbound_result jsonb;
  v_rows_before integer;
  v_rows_after integer;
  v_inbound_rows integer;
begin
  select p.*
    into v_phone
    from public.business_vapi_phone_numbers p
    join public.businesses b on b.id = p.business_id
    where p.status = 'active'
      and b.vapi_provisioning_status = 'provisioned'
    order by p.updated_at desc
    limit 1;

  if not found then
    raise exception 'No active staging Vapi phone mapping with a provisioned assistant was found';
  end if;

  select s.*
    into v_subscription
    from public.subscriptions s
    where s.business_id = v_phone.business_id
      and s.user_id = (select owner_id from public.businesses where id = v_phone.business_id)
      and s.status = 'active'
      and s.paddle_subscription_id is not null
      and s.current_period_start <= now()
      and s.current_period_end > v_future_start + interval '1 hour'
    order by s.updated_at desc
    limit 1
    for update;

  if not found then
    raise exception 'No active staging subscription with enough remaining period for the future-start test was found';
  end if;

  select count(*)
    into v_rows_before
    from public.vapi_call_reservations
    where subscription_id = v_subscription.id;

  update public.subscriptions
    set current_period_start = v_future_start
    where id = v_subscription.id;

  v_browser_result := public.reserve_vapi_call_minutes(
    v_subscription.id,
    v_phone.business_id,
    v_future_start,
    v_subscription.current_period_end,
    150
  );

  v_inbound_result := public.reserve_vapi_inbound_call_minutes(
    v_phone.vapi_phone_number_id,
    v_phone.phone_number,
    v_call_id,
    v_subscription.price_id,
    v_subscription.price_id,
    v_subscription.price_id
  );

  select count(*)
    into v_rows_after
    from public.vapi_call_reservations
    where subscription_id = v_subscription.id;

  select count(*)
    into v_inbound_rows
    from public.vapi_call_reservations
    where vapi_call_id = v_call_id;

  if v_browser_result->>'state' is distinct from 'subscription_changed'
    or v_inbound_result->>'state' is distinct from 'subscription_unavailable'
    or v_rows_after <> v_rows_before
    or v_inbound_rows <> 0
  then
    raise exception
      'Future period was not rejected: browser %, inbound %, reservation rows % -> %, inbound rows %',
      v_browser_result,
      v_inbound_result,
      v_rows_before,
      v_rows_after,
      v_inbound_rows;
  end if;

  insert into febily_future_period_reservation_test values (
    v_browser_result->>'state',
    v_inbound_result->>'state',
    v_rows_before,
    v_rows_after,
    v_inbound_rows
  );
end
$$;

select * from febily_future_period_reservation_test;

rollback;
