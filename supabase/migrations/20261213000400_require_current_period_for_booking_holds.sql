-- Febily: enforce an already-started Paddle billing period at the database booking gate.
-- Application routes already validate current_period_start, but this service-role RPC
-- is the final transactional boundary and must fail closed independently.

create or replace function public.reserve_business_calendar_booking(
  p_business_id uuid,
  p_owner_id uuid,
  p_idempotency_key text,
  p_starts_at timestamptz,
  p_ends_at timestamptz,
  p_lease_seconds integer default 180
)
returns jsonb
language plpgsql
security definer
set search_path = pg_catalog, public
as $$
declare
  v_subscription_count integer;
  v_existing public.business_calendar_booking_holds%rowtype;
  v_booking_id uuid;
begin
  if p_business_id is null
    or p_owner_id is null
    or p_idempotency_key is null
    or length(p_idempotency_key) < 16
    or length(p_idempotency_key) > 128
    or p_starts_at is null
    or p_ends_at is null
    or p_ends_at <= p_starts_at
    or p_starts_at <= now()
    or p_starts_at > now() + interval '120 days'
  then
    return jsonb_build_object('state', 'invalid_request');
  end if;

  if not exists (
    select 1 from public.businesses b
    where b.id = p_business_id and b.owner_id = p_owner_id
  ) then
    return jsonb_build_object('state', 'business_not_owned');
  end if;

  -- Do not accept an active subscription whose renewal period starts in the
  -- future. Null period starts also fail closed.
  select count(*) into v_subscription_count
  from public.subscriptions s
  where s.user_id = p_owner_id
    and s.business_id = p_business_id
    and s.status = 'active'
    and s.paddle_subscription_id is not null
    and s.current_period_start <= now()
    and s.current_period_end > now();

  if v_subscription_count <> 1 then
    return jsonb_build_object('state', 'subscription_not_eligible');
  end if;

  delete from public.business_calendar_booking_holds
  where status = 'creating'
    and lease_expires_at <= now();

  select * into v_existing
  from public.business_calendar_booking_holds
  where business_id = p_business_id
    and idempotency_key = p_idempotency_key;

  if found then
    if v_existing.status = 'confirmed' then
      return jsonb_build_object('state', 'already_booked', 'bookingId', v_existing.id);
    end if;
    if v_existing.lease_expires_at > now() then
      return jsonb_build_object('state', 'in_progress', 'bookingId', v_existing.id);
    end if;
    delete from public.business_calendar_booking_holds
    where id = v_existing.id and status = 'creating';
  end if;

  begin
    insert into public.business_calendar_booking_holds (
      business_id, idempotency_key, starts_at, ends_at, status, lease_expires_at
    ) values (
      p_business_id,
      p_idempotency_key,
      p_starts_at,
      p_ends_at,
      'creating',
      now() + make_interval(secs => greatest(30, least(coalesce(p_lease_seconds, 180), 300)))
    )
    returning id into v_booking_id;
  exception
    when exclusion_violation then
      return jsonb_build_object('state', 'time_conflict');
    when unique_violation then
      select * into v_existing
      from public.business_calendar_booking_holds
      where business_id = p_business_id and idempotency_key = p_idempotency_key;
      if found and v_existing.status = 'confirmed' then
        return jsonb_build_object('state', 'already_booked', 'bookingId', v_existing.id);
      end if;
      return jsonb_build_object('state', 'in_progress');
  end;

  return jsonb_build_object('state', 'claimed', 'bookingId', v_booking_id);
end;
$$;

revoke all on function public.reserve_business_calendar_booking(
  uuid, uuid, text, timestamptz, timestamptz, integer
) from public, anon, authenticated;

grant execute on function public.reserve_business_calendar_booking(
  uuid, uuid, text, timestamptz, timestamptz, integer
) to service_role;

comment on function public.reserve_business_calendar_booking(
  uuid, uuid, text, timestamptz, timestamptz, integer
) is
  'Creates an idempotent, non-overlapping calendar booking hold only when exactly one active Paddle subscription has an already-started, unexpired billing period. Service-role only.';
