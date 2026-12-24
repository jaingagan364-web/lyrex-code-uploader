-- Febily: owner-scoped release of an uncertain Calendar hold after provider verification.
-- The application route must first verify the selected Calendar is writable and
-- Google returns 404 for the exact deterministic event ID. The RPC independently
-- enforces business ownership, exact idempotency key, and uncertain-only deletion.

create or replace function public.list_business_uncertain_calendar_bookings(
  p_business_id uuid,
  p_owner_id uuid
)
returns table (
  id uuid,
  customer_name text,
  starts_at timestamptz,
  ends_at timestamptz
)
language plpgsql
security definer
set search_path = pg_catalog, public, pg_temp
as $$
begin
  if p_business_id is null or p_owner_id is null
    or not exists (
      select 1 from public.businesses b
      where b.id = p_business_id and b.owner_id = p_owner_id
    )
  then
    return;
  end if;

  -- A lease expiry means the previous request stopped reporting progress,
  -- not that the Calendar provider rejected the external write.
  update public.business_calendar_booking_holds h
    set status = 'uncertain',
        lease_expires_at = null,
        updated_at = now()
    where h.business_id = p_business_id
      and h.status = 'creating'
      and (h.lease_expires_at is null or h.lease_expires_at <= now());

  return query
    select h.id, h.customer_name, h.starts_at, h.ends_at
    from public.business_calendar_booking_holds h
    where h.business_id = p_business_id
      and h.status = 'uncertain'
    order by h.starts_at asc
    limit 20;
end;
$$;

revoke all on function public.list_business_uncertain_calendar_bookings(uuid, uuid)
  from public, anon, authenticated;
grant execute on function public.list_business_uncertain_calendar_bookings(uuid, uuid)
  to service_role;

comment on function public.list_business_uncertain_calendar_bookings(uuid, uuid) is
  'Lists an owner business''s uncertain Calendar holds and promotes any expired creating leases to uncertain first. Service-role only.';

-- Calendar selection advances the same persistent fence used by OAuth
-- disconnect/reconnect. Lock order matches the OAuth save/disconnect RPCs:
-- business -> generation -> connection.
create or replace function public.select_business_google_calendar_calendar(
  p_business_id uuid,
  p_owner_id uuid,
  p_expected_generation bigint,
  p_calendar_id text
)
returns jsonb
language plpgsql
security definer
set search_path = pg_catalog, public, pg_temp
as $select_calendar$
declare
  v_generation bigint;
  v_current_calendar_id text;
begin
  if p_business_id is null
    or p_owner_id is null
    or p_expected_generation is null
    or p_expected_generation < 0
    or nullif(btrim(coalesce(p_calendar_id, '')), '') is null
    or length(p_calendar_id) > 1024
  then
    return jsonb_build_object('result', 'invalid_request');
  end if;

  perform 1
  from public.businesses b
  where b.id = p_business_id
    and b.owner_id = p_owner_id
  for share;
  if not found then
    return jsonb_build_object('result', 'business_ownership_check_failed');
  end if;

  insert into public.business_calendar_connection_generations (business_id, generation)
  values (p_business_id, 0)
  on conflict (business_id) do nothing;

  select g.generation into v_generation
  from public.business_calendar_connection_generations g
  where g.business_id = p_business_id
  for update;

  if v_generation is distinct from p_expected_generation then
    return jsonb_build_object(
      'result', 'connection_attempt_superseded',
      'generation', v_generation
    );
  end if;

  select c.calendar_id into v_current_calendar_id
  from public.business_calendar_connections c
  where c.business_id = p_business_id
    and c.connection_status = 'connected'
  for update;
  if not found then
    return jsonb_build_object('result', 'not_connected');
  end if;

  if v_current_calendar_id is distinct from p_calendar_id then
    begin
      update public.business_calendar_connections c
      set calendar_id = p_calendar_id,
          updated_at = clock_timestamp()
      where c.business_id = p_business_id
        and c.connection_status = 'connected';

      if not found then
        return jsonb_build_object('result', 'not_connected');
      end if;

      update public.business_calendar_connection_generations g
      set generation = g.generation + 1,
          updated_at = clock_timestamp()
      where g.business_id = p_business_id
      returning g.generation into v_generation;
    exception
      when unique_violation then
        return jsonb_build_object('result', 'calendar_already_assigned');
    end;
  end if;

  return jsonb_build_object('result', 'selected', 'generation', v_generation);
end;
$select_calendar$;

revoke all on function public.select_business_google_calendar_calendar(uuid, uuid, bigint, text)
  from public, anon, authenticated;
grant execute on function public.select_business_google_calendar_calendar(uuid, uuid, bigint, text)
  to service_role;

comment on function public.select_business_google_calendar_calendar(uuid, uuid, bigint, text) is
  'Selects a verified writable Calendar only for the owner and exact expected persistent connection generation. Advances the generation atomically when the selected calendar changes. Service-role only.';

drop function if exists public.release_business_calendar_booking_uncertain(uuid, uuid, uuid, text);

create function public.release_business_calendar_booking_uncertain(
  p_business_id uuid,
  p_owner_id uuid,
  p_booking_id uuid,
  p_idempotency_key text,
  p_expected_connection_generation bigint
)
returns boolean
language plpgsql
security definer
set search_path = pg_catalog, public, pg_temp
as $$
declare
  v_deleted integer;
  v_current_generation bigint;
begin
  if p_business_id is null
    or p_owner_id is null
    or p_booking_id is null
    or p_idempotency_key is null
    or length(p_idempotency_key) <> 64
    or p_idempotency_key !~ '^[0-9a-f]{64}$'
    or p_expected_connection_generation is null
    or p_expected_connection_generation < 0
  then
    return false;
  end if;

  -- Serialize with disconnect/reconnect using the persistent connection generation.
  -- Keep the same lock order as OAuth disconnect and calendar selection.
  -- The generation lock prevents a disconnect/reconnect or calendar switch
  -- from crossing the provider lookup and this release decision.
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
  if not found or v_current_generation is distinct from p_expected_connection_generation then
    return false;
  end if;

  perform 1
    from public.business_calendar_connections c
    where c.business_id = p_business_id
      and c.connection_status = 'connected'
      and c.calendar_id = (
        select h.google_calendar_id
        from public.business_calendar_booking_holds h
        where h.id = p_booking_id
          and h.business_id = p_business_id
          and h.idempotency_key = p_idempotency_key
      )
      and lower(btrim(coalesce(c.account_email, ''))) = (
        select h.google_calendar_account_email
        from public.business_calendar_booking_holds h
        where h.id = p_booking_id
          and h.business_id = p_business_id
          and h.idempotency_key = p_idempotency_key
      )
    for share;
  if not found then
    return false;
  end if;

  delete from public.business_calendar_booking_holds h
  using public.businesses b,
        public.business_calendar_connections c,
        public.business_calendar_connection_generations g
  where h.id = p_booking_id
    and h.business_id = p_business_id
    and h.idempotency_key = p_idempotency_key
    and h.status = 'uncertain'
    and h.updated_at <= now() - interval '2 minutes'
    and h.google_calendar_id is not null
    and h.google_calendar_account_email is not null
    and b.id = p_business_id
    and b.owner_id = p_owner_id
    and c.business_id = b.id
    and c.connection_status = 'connected'
    and c.calendar_id = h.google_calendar_id
    and lower(btrim(coalesce(c.account_email, ''))) = h.google_calendar_account_email
    and g.business_id = b.id
    and g.generation = p_expected_connection_generation;

  get diagnostics v_deleted = row_count;
  return v_deleted = 1;
end;
$$;

revoke all on function public.release_business_calendar_booking_uncertain(uuid, uuid, uuid, text, bigint)
  from public, anon, authenticated;
grant execute on function public.release_business_calendar_booking_uncertain(uuid, uuid, uuid, text, bigint)
  to service_role;

comment on function public.release_business_calendar_booking_uncertain(uuid, uuid, uuid, text, bigint) is
  'Deletes only the named uncertain booking hold for its authenticated business owner when the exact 64-character key, current Google account/calendar identity, exact persistent connection generation, and two-minute settling window all match. The application must also verify that calendar is writable and the exact event ID is absent. Service-role only.';
