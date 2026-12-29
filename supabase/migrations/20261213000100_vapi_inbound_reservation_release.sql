-- Release an inbound phone-call reservation if assistant selection fails before Vapi
-- receives a valid assistant response. Active/recorded calls are never released.
-- Service-role only; the Vapi server-generated call ID is the idempotency key.

create or replace function public.release_vapi_inbound_call_reservation(
  p_vapi_call_id text
)
returns boolean
language plpgsql
security definer
set search_path = pg_catalog, public
as $$
declare
  v_updated integer;
begin
  if p_vapi_call_id is null
    or length(btrim(p_vapi_call_id)) < 1
    or length(btrim(p_vapi_call_id)) > 200
  then
    return false;
  end if;

  update public.vapi_call_reservations
    set status = 'released',
        expires_at = now(),
        updated_at = now()
    where vapi_call_id = btrim(p_vapi_call_id)
      and status = 'reserved';

  get diagnostics v_updated = row_count;
  return v_updated = 1;
end;
$$;

revoke all on function public.release_vapi_inbound_call_reservation(text)
  from public, anon, authenticated;
grant execute on function public.release_vapi_inbound_call_reservation(text)
  to service_role;

comment on function public.release_vapi_inbound_call_reservation(text) is
  'Releases only an unstarted inbound Vapi minute reservation by its server-generated call ID when assistant-request cannot return a valid assistant. Active and recorded reservations are unchanged. Service-role only.';
