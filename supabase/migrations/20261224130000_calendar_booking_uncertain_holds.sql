-- Febily: preserve Google Calendar bookings whose external create outcome is uncertain.
-- An expired "creating" lease is not proof that Google Calendar did not commit
-- the event. Promote it to a durable overlap lock and require exact event
-- reconciliation before it can be confirmed or manually resolved.

alter table public.business_calendar_booking_holds
  drop constraint if exists business_calendar_booking_holds_status_check;

alter table public.business_calendar_booking_holds
  add constraint business_calendar_booking_holds_status_check
  check (status in ('creating', 'uncertain', 'confirmed'));

alter table public.business_calendar_booking_holds
  drop constraint if exists business_calendar_booking_holds_no_overlap;

alter table public.business_calendar_booking_holds
  add constraint business_calendar_booking_holds_no_overlap
  exclude using gist (
    business_id with =,
    tstzrange(starts_at, ends_at, '[)') with &&
  )
  where (status in ('creating', 'uncertain', 'confirmed'));

create or replace function public.mark_business_calendar_booking_uncertain(
  p_business_id uuid,
  p_booking_id uuid
)
returns boolean
language plpgsql
security definer
set search_path = pg_catalog, public, pg_temp
as $$
declare
  v_updated integer;
begin
  if p_business_id is null or p_booking_id is null then
    return false;
  end if;

  update public.business_calendar_booking_holds
    set status = 'uncertain',
        lease_expires_at = null,
        updated_at = now()
    where id = p_booking_id
      and business_id = p_business_id
      and status = 'creating';

  get diagnostics v_updated = row_count;
  if v_updated = 1 then return true; end if;

  return exists (
    select 1 from public.business_calendar_booking_holds h
    where h.id = p_booking_id
      and h.business_id = p_business_id
      and h.status = 'uncertain'
  );
end;
$$;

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
set search_path = pg_catalog, public, pg_temp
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

  -- Lease expiry means the request stopped reporting progress, not that the
  -- external Calendar write failed. Keep its interval in the exclusion index.
  update public.business_calendar_booking_holds
    set status = 'uncertain',
        lease_expires_at = null,
        updated_at = now()
    where status = 'creating'
      and (lease_expires_at is null or lease_expires_at <= now());

  select * into v_existing
  from public.business_calendar_booking_holds
  where business_id = p_business_id
    and idempotency_key = p_idempotency_key
  for update;

  if found then
    if v_existing.starts_at <> p_starts_at or v_existing.ends_at <> p_ends_at then
      return jsonb_build_object('state', 'idempotency_conflict', 'bookingId', v_existing.id);
    end if;

    if v_existing.status = 'confirmed' then
      return jsonb_build_object('state', 'already_booked', 'bookingId', v_existing.id);
    end if;

    if v_existing.status = 'uncertain' then
      return jsonb_build_object('state', 'reconciliation_required', 'bookingId', v_existing.id);
    end if;

    if v_existing.status = 'creating' then
      return jsonb_build_object('state', 'in_progress', 'bookingId', v_existing.id);
    end if;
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
      if found and v_existing.status = 'uncertain' then
        return jsonb_build_object('state', 'reconciliation_required', 'bookingId', v_existing.id);
      end if;
      return jsonb_build_object('state', 'in_progress');
  end;

  return jsonb_build_object('state', 'claimed', 'bookingId', v_booking_id);
end;
$$;

create or replace function public.complete_business_calendar_booking(
  p_business_id uuid,
  p_owner_id uuid,
  p_booking_id uuid,
  p_google_event_id text
)
returns boolean
language plpgsql
security definer
set search_path = pg_catalog, public, pg_temp
as $$
declare
  v_updated integer;
begin
  if p_google_event_id is null
    or length(btrim(p_google_event_id)) < 1
    or length(btrim(p_google_event_id)) > 1024
  then
    return false;
  end if;
  if not exists (
    select 1 from public.businesses b
    where b.id = p_business_id and b.owner_id = p_owner_id
  ) then
    return false;
  end if;

  -- The caller reaches this RPC only after reading and verifying the exact
  -- deterministic Google event, so an expired or uncertain hold can safely
  -- transition to confirmed without reopening the interval to another caller.
  update public.business_calendar_booking_holds
  set status = 'confirmed',
      google_event_id = btrim(p_google_event_id),
      lease_expires_at = null,
      updated_at = now()
  where id = p_booking_id
    and business_id = p_business_id
    and status in ('creating', 'uncertain');

  get diagnostics v_updated = row_count;
  if v_updated = 1 then return true; end if;

  return exists (
    select 1 from public.business_calendar_booking_holds h
    where h.id = p_booking_id
      and h.business_id = p_business_id
      and h.status = 'confirmed'
      and h.google_event_id = btrim(p_google_event_id)
  );
end;
$$;

revoke all on function public.mark_business_calendar_booking_uncertain(uuid, uuid)
  from public, anon, authenticated;
grant execute on function public.mark_business_calendar_booking_uncertain(uuid, uuid)
  to service_role;

revoke all on function public.reserve_business_calendar_booking(
  uuid, uuid, text, timestamptz, timestamptz, integer
) from public, anon, authenticated;
grant execute on function public.reserve_business_calendar_booking(
  uuid, uuid, text, timestamptz, timestamptz, integer
) to service_role;

revoke all on function public.complete_business_calendar_booking(uuid, uuid, uuid, text)
  from public, anon, authenticated;
grant execute on function public.complete_business_calendar_booking(uuid, uuid, uuid, text)
  to service_role;

comment on function public.reserve_business_calendar_booking(
  uuid, uuid, text, timestamptz, timestamptz, integer
) is
  'Creates an idempotent, non-overlapping booking hold only with exactly one eligible current subscription. Expired creating leases become durable uncertain holds and are never automatically deleted; exact Google event reconciliation is required before completion. Service-role only.';

comment on function public.mark_business_calendar_booking_uncertain(uuid, uuid) is
  'Promotes a Calendar booking hold to a durable overlap lock when the Google Calendar create outcome cannot be verified. Service-role only.';

comment on table public.business_calendar_booking_holds is
  'Server-only idempotency and exclusion locks for Febily Google Calendar bookings. Creating leases that expire or ambiguous external create outcomes become durable uncertain holds until exact event reconciliation or owner resolution.';
