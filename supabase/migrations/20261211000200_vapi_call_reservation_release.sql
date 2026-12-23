-- Febily: allow a signed-in owner to release a browser minute reservation
-- when Vapi never actually starts the voice call.

create or replace function public.release_vapi_call_reservation(
  p_reservation_id uuid,
  p_owner_id uuid
)
returns boolean
language plpgsql
security definer
set search_path = pg_catalog, public
as $$
declare
  v_updated integer;
begin
  if p_reservation_id is null or p_owner_id is null then
    return false;
  end if;

  update public.vapi_call_reservations r
    set status = 'released',
        expires_at = now(),
        updated_at = now()
    from public.subscriptions s
    where r.id = p_reservation_id
      and r.subscription_id = s.id
      and s.user_id = p_owner_id
      and r.status = 'reserved'
      and r.expires_at > now();

  get diagnostics v_updated = row_count;
  return v_updated = 1;
end;
$$;

revoke all on function public.release_vapi_call_reservation(uuid, uuid)
  from public, anon, authenticated;
grant execute on function public.release_vapi_call_reservation(uuid, uuid)
  to service_role;

comment on function public.release_vapi_call_reservation(uuid, uuid) is
  'Releases an unused, not-yet-started browser call reservation for the owning Febily subscriber. Service-role only.';
