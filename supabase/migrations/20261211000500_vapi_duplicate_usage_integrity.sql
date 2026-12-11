-- Febily: reject conflicting duplicate usage payloads for an existing Vapi call ID.
-- Apply to Preview/staging after migration 20261211000400.
--
-- This follow-up keeps the atomic settlement from migration 004, and also
-- verifies that a duplicate call ID carries the same timestamps, duration,
-- billing-period end, provider cost, and call type as the original report.

create or replace function public.record_vapi_call_usage_and_settle(
  p_reservation_id uuid,
  p_vapi_call_id text,
  p_business_id uuid,
  p_subscription_id uuid,
  p_billing_period_start timestamptz,
  p_billing_period_end timestamptz,
  p_started_at timestamptz,
  p_ended_at timestamptz,
  p_duration_seconds integer,
  p_provider_cost_usd numeric,
  p_call_type text
)
returns jsonb
language plpgsql
security definer
set search_path = pg_catalog, public
as $$
declare
  v_reservation public.vapi_call_reservations%rowtype;
  v_existing_usage public.vapi_call_usage%rowtype;
  v_inserted integer;
  v_updated integer;
  v_duplicate boolean := false;
begin
  if p_vapi_call_id is null
    or length(btrim(p_vapi_call_id)) < 1
    or length(btrim(p_vapi_call_id)) > 200
    or p_business_id is null
    or p_subscription_id is null
    or p_billing_period_start is null
    or p_billing_period_end is null
    or p_billing_period_end <= p_billing_period_start
    or p_started_at is null
    or p_ended_at is null
    or p_started_at < p_billing_period_start
    or p_started_at >= p_billing_period_end
    or p_ended_at < p_started_at
    or p_duration_seconds is null
    or p_duration_seconds < 0
    or p_duration_seconds > 43200
    or p_duration_seconds <> ceil(extract(epoch from (p_ended_at - p_started_at)))::integer
    or (p_provider_cost_usd is not null and p_provider_cost_usd < 0)
  then
    return jsonb_build_object('state', 'invalid_usage');
  end if;

  -- Lock and validate the reservation before writing usage. A browser
  -- reservation may not have a call ID until the authenticated call event
  -- arrives; an inbound-phone reservation is already keyed by call ID.
  if p_reservation_id is not null then
    select *
      into v_reservation
      from public.vapi_call_reservations
      where id = p_reservation_id
      for update;

    if not found
      or v_reservation.business_id <> p_business_id
      or v_reservation.subscription_id <> p_subscription_id
      or v_reservation.billing_period_start <> p_billing_period_start
      or v_reservation.billing_period_end <> p_billing_period_end
      or (v_reservation.vapi_call_id is not null
        and v_reservation.vapi_call_id <> btrim(p_vapi_call_id))
    then
      return jsonb_build_object('state', 'reservation_mismatch');
    end if;

    if v_reservation.status = 'reserved' then
      if v_reservation.expires_at <= now() then
        return jsonb_build_object('state', 'reservation_expired');
      end if;

      update public.vapi_call_reservations
        set vapi_call_id = btrim(p_vapi_call_id),
            status = 'active',
            started_at = coalesce(started_at, p_started_at),
            expires_at = now() + interval '20 minutes',
            updated_at = now()
        where id = p_reservation_id;
    elsif v_reservation.status = 'active' then
      if v_reservation.vapi_call_id <> btrim(p_vapi_call_id) then
        return jsonb_build_object('state', 'reservation_mismatch');
      end if;
    elsif v_reservation.status = 'recorded' then
      if v_reservation.vapi_call_id <> btrim(p_vapi_call_id) then
        return jsonb_build_object('state', 'reservation_mismatch');
      end if;
    else
      return jsonb_build_object('state', 'reservation_not_settleable');
    end if;
  end if;

  -- The call ID primary key makes duplicate end-of-call reports idempotent.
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
    btrim(p_vapi_call_id),
    p_business_id,
    p_subscription_id,
    p_billing_period_start,
    p_billing_period_end,
    p_started_at,
    p_ended_at,
    p_duration_seconds,
    p_provider_cost_usd,
    p_call_type
  )
  on conflict (vapi_call_id) do nothing;

  get diagnostics v_inserted = row_count;
  v_duplicate := v_inserted = 0;

  if v_duplicate then
    select *
      into v_existing_usage
      from public.vapi_call_usage
      where vapi_call_id = btrim(p_vapi_call_id)
      for update;

    if not found
      or v_existing_usage.business_id <> p_business_id
      or v_existing_usage.subscription_id <> p_subscription_id
      or v_existing_usage.billing_period_start <> p_billing_period_start
      or v_existing_usage.billing_period_end <> p_billing_period_end
      or v_existing_usage.started_at <> p_started_at
      or v_existing_usage.ended_at <> p_ended_at
      or v_existing_usage.duration_seconds <> p_duration_seconds
      or v_existing_usage.provider_cost_usd is distinct from round(p_provider_cost_usd, 6)
      or v_existing_usage.call_type is distinct from p_call_type
    then
      -- Raising (rather than returning) rolls back any reservation activation
      -- performed above and leaves the existing ledger row untouched.
      raise exception 'Vapi call ID is already recorded for a different business or billing period';
    end if;
  end if;

  if p_reservation_id is not null then
    update public.vapi_call_reservations
      set status = 'recorded',
          expires_at = now(),
          updated_at = now()
      where id = p_reservation_id
        and vapi_call_id = btrim(p_vapi_call_id)
        and status in ('active', 'recorded');

    get diagnostics v_updated = row_count;
    if v_updated <> 1 then
      raise exception 'Vapi minute reservation could not be settled atomically';
    end if;
  end if;

  return jsonb_build_object(
    'state', case when v_duplicate then 'duplicate' else 'recorded' end,
    'reservation_settled', p_reservation_id is not null
  );
end;
$$;

revoke all on function public.record_vapi_call_usage_and_settle(
  uuid, text, uuid, uuid, timestamptz, timestamptz, timestamptz, timestamptz, integer, numeric, text
) from public, anon, authenticated;

grant execute on function public.record_vapi_call_usage_and_settle(
  uuid, text, uuid, uuid, timestamptz, timestamptz, timestamptz, timestamptz, integer, numeric, text
) to service_role;

comment on function public.record_vapi_call_usage_and_settle(
  uuid, text, uuid, uuid, timestamptz, timestamptz, timestamptz, timestamptz, integer, numeric, text
) is
  'Atomically records one Vapi call by call ID and settles its associated minute reservation. Identical duplicate reports are idempotent; conflicting payloads for an existing call ID are rejected. Reservation and usage changes commit or roll back together. Service-role only.';
