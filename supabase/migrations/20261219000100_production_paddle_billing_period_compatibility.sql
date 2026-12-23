-- Febily Production-specific Paddle billing compatibility migration candidate.
-- Derived from:
--   20261030000002_require_verified_subscription_owner.sql
--   20261213000200_atomic_paddle_billing_period.sql
--
-- Purpose:
--   1. Restore least-privilege server access to business profiles for release routes.
--   2. Add the nullable billing-period start required by usage metering.
--   3. Restrict the legacy seven-argument RPC to updates of already-linked subscriptions.
--   4. Add the eight-argument atomic RPC used by the release webhook.
--
-- Safety:
--   - This is a candidate for review/rehearsal only. It has NOT been applied to Production.
--   - It intentionally does NOT backfill current_period_start. Existing rows must only
--     receive authoritative Paddle period starts from a verified Paddle event.
--   - It does NOT delete or rewrite any subscriptions.
--   - Keep the seven-argument overload during rollout; it remains service_role-only.
--   - Apply only after a fresh backup, exact live-schema preflight, and approved
--     maintenance/deployment sequence. Production currently has no migration ledger
--     at supabase_migrations.schema_migrations, so do not use a blind db push.
--
-- This migration fails early if the known base subscription columns are not present.

do $preflight$
begin
  if to_regclass('public.paddle_webhook_events') is null then
    raise exception 'Expected public.paddle_webhook_events ledger is missing; do not recreate it in this compatibility migration';
  end if;

  if to_regclass('public.businesses') is null then
    raise exception 'Expected public.businesses table is missing';
  end if;

  if to_regclass('public.subscriptions') is null then
    raise exception 'Expected public.subscriptions table is missing';
  end if;

  if exists (
    select required.column_name
    from (values
      ('paddle_subscription_id'),
      ('user_id'),
      ('business_id'),
      ('paddle_customer_id'),
      ('status'),
      ('price_id'),
      ('current_period_end'),
      ('paddle_subscription_event_occurred_at')
    ) as required(column_name)
    where not exists (
      select 1
      from information_schema.columns c
      where c.table_schema = 'public'
        and c.table_name = 'subscriptions'
        and c.column_name = required.column_name
    )
  ) then
    raise exception 'Production subscriptions schema does not match the reviewed Paddle compatibility preconditions';
  end if;
end;
$preflight$;

alter table public.subscriptions
  add column if not exists current_period_start timestamptz;

-- The browser Setup page reads the owner's business profile, but all
-- profile writes go through the authenticated server API. Do not let browser
-- sessions directly insert or update internal provisioning columns. Keep the
-- owner-scoped SELECT policy, remove browser write policies, and give only the
-- service-role server client the SELECT/INSERT/UPDATE access it needs.
drop policy if exists "Owners can create businesses" on public.businesses;
drop policy if exists "Owners can update businesses" on public.businesses;
revoke all privileges on table public.businesses
  from public, anon, authenticated, service_role;
grant select on table public.businesses to authenticated;
grant select, insert, update on table public.businesses to service_role;

-- The webhook handler uses only SELECT/INSERT/UPDATE on this event ledger.
-- A restored Production schema can carry broad legacy grants for browser roles.
-- Clear PUBLIC and browser-role access as well as the old service_role grant,
-- then allow the webhook's service_role only the operations it actually uses.
revoke all privileges on table public.paddle_webhook_events
  from public, anon, authenticated, service_role;
grant select, insert, update on table public.paddle_webhook_events to service_role;

-- Keep the seven-argument signature temporarily for already-running application
-- instances, but make it update-only: it can update an already-linked subscription
-- and cannot create a new row or attach an owner to an orphan. The old webhook only
-- checked UUID shape, not the checkout-identity HMAC, so this overload must not
-- trust p_user_id to establish a new subscription owner. New subscription creation
-- and any orphan-owner repair must use the eight-argument RPC from the new webhook,
-- whose server code verifies the checkout-identity HMAC before passing p_user_id.

create or replace function public.apply_paddle_subscription_event(
  p_paddle_subscription_id text,
  p_user_id uuid,
  p_paddle_customer_id text,
  p_status text,
  p_price_id text,
  p_current_period_end timestamptz,
  p_event_occurred_at timestamptz
)
returns jsonb
language plpgsql
security definer
set search_path = pg_catalog, public, pg_temp
as $$
declare
  v_subscription public.subscriptions%rowtype;
  v_business_id uuid;
  v_business_owner_id uuid;
  v_business_count integer;
begin
  if p_paddle_subscription_id is null or length(btrim(p_paddle_subscription_id)) = 0 then
    raise exception 'Paddle subscription ID is required';
  end if;
  if p_status not in ('active', 'trialing', 'past_due', 'paused', 'canceled') then
    raise exception 'Unsupported Paddle subscription status';
  end if;
  if p_event_occurred_at is null then
    raise exception 'Paddle event occurrence time is required';
  end if;

  select *
    into v_subscription
    from public.subscriptions
    where paddle_subscription_id = p_paddle_subscription_id
    for update;

  -- The legacy seven-argument RPC cannot prove the checkout-owner HMAC.
  -- It is therefore restricted to already-linked subscriptions only.
  -- New subscriptions must use the eight-argument RPC from the new webhook.
  if not found then
    return jsonb_build_object('accepted', false, 'reason', 'eight_argument_rpc_required');
  end if;

  -- Never let an unsigned legacy owner value claim an orphaned subscription.
  if v_subscription.user_id is null then
    return jsonb_build_object('accepted', false, 'reason', 'verified_owner_required');
  end if;

  if p_user_id is not null and v_subscription.user_id <> p_user_id then
    return jsonb_build_object('accepted', false, 'reason', 'owner_mismatch');
  end if;

  if v_subscription.paddle_subscription_event_occurred_at is not null
     and p_event_occurred_at <= v_subscription.paddle_subscription_event_occurred_at then
    return jsonb_build_object('accepted', true, 'stale', true);
  end if;

  v_business_id := v_subscription.business_id;

  if v_business_id is not null then
    select owner_id
      into v_business_owner_id
      from public.businesses
      where id = v_business_id;

    if not found or v_business_owner_id <> v_subscription.user_id then
      return jsonb_build_object('accepted', false, 'reason', 'business_owner_mismatch');
    end if;
  else
    select count(*), (array_agg(id))[1]
      into v_business_count, v_business_id
      from public.businesses
      where owner_id = v_subscription.user_id;

    if v_business_count <> 1 then
      v_business_id := null;
    end if;
  end if;

  update public.subscriptions
    set business_id = v_business_id,
        paddle_customer_id = coalesce(p_paddle_customer_id, v_subscription.paddle_customer_id),
        status = p_status,
        price_id = coalesce(p_price_id, v_subscription.price_id),
        current_period_end = p_current_period_end,
        paddle_subscription_event_occurred_at = p_event_occurred_at,
        updated_at = now()
    where id = v_subscription.id;

  return jsonb_build_object('accepted', true, 'stale', false);
end;
$$;

revoke all on function public.apply_paddle_subscription_event(text, uuid, text, text, text, timestamptz, timestamptz) from public, anon, authenticated;
grant execute on function public.apply_paddle_subscription_event(text, uuid, text, text, text, timestamptz, timestamptz) to service_role;

comment on function public.apply_paddle_subscription_event(text, uuid, text, text, text, timestamptz, timestamptz) is
  'Legacy compatibility RPC. May update only an already-linked subscription. It cannot create a subscription or claim an orphan because it has no signed checkout identity proof; new subscriptions and owner repair require the eight-argument RPC.';


-- Atomic eight-argument overload used by the HMAC-verifying release webhook.
create or replace function public.apply_paddle_subscription_event(
  p_paddle_subscription_id text,
  p_user_id uuid,
  p_paddle_customer_id text,
  p_status text,
  p_price_id text,
  p_current_period_start timestamptz,
  p_current_period_end timestamptz,
  p_event_occurred_at timestamptz
)
returns jsonb
language plpgsql
security definer
set search_path = pg_catalog, public, pg_temp
as $$
declare
  v_subscription public.subscriptions%rowtype;
  v_user_id uuid;
  v_business_id uuid;
  v_business_owner_id uuid;
  v_business_count integer;
begin
  if p_paddle_subscription_id is null or length(btrim(p_paddle_subscription_id)) = 0 then
    raise exception 'Paddle subscription ID is required';
  end if;
  if p_status not in ('active', 'trialing', 'past_due', 'paused', 'canceled') then
    raise exception 'Unsupported Paddle subscription status';
  end if;
  if p_event_occurred_at is null then
    raise exception 'Paddle event occurrence time is required';
  end if;
  if p_current_period_start is not null
    and p_current_period_end is not null
    and p_current_period_end <= p_current_period_start
  then
    raise exception 'Paddle billing period end must be after its start';
  end if;

  select *
    into v_subscription
    from public.subscriptions
    where paddle_subscription_id = p_paddle_subscription_id
    for update;

  if found then
    if v_subscription.user_id is not null
       and p_user_id is not null
       and v_subscription.user_id <> p_user_id then
      return jsonb_build_object('accepted', false, 'reason', 'owner_mismatch');
    end if;

    if v_subscription.user_id is null and p_user_id is null then
      return jsonb_build_object('accepted', false, 'reason', 'verified_owner_required');
    end if;

    if v_subscription.paddle_subscription_event_occurred_at is not null
       and p_event_occurred_at <= v_subscription.paddle_subscription_event_occurred_at then
      return jsonb_build_object('accepted', true, 'stale', true);
    end if;

    v_user_id := coalesce(v_subscription.user_id, p_user_id);
    v_business_id := v_subscription.business_id;

    if v_business_id is not null then
      select owner_id
        into v_business_owner_id
        from public.businesses
        where id = v_business_id;

      if not found or v_user_id is null or v_business_owner_id <> v_user_id then
        return jsonb_build_object('accepted', false, 'reason', 'business_owner_mismatch');
      end if;
    elsif v_user_id is not null then
      select count(*), (array_agg(id))[1]
        into v_business_count, v_business_id
        from public.businesses
        where owner_id = v_user_id;

      if v_business_count <> 1 then
        v_business_id := null;
      end if;
    end if;

    -- Status, plan, event ordering, and both billing-period boundaries commit
    -- together. Preserve the last known start when Paddle sends null for a
    -- paused/canceled event whose current_billing_period is absent.
    update public.subscriptions
      set user_id = v_user_id,
          business_id = v_business_id,
          paddle_customer_id = coalesce(p_paddle_customer_id, v_subscription.paddle_customer_id),
          status = p_status,
          price_id = coalesce(p_price_id, v_subscription.price_id),
          current_period_start = coalesce(p_current_period_start, v_subscription.current_period_start),
          current_period_end = p_current_period_end,
          paddle_subscription_event_occurred_at = p_event_occurred_at,
          updated_at = now()
      where id = v_subscription.id;

    return jsonb_build_object('accepted', true, 'stale', false);
  end if;

  if p_user_id is null then
    return jsonb_build_object('accepted', false, 'reason', 'verified_owner_required');
  end if;

  v_user_id := p_user_id;
  v_business_id := null;

  select count(*), (array_agg(id))[1]
    into v_business_count, v_business_id
    from public.businesses
    where owner_id = v_user_id;

  if v_business_count <> 1 then
    v_business_id := null;
  end if;

  insert into public.subscriptions (
    user_id,
    business_id,
    paddle_customer_id,
    paddle_subscription_id,
    status,
    price_id,
    current_period_start,
    current_period_end,
    paddle_subscription_event_occurred_at,
    created_at,
    updated_at
  )
  values (
    v_user_id,
    v_business_id,
    p_paddle_customer_id,
    p_paddle_subscription_id,
    p_status,
    p_price_id,
    p_current_period_start,
    p_current_period_end,
    p_event_occurred_at,
    now(),
    now()
  );

  return jsonb_build_object('accepted', true, 'stale', false);
end;
$$;

-- Keep the previous seven-argument overload during the Preview deploy transition.
-- The updated webhook supplies all eight named arguments and resolves to this
-- atomic implementation; an already-running older serverless instance can finish
-- in-flight requests with the original signature without a deployment gap.

revoke all on function public.apply_paddle_subscription_event(
  text, uuid, text, text, text, timestamptz, timestamptz, timestamptz
) from public, anon, authenticated;
grant execute on function public.apply_paddle_subscription_event(
  text, uuid, text, text, text, timestamptz, timestamptz, timestamptz
) to service_role;

comment on function public.apply_paddle_subscription_event(
  text, uuid, text, text, text, timestamptz, timestamptz, timestamptz
) is
  'Applies Paddle subscription owner, status, price, event ordering, and billing-period boundaries atomically. Null period start preserves the last known start for paused/canceled events. Service-role only.';
