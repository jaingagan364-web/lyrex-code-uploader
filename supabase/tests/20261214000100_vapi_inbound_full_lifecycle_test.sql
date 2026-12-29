-- Febily staging-only end-to-end database lifecycle regression for inbound Vapi calls.
-- Run in Febily-Staging after migrations 20261211000300, 20261211000400,
-- and 20261213000100 have been applied.
-- Uses synthetic call IDs; no Vapi/Paddle API requests are made.
-- Every mutation and synthetic usage row is rolled back at the end.

begin;

create temporary table febily_inbound_full_lifecycle_test (
  released_reservation_state text,
  first_release_succeeded boolean,
  repeated_release_rejected boolean,
  released_reservation_cannot_activate boolean,
  active_reservation_first_activation boolean,
  active_reservation_replay_activation boolean,
  wrong_call_id_activation_rejected boolean,
  active_reservation_not_released boolean,
  first_settlement_state text,
  duplicate_settlement_state text,
  recorded_reservation_not_released boolean,
  usage_row_count integer,
  stored_duration_seconds integer,
  reservation_status_after_settlement text,
  service_role_can_execute boolean,
  authenticated_cannot_execute boolean,
  anon_cannot_execute boolean
);

do $$
declare
  v_phone public.business_vapi_phone_numbers%rowtype;
  v_subscription public.subscriptions%rowtype;
  v_subscription_count integer;
  v_release_call_id text := 'febily-lifecycle-release-' || gen_random_uuid()::text;
  v_call_id text := 'febily-lifecycle-active-' || gen_random_uuid()::text;
  v_release_reservation jsonb;
  v_reservation jsonb;
  v_release_reservation_id uuid;
  v_reservation_id uuid;
  v_first_release boolean;
  v_repeat_release boolean;
  v_released_activation boolean;
  v_first_activation boolean;
  v_replay_activation boolean;
  v_wrong_call_activation boolean;
  v_active_release boolean;
  v_first_settlement jsonb;
  v_duplicate_settlement jsonb;
  v_recorded_release boolean;
  v_released_state text;
  v_active_state text;
  v_recorded_state text;
  v_usage_rows integer;
  v_stored_duration integer;
  v_started_at timestamptz;
  v_ended_at timestamptz;
  v_service_role_can_execute boolean;
  v_authenticated_cannot_execute boolean;
  v_anon_cannot_execute boolean;
begin
  select *
    into v_phone
    from public.business_vapi_phone_numbers
    where phone_number = '+15413200014'
      and status = 'active';

  if not found then
    raise exception 'Active staging Vapi phone mapping +15413200014 was not found';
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
    raise exception 'Current staging subscription has no Paddle price ID';
  end if;

  v_service_role_can_execute :=
    has_function_privilege(
      'service_role',
      'public.reserve_vapi_inbound_call_minutes(text,text,text,text,text,text)',
      'EXECUTE'
    )
    and has_function_privilege(
      'service_role',
      'public.activate_vapi_call_reservation(uuid,text)',
      'EXECUTE'
    )
    and has_function_privilege(
      'service_role',
      'public.release_vapi_inbound_call_reservation(text)',
      'EXECUTE'
    )
    and has_function_privilege(
      'service_role',
      'public.record_vapi_call_usage_and_settle(uuid,text,uuid,uuid,timestamptz,timestamptz,timestamptz,timestamptz,integer,numeric,text)',
      'EXECUTE'
    );

  v_authenticated_cannot_execute :=
    not has_function_privilege(
      'authenticated',
      'public.reserve_vapi_inbound_call_minutes(text,text,text,text,text,text)',
      'EXECUTE'
    )
    and not has_function_privilege(
      'authenticated',
      'public.activate_vapi_call_reservation(uuid,text)',
      'EXECUTE'
    )
    and not has_function_privilege(
      'authenticated',
      'public.release_vapi_inbound_call_reservation(text)',
      'EXECUTE'
    )
    and not has_function_privilege(
      'authenticated',
      'public.record_vapi_call_usage_and_settle(uuid,text,uuid,uuid,timestamptz,timestamptz,timestamptz,timestamptz,integer,numeric,text)',
      'EXECUTE'
    );

  v_anon_cannot_execute :=
    not has_function_privilege(
      'anon',
      'public.reserve_vapi_inbound_call_minutes(text,text,text,text,text,text)',
      'EXECUTE'
    )
    and not has_function_privilege(
      'anon',
      'public.activate_vapi_call_reservation(uuid,text)',
      'EXECUTE'
    )
    and not has_function_privilege(
      'anon',
      'public.release_vapi_inbound_call_reservation(text)',
      'EXECUTE'
    )
    and not has_function_privilege(
      'anon',
      'public.record_vapi_call_usage_and_settle(uuid,text,uuid,uuid,timestamptz,timestamptz,timestamptz,timestamptz,integer,numeric,text)',
      'EXECUTE'
    );

  if not v_service_role_can_execute
    or not v_authenticated_cannot_execute
    or not v_anon_cannot_execute
  then
    raise exception
      'Inbound lifecycle RPC permissions failed: service role %, authenticated blocked %, anon blocked %',
      v_service_role_can_execute,
      v_authenticated_cannot_execute,
      v_anon_cannot_execute;
  end if;

  -- Failed assistant selection must release an unstarted reservation once.
  v_release_reservation := public.reserve_vapi_inbound_call_minutes(
    v_phone.vapi_phone_number_id,
    v_phone.phone_number,
    v_release_call_id,
    v_subscription.price_id,
    v_subscription.price_id,
    v_subscription.price_id
  );

  if v_release_reservation->>'state' <> 'reserved' then
    raise exception 'Could not reserve the release-path fixture: %', v_release_reservation;
  end if;

  v_release_reservation_id := (v_release_reservation->>'reservation_id')::uuid;
  v_first_release := public.release_vapi_inbound_call_reservation(v_release_call_id);
  v_repeat_release := public.release_vapi_inbound_call_reservation(v_release_call_id);
  v_released_activation := public.activate_vapi_call_reservation(
    v_release_reservation_id,
    v_release_call_id
  );

  select status
    into v_released_state
    from public.vapi_call_reservations
    where id = v_release_reservation_id;

  -- A separate call follows the normal assistant.started -> end-of-call-report path.
  v_reservation := public.reserve_vapi_inbound_call_minutes(
    v_phone.vapi_phone_number_id,
    v_phone.phone_number,
    v_call_id,
    v_subscription.price_id,
    v_subscription.price_id,
    v_subscription.price_id
  );

  if v_reservation->>'state' <> 'reserved' then
    raise exception 'Could not reserve the settlement-path fixture: %', v_reservation;
  end if;

  v_reservation_id := (v_reservation->>'reservation_id')::uuid;
  v_first_activation := public.activate_vapi_call_reservation(v_reservation_id, v_call_id);
  v_replay_activation := public.activate_vapi_call_reservation(v_reservation_id, v_call_id);
  v_wrong_call_activation := public.activate_vapi_call_reservation(
    v_reservation_id,
    v_call_id || '-wrong'
  );
  v_active_release := public.release_vapi_inbound_call_reservation(v_call_id);

  select status
    into v_active_state
    from public.vapi_call_reservations
    where id = v_reservation_id;

  v_started_at := greatest(
    v_subscription.current_period_start,
    now() - interval '1 minute'
  );
  v_ended_at := v_started_at + interval '30 seconds';

  if v_ended_at >= v_subscription.current_period_end then
    raise exception 'Current staging billing period is too short for the lifecycle fixture';
  end if;

  v_first_settlement := public.record_vapi_call_usage_and_settle(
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
    'rollback-inbound-full-lifecycle-test'
  );

  v_duplicate_settlement := public.record_vapi_call_usage_and_settle(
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
    'rollback-inbound-full-lifecycle-test'
  );

  v_recorded_release := public.release_vapi_inbound_call_reservation(v_call_id);

  select status
    into v_recorded_state
    from public.vapi_call_reservations
    where id = v_reservation_id;

  select count(*), max(duration_seconds)
    into v_usage_rows, v_stored_duration
    from public.vapi_call_usage
    where vapi_call_id = v_call_id;

  if v_first_release is distinct from true
    or v_repeat_release is distinct from false
    or v_released_activation is distinct from false
    or v_released_state is distinct from 'released'
    or v_first_activation is distinct from true
    or v_replay_activation is distinct from true
    or v_wrong_call_activation is distinct from false
    or v_active_release is distinct from false
    or v_active_state is distinct from 'active'
    or v_first_settlement->>'state' is distinct from 'recorded'
    or v_duplicate_settlement->>'state' is distinct from 'duplicate'
    or v_recorded_release is distinct from false
    or v_recorded_state is distinct from 'recorded'
    or v_usage_rows <> 1
    or v_stored_duration <> 30
  then
    raise exception
      'Inbound full lifecycle failed: release %, repeat %, released activate %, released state %, activate %, activate retry %, wrong call activate %, active release %, active state %, settlement %, duplicate %, recorded release %, recorded state %, usage rows %, duration %',
      v_first_release,
      v_repeat_release,
      v_released_activation,
      v_released_state,
      v_first_activation,
      v_replay_activation,
      v_wrong_call_activation,
      v_active_release,
      v_active_state,
      v_first_settlement,
      v_duplicate_settlement,
      v_recorded_release,
      v_recorded_state,
      v_usage_rows,
      v_stored_duration;
  end if;

  insert into febily_inbound_full_lifecycle_test values (
    v_released_state,
    v_first_release,
    not v_repeat_release,
    not v_released_activation,
    v_first_activation,
    v_replay_activation,
    not v_wrong_call_activation,
    not v_active_release,
    v_first_settlement->>'state',
    v_duplicate_settlement->>'state',
    not v_recorded_release,
    v_usage_rows,
    v_stored_duration,
    v_recorded_state,
    v_service_role_can_execute,
    v_authenticated_cannot_execute,
    v_anon_cannot_execute
  );
end
$$;

select * from febily_inbound_full_lifecycle_test;

rollback;
