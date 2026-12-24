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

create or replace function public.release_business_calendar_booking_uncertain(
  p_business_id uuid,
  p_owner_id uuid,
  p_booking_id uuid,
  p_idempotency_key text
)
returns boolean
language plpgsql
security definer
set search_path = pg_catalog, public, pg_temp
as $$
declare
  v_deleted integer;
begin
  if p_business_id is null
    or p_owner_id is null
    or p_booking_id is null
    or p_idempotency_key is null
    or length(p_idempotency_key) <> 64
    or p_idempotency_key !~ '^[0-9a-f]{64}$'
  then
    return false;
  end if;

  delete from public.business_calendar_booking_holds h
  using public.businesses b
  where h.id = p_booking_id
    and h.business_id = p_business_id
    and h.idempotency_key = p_idempotency_key
    and h.status = 'uncertain'
    and h.updated_at <= now() - interval '2 minutes'
    and b.id = p_business_id
    and b.owner_id = p_owner_id;

  get diagnostics v_deleted = row_count;
  return v_deleted = 1;
end;
$$;

revoke all on function public.release_business_calendar_booking_uncertain(uuid, uuid, uuid, text)
  from public, anon, authenticated;
grant execute on function public.release_business_calendar_booking_uncertain(uuid, uuid, uuid, text)
  to service_role;

comment on function public.release_business_calendar_booking_uncertain(uuid, uuid, uuid, text) is
  'Deletes only the named uncertain booking hold for its authenticated business owner, and only when the server supplies the exact 64-character deterministic booking key after verifying the selected Google Calendar is writable, the exact event ID is absent, and the uncertainty timestamp is at least two minutes old. Service-role only.';
