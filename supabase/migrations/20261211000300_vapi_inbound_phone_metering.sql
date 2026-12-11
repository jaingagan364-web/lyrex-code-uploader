-- Febily: map each inbound Vapi phone number to exactly one business and
-- reserve that business's included minutes before Vapi starts the assistant.
-- Apply to Preview/staging only before enabling inbound phone routing.

create table if not exists public.vapi_phone_number_assignments (
  vapi_phone_number_id text primary key
    check (length(btrim(vapi_phone_number_id)) between 1 and 200),
  business_id uuid not null references public.businesses(id) on delete cascade,
  phone_number text,
  status text not null default 'active'
    check (status in ('pending', 'active', 'disabled')),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists vapi_phone_number_assignments_business_idx
  on public.vapi_phone_number_assignments (business_id, status);

alter table public.vapi_phone_number_assignments enable row level security;
revoke all on table public.vapi_phone_number_assignments from public, anon, authenticated;
grant all on table public.vapi_phone_number_assignments to service_role;

comment on table public.vapi_phone_number_assignments is
  'Server-only mapping from a Vapi inbound phone number ID to its owning Febily business. An inbound number must be dynamically routed through assistant-request; never set a fixed assistantId on a metered number.';

create or replace function public.reserve_vapi_inbound_phone_call_minutes(
  p_vapi_phone_number_id text,
  p_vapi_call_id text,
  p_subscription_id uuid,
  p_billing_period_start timestamptz,
  p_billing_period_end timestamptz,
  p_included_minutes integer
)
returns jsonb
language plpgsql
security definer
set search_path = pg_catalog, public
as $$
declare
  v_business_id uuid;
  v_owner_id uuid;
  v_assistant_id text;
  v_provisioning_status text;
  v_existing public.vapi_call_reservations%rowtype;
  v_reservation jsonb;
  v_reservation_id uuid;
  v_activated boolean;
begin
  if p_vapi_phone_number_id is null
    or length(btrim(p_vapi_phone_number_id)) < 1
    or length(btrim(p_vapi_phone_number_id)) > 200
    or p_vapi_call_id is null
    or length(btrim(p_vapi_call_id)) < 1
    or length(btrim(p_vapi_call_id)) > 200
    or p_subscription_id is null
    or p_billing_period_start is null
    or p_billing_period_end is null
    or p_billing_period_end <= p_billing_period_start
    or p_included_minutes is null
    or p_included_minutes not in (150, 600, 1200)
  then
    return jsonb_build_object('state', 'invalid');
  end if;

  -- Serialize duplicate deliveries for one Vapi call before checking whether
  -- a reservation already exists.
  perform pg_advisory_xact_lock(hashtextextended(btrim(p_vapi_call_id), 0));

  -- Lock the number mapping so its business cannot be reassigned while a
  -- reservation is being created.
  select a.business_id, b.owner_id, b.vapi_assistant_id, b.vapi_provisioning_status
    into v_business_id, v_owner_id, v_assistant_id, v_provisioning_status
    from public.vapi_phone_number_assignments a
    join public.businesses b on b.id = a.business_id
    where a.vapi_phone_number_id = btrim(p_vapi_phone_number_id)
      and a.status = 'active'
    for update of a;

  if not found then
    return jsonb_build_object('state', 'phone_number_not_linked');
  end if;

  if v_provisioning_status <> 'provisioned'
    or v_assistant_id is null
    or length(btrim(v_assistant_id)) = 0
  then
    return jsonb_build_object('state', 'assistant_not_ready');
  end if;

  -- Recheck subscription ownership and billing dates inside the same
  -- transaction. The existing reservation RPC locks this subscription row
  -- while counting both completed usage and still-active reservations.
  perform 1
    from public.subscriptions s
    where s.id = p_subscription_id
      and s.user_id = v_owner_id
      and s.business_id = v_business_id
      and s.current_period_start = p_billing_period_start
      and s.current_period_end = p_billing_period_end
      and s.status = 'active'
      and s.paddle_subscription_id is not null
      and s.current_period_end > now();

  if not found then
    return jsonb_build_object('state', 'subscription_changed');
  end if;

  -- Idempotency: Vapi call IDs are globally unique for this usage ledger.
  select *
    into v_existing
    from public.vapi_call_reservations
    where vapi_call_id = btrim(p_vapi_call_id);

  if found then
    if v_existing.business_id = v_business_id
      and v_existing.subscription_id = p_subscription_id
      and v_existing.status = 'active'
      and v_existing.expires_at > now()
    then
      return jsonb_build_object(
        'state', 'reserved',
        'reservation_id', v_existing.id,
        'max_duration_seconds', v_existing.reserved_seconds,
        'assistant_id', v_assistant_id,
        'duplicate', true
      );
    end if;

    return jsonb_build_object('state', 'call_already_processed');
  end if;

  v_reservation := public.reserve_vapi_call_minutes(
    p_subscription_id,
    v_business_id,
    p_billing_period_start,
    p_billing_period_end,
    p_included_minutes
  );

  if v_reservation->>'state' <> 'reserved' then
    return v_reservation;
  end if;

  v_reservation_id := (v_reservation->>'reservation_id')::uuid;

  -- Bind the reservation to the Vapi call before returning an assistant ID.
  -- This lets the later assistant.started/end-of-call-report events settle
  -- the exact reservation without trusting model-generated variables.
  v_activated := public.activate_vapi_call_reservation(
    v_reservation_id,
    btrim(p_vapi_call_id)
  );

  if not v_activated then
    update public.vapi_call_reservations
      set status = 'released',
          expires_at = now(),
          updated_at = now()
      where id = v_reservation_id
        and status = 'reserved';

    return jsonb_build_object('state', 'reservation_bind_failed');
  end if;

  return jsonb_build_object(
    'state', 'reserved',
    'reservation_id', v_reservation_id,
    'max_duration_seconds', 600,
    'assistant_id', v_assistant_id,
    'remaining_seconds', v_reservation->'remaining_seconds',
    'duplicate', false
  );
end;
$$;

revoke all on function public.reserve_vapi_inbound_phone_call_minutes(text, text, uuid, timestamptz, timestamptz, integer)
  from public, anon, authenticated;
grant execute on function public.reserve_vapi_inbound_phone_call_minutes(text, text, uuid, timestamptz, timestamptz, integer)
  to service_role;

comment on function public.reserve_vapi_inbound_phone_call_minutes(text, text, uuid, timestamptz, timestamptz, integer) is
  'Atomically resolves a server-registered inbound Vapi number, verifies its business subscription and dedicated assistant, reserves up to 10 included minutes, and binds the reservation to the Vapi call ID before assistant startup. Service-role only.';
