-- Febily: durable, minimal-payload Paddle webhook outbox and database worker.
--
-- The webhook request verifies Paddle's signature, stores only an allowlisted
-- payload, and returns HTTP 200 after this atomic database insert. The worker
-- runs inside PostgreSQL via pg_cron; it does not require a public worker URL,
-- an Edge Function secret, or a paid external queue.
--
-- This deliberately uses the existing event ledger as a transactional outbox
-- instead of the Supabase Queues Public Alpha extension. pg_cron is the only
-- additional hosted extension requirement (available on the current PG 17
-- Staging and Production projects but not yet installed in either).

do $cron_extension$
begin
  -- Test harnesses can provide a cron.schedule stub. Hosted Supabase installs
  -- the real extension here when it is not already enabled.
  if to_regprocedure('cron.schedule(text,text,text)') is null then
    execute 'create extension if not exists pg_cron with schema pg_catalog';
  end if;

  if to_regprocedure('cron.schedule(text,text,text)') is null then
    raise exception 'pg_cron is required for durable Paddle webhook processing';
  end if;
end
$cron_extension$;

-- Supabase's supported pg_cron installation places the extension functions in
-- pg_catalog while the scheduler's job tables live in the cron schema. Grant
-- the migration/job owner the schema and job-table access needed to register
-- and inspect this PostgreSQL-owned schedule.
grant usage on schema cron to postgres;
grant all privileges on all tables in schema cron to postgres;

alter table public.paddle_webhook_events
  add column if not exists payload jsonb,
  add column if not exists attempt_count integer not null default 0,
  add column if not exists available_at timestamptz not null default now();

alter table public.paddle_webhook_events
  drop constraint if exists paddle_webhook_events_processing_status_check;

alter table public.paddle_webhook_events
  add constraint paddle_webhook_events_processing_status_check
  check (processing_status in ('queued', 'processing', 'processed', 'failed'));

alter table public.paddle_webhook_events
  add constraint paddle_webhook_events_attempt_count_check
  check (attempt_count >= 0);

create index if not exists paddle_webhook_events_queue_ready_idx
  on public.paddle_webhook_events (available_at, occurred_at)
  where processing_status = 'queued';

comment on column public.paddle_webhook_events.payload is
  'Allowlisted, minimized Paddle event data for asynchronous processing. Excludes raw request bodies, buyer contact/address data, and checkout HMAC material.';
comment on column public.paddle_webhook_events.attempt_count is
  'Number of database-worker attempts. Transient failures are retried with backoff and quarantined after ten attempts.';
comment on column public.paddle_webhook_events.available_at is
  'Earliest retry time for queued webhook events.';

-- One row in this ledger is both the event-idempotency record and durable
-- queue item. The insert and payload write commit together in this RPC.
create or replace function public.enqueue_paddle_webhook_event(
  p_event_id text,
  p_event_type text,
  p_occurred_at timestamptz,
  p_payload jsonb
)
returns text
language plpgsql
security definer
set search_path = pg_catalog, public, pg_temp
as $$
declare
  v_inserted_event_id text;
  v_existing_status text;
begin
  if p_event_id is null
    or length(btrim(p_event_id)) < 1
    or length(p_event_id) > 128
    or p_event_type is null
    or length(btrim(p_event_type)) < 1
    or length(p_event_type) > 128
    or p_occurred_at is null
    or p_payload is null
    or jsonb_typeof(p_payload) <> 'object'
    or p_payload->>'version' is distinct from '1'
    or pg_column_size(p_payload) > 16384
  then
    raise exception 'Invalid or oversized normalized Paddle webhook event';
  end if;

  insert into public.paddle_webhook_events (
    event_id,
    event_type,
    occurred_at,
    received_at,
    processing_status,
    processed_at,
    last_error,
    payload,
    attempt_count,
    available_at
  )
  values (
    p_event_id,
    p_event_type,
    p_occurred_at,
    now(),
    'queued',
    null,
    null,
    p_payload,
    0,
    now()
  )
  on conflict (event_id) do nothing
  returning event_id into v_inserted_event_id;

  if v_inserted_event_id is not null then
    return 'queued';
  end if;

  select processing_status
    into v_existing_status
    from public.paddle_webhook_events
    where event_id = p_event_id;

  if v_existing_status = 'processed' then
    return 'processed';
  end if;

  -- queued/processing events are already durably represented; failed events
  -- stay quarantined for operator review and are never silently re-enqueued.
  return 'duplicate';
end;
$$;

revoke all on function public.enqueue_paddle_webhook_event(text, text, timestamptz, jsonb)
  from public, anon, authenticated;
grant execute on function public.enqueue_paddle_webhook_event(text, text, timestamptz, jsonb)
  to service_role;

-- Preserve transaction-reference ordering and owner checks when the work is
-- moved out of the application request. p_user_id must already be HMAC-verified
-- by the webhook ingress; only the queue RPC can create this trusted payload.
create or replace function public.apply_paddle_transaction_reference(
  p_transaction_id text,
  p_subscription_id text,
  p_customer_id text,
  p_user_id uuid,
  p_event_occurred_at timestamptz,
  p_only_when_missing boolean default false
)
returns jsonb
language plpgsql
security definer
set search_path = pg_catalog, public, pg_temp
as $$
declare
  v_subscription public.subscriptions%rowtype;
  v_baseline timestamptz;
  v_resolved_user_id uuid;
  v_business_id uuid;
  v_business_owner_id uuid;
  v_business_count integer;
begin
  if p_event_occurred_at is null then
    raise exception 'Paddle transaction event occurrence time is required';
  end if;

  if p_transaction_id is null or length(btrim(p_transaction_id)) = 0
    or p_subscription_id is null or length(btrim(p_subscription_id)) = 0
  then
    return jsonb_build_object('accepted', true, 'skipped', 'missing_transaction_reference');
  end if;

  select *
    into v_subscription
    from public.subscriptions
    where paddle_subscription_id = p_subscription_id
    for update;

  -- A transaction can arrive before subscription.created. Its later creation
  -- event carries transaction_id and will attach it when the subscription row
  -- exists; do not invent an owner or create a partial subscription here.
  if not found then
    return jsonb_build_object('accepted', true, 'skipped', 'subscription_not_created');
  end if;

  if p_only_when_missing and v_subscription.paddle_transaction_id is not null then
    return jsonb_build_object('accepted', true, 'skipped', 'transaction_reference_already_set');
  end if;

  -- Older rows have no event occurrence cursor. Seed from persisted updated_at
  -- exactly as the previous application handler did, then compare event time.
  if v_subscription.paddle_transaction_id is not null
    and v_subscription.paddle_transaction_event_occurred_at is null
  then
    v_baseline := v_subscription.updated_at;
    if v_baseline is null then
      raise exception 'Legacy Paddle transaction reference has no usable ordering baseline';
    end if;

    update public.subscriptions
      set paddle_transaction_event_occurred_at = v_baseline
      where id = v_subscription.id
        and paddle_transaction_id = v_subscription.paddle_transaction_id
        and paddle_transaction_event_occurred_at is null;

    v_subscription.paddle_transaction_event_occurred_at := v_baseline;
  end if;

  if v_subscription.paddle_transaction_event_occurred_at is not null
    and p_event_occurred_at <= v_subscription.paddle_transaction_event_occurred_at
  then
    return jsonb_build_object('accepted', true, 'stale', true);
  end if;

  if v_subscription.user_id is not null
    and p_user_id is not null
    and v_subscription.user_id <> p_user_id
  then
    return jsonb_build_object('accepted', false, 'reason', 'owner_mismatch');
  end if;

  v_resolved_user_id := coalesce(v_subscription.user_id, p_user_id);
  v_business_id := v_subscription.business_id;

  if v_business_id is not null then
    select owner_id
      into v_business_owner_id
      from public.businesses
      where id = v_business_id;

    if not found or v_business_owner_id is null then
      return jsonb_build_object('accepted', false, 'reason', 'linked_business_missing');
    end if;
    if v_resolved_user_id is not null and v_business_owner_id <> v_resolved_user_id then
      return jsonb_build_object('accepted', false, 'reason', 'business_owner_mismatch');
    end if;
    v_resolved_user_id := coalesce(v_resolved_user_id, v_business_owner_id);
  end if;

  if v_resolved_user_id is null then
    return jsonb_build_object('accepted', false, 'reason', 'verified_owner_required');
  end if;

  if v_business_id is null then
    select count(*), (array_agg(id))[1]
      into v_business_count, v_business_id
      from public.businesses
      where owner_id = v_resolved_user_id;

    if v_business_count <> 1 then
      v_business_id := null;
    end if;
  end if;

  update public.subscriptions
    set paddle_transaction_id = p_transaction_id,
        paddle_transaction_event_occurred_at = p_event_occurred_at,
        paddle_customer_id = coalesce(p_customer_id, v_subscription.paddle_customer_id),
        user_id = coalesce(v_subscription.user_id, v_resolved_user_id),
        business_id = coalesce(v_subscription.business_id, v_business_id),
        updated_at = now()
    where id = v_subscription.id;

  return jsonb_build_object('accepted', true, 'stale', false);
end;
$$;

revoke all on function public.apply_paddle_transaction_reference(text, text, text, uuid, timestamptz, boolean)
  from public, anon, authenticated, service_role;
grant execute on function public.apply_paddle_transaction_reference(text, text, text, uuid, timestamptz, boolean)
  to postgres;

-- This function claims and processes up to ten queued events in one PostgreSQL
-- transaction. If the session is cancelled/crashes, the whole DB transaction
-- rolls back and events remain queued. SKIP LOCKED and the advisory lock prevent
-- overlapping cron invocations from double-processing a batch.
create or replace function public.process_paddle_webhook_events()
returns jsonb
language plpgsql
security definer
set search_path = pg_catalog, public, pg_temp
as $$
declare
  v_event record;
  v_data jsonb;
  v_user_id uuid;
  v_result jsonb;
  v_price_error text;
  v_error text;
  v_attempt_count integer;
  v_claimed integer := 0;
  v_processed integer := 0;
  v_quarantined integer := 0;
  v_retried integer := 0;
  v_reason text;
begin
  if not pg_try_advisory_xact_lock(20261224, 7001) then
    return jsonb_build_object('claimed', 0, 'processed', 0, 'quarantined', 0, 'retried', 0, 'locked', true);
  end if;

  for v_event in
    select *
      from public.paddle_webhook_events
      where processing_status = 'queued'
        and available_at <= now()
      order by occurred_at asc, received_at asc
      for update skip locked
      limit 10
  loop
    update public.paddle_webhook_events
      set processing_status = 'processing',
          attempt_count = attempt_count + 1,
          last_error = null
      where event_id = v_event.event_id
      returning attempt_count into v_attempt_count;

    v_claimed := v_claimed + 1;

    begin
      if v_event.payload is null
        or jsonb_typeof(v_event.payload) <> 'object'
        or v_event.payload->>'version' is distinct from '1'
      then
        update public.paddle_webhook_events
          set processing_status = 'failed',
              last_error = 'missing_or_unsupported_queue_payload'
          where event_id = v_event.event_id;
        v_quarantined := v_quarantined + 1;
        continue;
      end if;

      v_data := coalesce(v_event.payload->'data', '{}'::jsonb);
      if jsonb_typeof(v_data) <> 'object' then
        update public.paddle_webhook_events
          set processing_status = 'failed',
              last_error = 'invalid_queue_data_object'
          where event_id = v_event.event_id;
        v_quarantined := v_quarantined + 1;
        continue;
      end if;

      v_user_id := null;
      if coalesce(v_data->>'verified_user_id', '') ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' then
        v_user_id := (v_data->>'verified_user_id')::uuid;
      end if;

      if v_event.event_type in (
        'subscription.created',
        'subscription.trialing',
        'subscription.activated',
        'subscription.updated',
        'subscription.past_due',
        'subscription.paused',
        'subscription.resumed',
        'subscription.canceled'
      ) then
        if coalesce(v_data->>'id', '') = ''
          or coalesce(v_data->>'status', '') = ''
        then
          update public.paddle_webhook_events
            set processing_status = 'failed',
                last_error = 'subscription_event_missing_id_or_status'
            where event_id = v_event.event_id;
          v_quarantined := v_quarantined + 1;
          continue;
        end if;

        v_price_error := nullif(v_data->>'price_error', '');
        if v_price_error is not null then
          update public.paddle_webhook_events
            set processing_status = 'failed',
                last_error = left('subscription_plan_price_rejected:' || v_price_error, 1000)
            where event_id = v_event.event_id;
          v_quarantined := v_quarantined + 1;
          continue;
        end if;

        v_result := public.apply_paddle_subscription_event(
          v_data->>'id',
          v_user_id,
          nullif(v_data->>'customer_id', ''),
          v_data->>'status',
          nullif(v_data->>'price_id', ''),
          nullif(v_data->>'current_period_start', '')::timestamptz,
          nullif(v_data->>'current_period_end', '')::timestamptz,
          v_event.occurred_at
        );

        if coalesce((v_result->>'accepted')::boolean, false) is not true then
          v_reason := coalesce(v_result->>'reason', 'subscription_update_rejected');
          update public.paddle_webhook_events
            set processing_status = 'failed',
                last_error = left(v_reason, 1000)
            where event_id = v_event.event_id;
          v_quarantined := v_quarantined + 1;
          continue;
        end if;

        if v_event.event_type = 'subscription.created'
          and coalesce(v_data->>'transaction_id', '') <> ''
        then
          v_result := public.apply_paddle_transaction_reference(
            v_data->>'transaction_id',
            v_data->>'id',
            nullif(v_data->>'customer_id', ''),
            v_user_id,
            v_event.occurred_at,
            true
          );

          if coalesce((v_result->>'accepted')::boolean, false) is not true then
            v_reason := coalesce(v_result->>'reason', 'subscription_creation_transaction_reference_rejected');
            update public.paddle_webhook_events
              set processing_status = 'failed',
                  last_error = left(v_reason, 1000)
              where event_id = v_event.event_id;
            v_quarantined := v_quarantined + 1;
            continue;
          end if;
        end if;

      elsif v_event.event_type in (
        'transaction.completed',
        'transaction.paid',
        'transaction.payment_failed'
      ) then
        v_result := public.apply_paddle_transaction_reference(
          v_data->>'id',
          v_data->>'subscription_id',
          nullif(v_data->>'customer_id', ''),
          v_user_id,
          v_event.occurred_at,
          false
        );

        -- Paddle may deliver a transaction event before subscription.created.
        -- Keep it durable and retry after the subscription row is available;
        -- acknowledging it as processed here would permanently lose a renewal
        -- transaction reference when delivery order differs.
        if v_result->>'skipped' = 'subscription_not_created' then
          raise exception 'subscription_not_created_for_transaction_event';
        end if;

        if coalesce((v_result->>'accepted')::boolean, false) is not true then
          v_reason := coalesce(v_result->>'reason', 'transaction_reference_rejected');
          update public.paddle_webhook_events
            set processing_status = 'failed',
                last_error = left(v_reason, 1000)
            where event_id = v_event.event_id;
          v_quarantined := v_quarantined + 1;
          continue;
        end if;
      end if;

      update public.paddle_webhook_events
        set processing_status = 'processed',
            processed_at = now(),
            last_error = null
        where event_id = v_event.event_id;

      v_processed := v_processed + 1;
    exception
      when others then
        get stacked diagnostics v_error = message_text;

        if v_attempt_count >= 10 then
          update public.paddle_webhook_events
            set processing_status = 'failed',
                last_error = left(v_error, 1000)
            where event_id = v_event.event_id;
          v_quarantined := v_quarantined + 1;
        else
          update public.paddle_webhook_events
            set processing_status = 'queued',
                available_at = now() + make_interval(
                  secs => least(3600, 30 * power(2::numeric, least(v_attempt_count, 7))::integer)
                ),
                last_error = left(v_error, 1000)
            where event_id = v_event.event_id;
          v_retried := v_retried + 1;
        end if;
    end;
  end loop;

  return jsonb_build_object(
    'claimed', v_claimed,
    'processed', v_processed,
    'quarantined', v_quarantined,
    'retried', v_retried,
    'locked', false
  );
end;
$$;

revoke all on function public.process_paddle_webhook_events() from public, anon, authenticated, service_role;
grant execute on function public.process_paddle_webhook_events() to postgres;

-- Schedule after commit every 30 seconds. pg_cron jobs run as the role that
-- creates them (postgres under the migration/owner context).
do $schedule$
begin
  if current_user <> 'postgres' then
    raise exception 'Schedule the Paddle webhook worker as postgres so its database execution role is explicit';
  end if;

  if not exists (
    select 1
      from cron.job
      where jobname = 'febily-paddle-webhook-processor'
  ) then
    perform cron.schedule(
      'febily-paddle-webhook-processor',
      '30 seconds',
      'select public.process_paddle_webhook_events();'
    );
  end if;

  -- Supabase does not automatically prune cron.job_run_details. A daily
  -- 14-day retention job keeps scheduler metadata bounded without touching
  -- the Paddle webhook ledger or its event-idempotency history.
  if not exists (
    select 1
      from cron.job
      where jobname = 'febily-paddle-cron-history-cleanup'
  ) then
    perform cron.schedule(
      'febily-paddle-cron-history-cleanup',
      '0 3 * * *',
      $cron_cleanup$
        delete from cron.job_run_details
        where jobid in (
          select jobid
          from cron.job
          where jobname in (
            'febily-paddle-webhook-processor',
            'febily-paddle-cron-history-cleanup'
          )
        )
          and end_time < now() - interval '14 days';
      $cron_cleanup$
    );
  end if;
end
$schedule$;
