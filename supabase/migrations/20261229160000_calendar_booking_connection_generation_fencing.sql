-- Fence Calendar booking reservations and confirmations to the exact
-- Google Calendar connection generation captured before the provider request.
--
-- OAuth disconnect/reconnect, same-account reauthorization and Calendar
-- selection all advance this generation. The existing uncertain-hold release
-- already enforces it; these RPCs must enforce the same fence so a stale
-- request cannot reserve or confirm against an apparently identical account /
-- calendar pair after the connection has been replaced.

do $preflight$
begin
  if current_user <> 'postgres' then
    raise exception 'Run Calendar booking generation fencing as postgres';
  end if;

  if to_regclass('public.businesses') is null
    or to_regclass('public.business_calendar_connections') is null
    or to_regclass('public.business_calendar_connection_generations') is null
    or to_regclass('public.business_calendar_booking_holds') is null
    or to_regclass('public.subscriptions') is null
    or to_regprocedure(
      'public.reserve_business_calendar_booking(uuid,uuid,text,timestamptz,timestamptz,text,text,integer)'
    ) is null
    or to_regprocedure(
      'public.complete_business_calendar_booking(uuid,uuid,uuid,text)'
    ) is null then
    raise exception 'Required Calendar booking objects or predecessor RPC signatures are missing';
  end if;
end;
$preflight$;

drop function public.reserve_business_calendar_booking(
  uuid, uuid, text, timestamptz, timestamptz, text, text, integer
);

create function public.reserve_business_calendar_booking(
  p_business_id uuid,
  p_owner_id uuid,
  p_idempotency_key text,
  p_starts_at timestamptz,
  p_ends_at timestamptz,
  p_google_calendar_id text,
  p_google_calendar_account_email text,
  p_expected_connection_generation bigint,
  p_lease_seconds integer default 180
)
returns jsonb
language plpgsql
security definer
set search_path = pg_catalog, public, pg_temp
as $reserve_calendar_booking$
declare
  v_subscription_count integer;
  v_existing public.business_calendar_booking_holds%rowtype;
  v_booking_id uuid;
  v_current_generation bigint;
begin
  if p_business_id is null
    or p_owner_id is null
    or p_idempotency_key is null
    or length(p_idempotency_key) < 16
    or length(p_idempotency_key) > 128
    or p_starts_at is null
    or p_ends_at is null
    or p_ends_at <= p_starts_at
    or p_google_calendar_id is null
    or length(btrim(p_google_calendar_id)) not between 1 and 1024
    or p_google_calendar_account_email is null
    or p_google_calendar_account_email <> lower(btrim(p_google_calendar_account_email))
    or p_google_calendar_account_email !~ '^[^@[:space:]]+@[^@[:space:]]+\.[^@[:space:]]+$'
    or p_expected_connection_generation is null
    or p_expected_connection_generation < 0
    or p_starts_at <= now()
    or p_starts_at > now() + interval '120 days'
  then
    return jsonb_build_object('state', 'invalid_request');
  end if;

  -- Use the same lock order as OAuth save/disconnect and Calendar selection:
  -- business -> connection generation -> connection -> booking hold.
  perform 1
  from public.businesses b
  where b.id = p_business_id
    and b.owner_id = p_owner_id
  for share;

  if not found then
    return jsonb_build_object('state', 'business_not_owned');
  end if;

  insert into public.business_calendar_connection_generations (business_id, generation)
  values (p_business_id, 0)
  on conflict (business_id) do nothing;

  select g.generation into v_current_generation
  from public.business_calendar_connection_generations g
  where g.business_id = p_business_id
  for share;

  if not found
    or v_current_generation is distinct from p_expected_connection_generation then
    return jsonb_build_object('state', 'calendar_connection_changed');
  end if;

  perform 1
  from public.business_calendar_connections c
  where c.business_id = p_business_id
    and c.connection_status = 'connected'
    and c.calendar_id = btrim(p_google_calendar_id)
    and lower(btrim(coalesce(c.account_email, ''))) = p_google_calendar_account_email
  for share;

  if not found then
    return jsonb_build_object('state', 'calendar_connection_changed');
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
    if v_existing.google_calendar_id is distinct from btrim(p_google_calendar_id)
      or v_existing.google_calendar_account_email is distinct from p_google_calendar_account_email
    then
      return jsonb_build_object('state', 'calendar_identity_changed', 'bookingId', v_existing.id);
    end if;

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
      business_id, idempotency_key, starts_at, ends_at, status, lease_expires_at,
      google_calendar_id, google_calendar_account_email
    ) values (
      p_business_id,
      p_idempotency_key,
      p_starts_at,
      p_ends_at,
      'creating',
      now() + make_interval(secs => greatest(30, least(coalesce(p_lease_seconds, 180), 300))),
      btrim(p_google_calendar_id),
      p_google_calendar_account_email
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
$reserve_calendar_booking$;

revoke all on function public.reserve_business_calendar_booking(
  uuid, uuid, text, timestamptz, timestamptz, text, text, bigint, integer
) from public, anon, authenticated, service_role;
grant execute on function public.reserve_business_calendar_booking(
  uuid, uuid, text, timestamptz, timestamptz, text, text, bigint, integer
) to service_role;

comment on function public.reserve_business_calendar_booking(
  uuid, uuid, text, timestamptz, timestamptz, text, text, bigint, integer
) is
  'Creates an idempotent, non-overlapping Calendar booking hold only for the exact persistent Google connection generation, account and calendar read by the caller. Locks business, generation and connection in OAuth lock order so stale requests cannot reserve after disconnect/reconnect or Calendar selection. Expired creating leases remain uncertain until exact reconciliation. Service-role only.';

drop function public.complete_business_calendar_booking(uuid, uuid, uuid, text);

create function public.complete_business_calendar_booking(
  p_business_id uuid,
  p_owner_id uuid,
  p_booking_id uuid,
  p_google_event_id text,
  p_expected_connection_generation bigint
)
returns boolean
language plpgsql
security definer
set search_path = pg_catalog, public, pg_temp
as $complete_calendar_booking$
declare
  v_current_generation bigint;
  v_calendar_id text;
  v_account_email text;
  v_updated integer;
begin
  if p_business_id is null
    or p_owner_id is null
    or p_booking_id is null
    or p_google_event_id is null
    or length(btrim(p_google_event_id)) < 1
    or length(btrim(p_google_event_id)) > 1024
    or p_expected_connection_generation is null
    or p_expected_connection_generation < 0 then
    return false;
  end if;

  -- Serialize completion against disconnect, reconnect, same-account
  -- reauthorization and Calendar selection using the common lock order.
  perform 1
  from public.businesses b
  where b.id = p_business_id
    and b.owner_id = p_owner_id
  for share;

  if not found then
    return false;
  end if;

  select g.generation into v_current_generation
  from public.business_calendar_connection_generations g
  where g.business_id = p_business_id
  for share;

  if not found
    or v_current_generation is distinct from p_expected_connection_generation then
    return false;
  end if;

  select h.google_calendar_id, h.google_calendar_account_email
    into v_calendar_id, v_account_email
  from public.business_calendar_booking_holds h
  where h.id = p_booking_id
    and h.business_id = p_business_id;

  if not found or v_calendar_id is null or v_account_email is null then
    return false;
  end if;

  perform 1
  from public.business_calendar_connections c
  where c.business_id = p_business_id
    and c.connection_status = 'connected'
    and c.calendar_id = v_calendar_id
    and lower(btrim(coalesce(c.account_email, ''))) = v_account_email
  for share;

  if not found then
    return false;
  end if;

  update public.business_calendar_booking_holds h
  set status = 'confirmed',
      google_event_id = btrim(p_google_event_id),
      lease_expires_at = null,
      updated_at = now()
  where h.id = p_booking_id
    and h.business_id = p_business_id
    and h.google_calendar_id = v_calendar_id
    and h.google_calendar_account_email = v_account_email
    and h.status in ('creating', 'uncertain');

  get diagnostics v_updated = row_count;
  if v_updated = 1 then return true; end if;

  return exists (
    select 1
    from public.business_calendar_booking_holds h
    where h.id = p_booking_id
      and h.business_id = p_business_id
      and h.status = 'confirmed'
      and h.google_event_id = btrim(p_google_event_id)
      and h.google_calendar_id = v_calendar_id
      and h.google_calendar_account_email = v_account_email
  );
end;
$complete_calendar_booking$;

revoke all on function public.complete_business_calendar_booking(
  uuid, uuid, uuid, text, bigint
) from public, anon, authenticated, service_role;
grant execute on function public.complete_business_calendar_booking(
  uuid, uuid, uuid, text, bigint
) to service_role;

comment on function public.complete_business_calendar_booking(
  uuid, uuid, uuid, text, bigint
) is
  'Confirms a verified Google Calendar event only when the exact persistent connection generation remains current and the same connected account/calendar identity is still selected. Locks business, generation, connection and hold in OAuth lock order. Service-role only.';

do $postflight$
begin
  if to_regprocedure(
      'public.reserve_business_calendar_booking(uuid,uuid,text,timestamptz,timestamptz,text,text,bigint,integer)'
    ) is null
    or to_regprocedure(
      'public.complete_business_calendar_booking(uuid,uuid,uuid,text,bigint)'
    ) is null
    or to_regprocedure(
      'public.reserve_business_calendar_booking(uuid,uuid,text,timestamptz,timestamptz,text,text,integer)'
    ) is not null
    or to_regprocedure(
      'public.complete_business_calendar_booking(uuid,uuid,uuid,text)'
    ) is not null then
    raise exception 'Calendar booking generation-fenced RPC signatures failed postflight';
  end if;
end;
$postflight$;
