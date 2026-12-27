-- Track Paddle customer ownership independently of subscriptions.
--
-- Paddle creates customer records while a buyer is still in Checkout. A
-- subscription row does not exist until payment completes, so subscriptions
-- alone cannot be the source of truth for customer ownership.
--
-- A checkout-identity request stores a short-lived HMAC of the authenticated
-- account email. The signed Paddle customer.created webhook can match that
-- digest and bind the new customer ID. transaction.ready is an independent
-- fallback because its transaction custom_data carries the signed Febily user
-- identity and its payload includes customer_id before payment.
--
-- Raw email addresses and checkout signatures are never persisted in the
-- webhook queue or these tables. Existing customer records are backfilled only
-- where every subscription row unambiguously identifies the same owner.

create table if not exists public.paddle_customer_ownership (
  paddle_customer_id text primary key
    check (paddle_customer_id ~ '^ctm_[a-z0-9]{26}$'),
  user_id uuid references auth.users(id) on delete set null,
  source text not null
    check (source in ('subscription_backfill', 'checkout_intent', 'signed_transaction')),
  source_event_id text
    check (source_event_id is null or source_event_id ~ '^evt_[a-z0-9]{26}$'),
  last_transaction_id text
    check (last_transaction_id is null or last_transaction_id ~ '^txn_[a-z0-9]{26}$'),
  first_seen_at timestamptz not null default now(),
  last_seen_at timestamptz not null default now()
);

comment on table public.paddle_customer_ownership is
  'Canonical Paddle customer-to-Febily-owner mapping. A row is created only from unambiguous existing subscription ownership or a verified checkout intent / HMAC-signed transaction.ready event. A deleted account leaves a null owner so the customer ID cannot be silently reassigned.';

create table if not exists public.paddle_checkout_identity_intents (
  email_hmac text not null
    check (email_hmac ~ '^[0-9a-f]{64}$'),
  user_id uuid not null references auth.users(id) on delete cascade,
  created_at timestamptz not null default now(),
  expires_at timestamptz not null,
  primary key (email_hmac, user_id),
  check (expires_at > created_at)
);

comment on table public.paddle_checkout_identity_intents is
  'Short-lived, keyed email digests created by authenticated checkout identity requests. Paddle customer.created webhooks consume matching intents; raw email is never stored.';

create index if not exists paddle_checkout_identity_intents_expires_at_idx
  on public.paddle_checkout_identity_intents (expires_at);

alter table public.paddle_customer_ownership enable row level security;
alter table public.paddle_customer_ownership force row level security;
alter table public.paddle_checkout_identity_intents enable row level security;
alter table public.paddle_checkout_identity_intents force row level security;

revoke all privileges on table public.paddle_customer_ownership
  from public, anon, authenticated, service_role;
grant select on table public.paddle_customer_ownership to service_role;

revoke all privileges on table public.paddle_checkout_identity_intents
  from public, anon, authenticated, service_role;
grant select (email_hmac, user_id, expires_at),
      insert (email_hmac, user_id, expires_at),
      update (expires_at)
  on table public.paddle_checkout_identity_intents
  to service_role;

-- Preserve only unambiguous customer-owner history. If a Paddle customer ID
-- appears on subscription rows for multiple owners, or on both owned and
-- ownerless rows, it is deliberately omitted and checkout remains blocked.
insert into public.paddle_customer_ownership (
  paddle_customer_id,
  user_id,
  source,
  first_seen_at,
  last_seen_at
)
select
  subscription.paddle_customer_id,
  min(subscription.user_id::text)::uuid,
  'subscription_backfill',
  coalesce(min(subscription.created_at), now()),
  coalesce(max(coalesce(subscription.updated_at, subscription.created_at)), now())
from public.subscriptions as subscription
where subscription.paddle_customer_id ~ '^ctm_[a-z0-9]{26}$'
group by subscription.paddle_customer_id
having count(distinct subscription.user_id) = 1
   and count(*) filter (where subscription.user_id is null) = 0
on conflict (paddle_customer_id) do nothing;

create or replace function public.apply_paddle_customer_ownership(
  p_customer_id text,
  p_transaction_id text,
  p_user_id uuid,
  p_source text,
  p_source_event_id text
)
returns jsonb
language plpgsql
security definer
set search_path = pg_catalog, public, pg_temp
as $$
declare
  v_owner_id uuid;
begin
  if p_user_id is null
    or not exists (select 1 from auth.users where id = p_user_id)
  then
    return jsonb_build_object('accepted', false, 'reason', 'verified_owner_required');
  end if;

  if p_customer_id is null
    or p_customer_id !~ '^ctm_[a-z0-9]{26}$'
    or (p_transaction_id is not null and p_transaction_id !~ '^txn_[a-z0-9]{26}$')
    or p_source is null
    or p_source not in ('checkout_intent', 'signed_transaction')
    or p_source_event_id is null
    or p_source_event_id !~ '^evt_[a-z0-9]{26}$'
  then
    return jsonb_build_object('accepted', false, 'reason', 'invalid_customer_ownership_evidence');
  end if;

  insert into public.paddle_customer_ownership (
    paddle_customer_id,
    user_id,
    source,
    source_event_id,
    last_transaction_id,
    first_seen_at,
    last_seen_at
  )
  values (
    p_customer_id,
    p_user_id,
    p_source,
    p_source_event_id,
    p_transaction_id,
    now(),
    now()
  )
  on conflict (paddle_customer_id) do update
    set source = case
          when excluded.source = 'signed_transaction'
            or public.paddle_customer_ownership.source = 'subscription_backfill'
          then excluded.source
          else public.paddle_customer_ownership.source
        end,
        source_event_id = excluded.source_event_id,
        last_transaction_id = coalesce(
          excluded.last_transaction_id,
          public.paddle_customer_ownership.last_transaction_id
        ),
        last_seen_at = greatest(
          public.paddle_customer_ownership.last_seen_at,
          excluded.last_seen_at
        )
    where public.paddle_customer_ownership.user_id = excluded.user_id
  returning user_id into v_owner_id;

  if not found then
    return jsonb_build_object('accepted', false, 'reason', 'customer_owner_mismatch');
  end if;

  return jsonb_build_object('accepted', true, 'owner_id', v_owner_id);
end;
$$;

revoke all on function public.apply_paddle_customer_ownership(text, text, uuid, text, text)
  from public, anon, authenticated, service_role;
grant execute on function public.apply_paddle_customer_ownership(text, text, uuid, text, text)
  to postgres;

comment on function public.apply_paddle_customer_ownership(text, text, uuid, text, text) is
  'Internal Paddle worker helper. Creates a customer-owner mapping only from a verified checkout intent or HMAC-verified transaction custom_data, and never reassigns an existing customer to another owner.';

-- Extend the existing worker without changing queue scheduling, event ordering,
-- retry policy, or the subscription/transaction processing paths.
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
  v_email_hmac text;
  v_candidate_owner_count integer;
begin
  if not pg_try_advisory_xact_lock(20261224, 7001) then
    return jsonb_build_object('claimed', 0, 'processed', 0, 'quarantined', 0, 'retried', 0, 'locked', true);
  end if;

  -- Intents are useful only for the 24-hour checkout correlation window.
  delete from public.paddle_checkout_identity_intents
    where expires_at <= now();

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

      if v_event.event_type = 'customer.created' then
        -- customer.created has the Paddle customer ID and email, but Paddle
        -- does not copy transaction custom_data to the customer entity. Match
        -- only against a live intent created by our authenticated server.
        v_email_hmac := nullif(v_data->>'customer_email_hmac', '');
        if coalesce(v_data->>'id', '') !~ '^ctm_[a-z0-9]{26}$'
          or coalesce(v_email_hmac, '') !~ '^[0-9a-f]{64}$'
        then
          update public.paddle_webhook_events
            set processing_status = 'failed',
                last_error = 'customer_created_event_missing_valid_customer_or_email_digest',
                payload = jsonb_set(v_event.payload, '{data}', v_data - 'customer_email_hmac')
            where event_id = v_event.event_id;
          v_quarantined := v_quarantined + 1;
          continue;
        end if;

        select
          count(distinct intent.user_id),
          min(intent.user_id::text)::uuid
        into v_candidate_owner_count, v_user_id
        from public.paddle_checkout_identity_intents as intent
        where intent.email_hmac = v_email_hmac
          and intent.created_at <= v_event.occurred_at
          and intent.expires_at > v_event.occurred_at;

        if v_candidate_owner_count > 1 then
          update public.paddle_webhook_events
            set processing_status = 'failed',
                last_error = 'customer_created_email_matches_multiple_checkout_owners',
                payload = jsonb_set(v_event.payload, '{data}', v_data - 'customer_email_hmac')
            where event_id = v_event.event_id;
          v_quarantined := v_quarantined + 1;
          continue;
        elsif v_candidate_owner_count = 1 then
          v_result := public.apply_paddle_customer_ownership(
            v_data->>'id',
            null,
            v_user_id,
            'checkout_intent',
            v_event.event_id
          );

          if coalesce((v_result->>'accepted')::boolean, false) is not true then
            v_reason := coalesce(v_result->>'reason', 'customer_ownership_rejected');
            update public.paddle_webhook_events
              set processing_status = 'failed',
                  last_error = left(v_reason, 1000),
                  payload = jsonb_set(v_event.payload, '{data}', v_data - 'customer_email_hmac')
              where event_id = v_event.event_id;
            v_quarantined := v_quarantined + 1;
            continue;
          end if;

          delete from public.paddle_checkout_identity_intents
            where email_hmac = v_email_hmac
              and user_id = v_user_id;
        end if;
        -- No matching intent is not an error: the customer may have been
        -- created outside Febily or after the short-lived intent expired.
        -- It remains unclaimed and checkout will fail closed for that record.

      elsif v_event.event_type = 'transaction.ready' then
        -- transaction.ready includes customer_id and the transaction custom_data
        -- signature, allowing a second owner proof if Checkout's email changes.
        if coalesce(v_data->>'id', '') !~ '^txn_[a-z0-9]{26}$'
          or coalesce(v_data->>'customer_id', '') !~ '^ctm_[a-z0-9]{26}$'
          or v_data->>'status' is distinct from 'ready'
          or v_user_id is null
        then
          update public.paddle_webhook_events
            set processing_status = 'failed',
                last_error = 'transaction_ready_event_missing_signed_owner_or_customer_reference'
            where event_id = v_event.event_id;
          v_quarantined := v_quarantined + 1;
          continue;
        end if;

        v_result := public.apply_paddle_customer_ownership(
          v_data->>'customer_id',
          v_data->>'id',
          v_user_id,
          'signed_transaction',
          v_event.event_id
        );

        if coalesce((v_result->>'accepted')::boolean, false) is not true then
          v_reason := coalesce(v_result->>'reason', 'transaction_customer_ownership_rejected');
          update public.paddle_webhook_events
            set processing_status = 'failed',
                last_error = left(v_reason, 1000)
            where event_id = v_event.event_id;
          v_quarantined := v_quarantined + 1;
          continue;
        end if;

      elsif v_event.event_type in (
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
        -- acknowledging it as processed here would lose a renewal reference.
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
            last_error = null,
            payload = jsonb_set(v_event.payload, '{data}', v_data - 'customer_email_hmac')
        where event_id = v_event.event_id;

      v_processed := v_processed + 1;
    exception
      when others then
        get stacked diagnostics v_error = message_text;

        if v_attempt_count >= 10 then
          update public.paddle_webhook_events
            set processing_status = 'failed',
                last_error = left(v_error, 1000),
                payload = jsonb_set(v_event.payload, '{data}', v_data - 'customer_email_hmac')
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
