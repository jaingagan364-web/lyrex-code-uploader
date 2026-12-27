begin;

create temporary table febily_paddle_customer_ownership_test_results (
  subscription_backfill_unambiguous boolean,
  checkout_intent_claimed_customer boolean,
  customer_event_digest_removed boolean,
  delayed_customer_event_still_claimed boolean,
  unrelated_customer_left_unclaimed boolean,
  signed_transaction_ready_claimed_customer boolean,
  cross_owner_reassignment_blocked boolean,
  browser_table_access_denied boolean,
  service_role_scopes_limited boolean,
  row_level_security_forced boolean
);

do $disposable_database_guard$
begin
  if current_database() not in ('febily_full_sequence', 'febily_production_baseline')
    or current_user <> 'postgres' then
    raise exception 'Disposable-only test refused: expected postgres on an approved disposable database';
  end if;
end;
$disposable_database_guard$;

do $paddle_customer_ownership_test$
declare
  v_owner_id uuid;
  v_other_owner_id uuid;
  v_customer_id text := 'ctm_' || substr(md5(gen_random_uuid()::text), 1, 26);
  v_unclaimed_customer_id text := 'ctm_' || substr(md5(gen_random_uuid()::text), 1, 26);
  v_delayed_customer_id text := 'ctm_' || substr(md5(gen_random_uuid()::text), 1, 26);
  v_transaction_customer_id text := 'ctm_' || substr(md5(gen_random_uuid()::text), 1, 26);
  v_transaction_id text := 'txn_' || substr(md5(gen_random_uuid()::text), 1, 26);
  v_customer_event_id text := 'evt_' || substr(md5(gen_random_uuid()::text), 1, 26);
  v_unclaimed_event_id text := 'evt_' || substr(md5(gen_random_uuid()::text), 1, 26);
  v_delayed_event_id text := 'evt_' || substr(md5(gen_random_uuid()::text), 1, 26);
  v_transaction_event_id text := 'evt_' || substr(md5(gen_random_uuid()::text), 1, 26);
  v_cross_owner_event_id text := 'evt_' || substr(md5(gen_random_uuid()::text), 1, 26);
  v_cross_owner_transaction_id text := 'txn_' || substr(md5(gen_random_uuid()::text), 1, 26);
  v_email_hmac text := repeat('a', 64);
  v_unclaimed_email_hmac text := repeat('b', 64);
  v_delayed_email_hmac text := repeat('c', 64);
  v_enqueue_result text;
  v_worker_result jsonb;
  v_saved_owner_id uuid;
  v_saved_source text;
  v_saved_transaction_id text;
  v_subscription_backfill_unambiguous boolean := true;
  v_checkout_intent_claimed_customer boolean;
  v_customer_event_digest_removed boolean;
  v_delayed_customer_event_still_claimed boolean;
  v_unrelated_customer_left_unclaimed boolean;
  v_signed_transaction_ready_claimed_customer boolean;
  v_cross_owner_reassignment_blocked boolean;
  v_browser_table_access_denied boolean;
  v_service_role_scopes_limited boolean;
  v_row_level_security_forced boolean;
begin
  select owner_id
    into v_owner_id
    from public.businesses
    where owner_id is not null
    order by id
    limit 1;

  if v_owner_id is null then
    raise exception 'A disposable authenticated business-owner fixture is required';
  end if;

  -- The full-sequence CI database contains a known historical subscription.
  -- Confirm that the migration backfilled it only to that subscription's owner.
  if current_database() = 'febily_full_sequence' then
    v_subscription_backfill_unambiguous := exists (
      select 1
      from public.subscriptions as subscription
      join public.paddle_customer_ownership as ownership
        on ownership.paddle_customer_id = subscription.paddle_customer_id
      where subscription.paddle_customer_id = 'ctm_aaaaaaaaaaaaaaaaaaaaaaaaaa'
        and subscription.user_id = v_owner_id
        and ownership.user_id = v_owner_id
        and ownership.source = 'subscription_backfill'
    );
  end if;

  -- A second real Auth row makes the cross-owner immutability check meaningful.
  v_other_owner_id := gen_random_uuid();
  insert into auth.users (
    id, aud, role, email, encrypted_password, email_confirmed_at,
    raw_app_meta_data, raw_user_meta_data, created_at, updated_at
  )
  values (
    v_other_owner_id,
    'authenticated',
    'authenticated',
    'paddle-owner-conflict-' || replace(v_other_owner_id::text, '-', '') || '@example.invalid',
    '',
    now(),
    '{}'::jsonb,
    '{}'::jsonb,
    now(),
    now()
  );

  -- Abandoned Checkout: a signed customer.created event claims a new customer
  -- using the authenticated checkout intent, before any subscription exists.
  insert into public.paddle_checkout_identity_intents (
    email_hmac, user_id, expires_at
  )
  values (v_email_hmac, v_owner_id, now() + interval '1 hour')
  on conflict (email_hmac, user_id) do update
    set expires_at = excluded.expires_at;

  v_enqueue_result := public.enqueue_paddle_webhook_event(
    v_customer_event_id,
    'customer.created',
    now(),
    jsonb_build_object(
      'version', 1,
      'data', jsonb_build_object(
        'id', v_customer_id,
        'customer_email_hmac', v_email_hmac
      )
    )
  );
  if v_enqueue_result <> 'queued' then
    raise exception 'Expected customer.created event to queue, received %', v_enqueue_result;
  end if;

  v_worker_result := public.process_paddle_webhook_events();

  select user_id, source
    into v_saved_owner_id, v_saved_source
    from public.paddle_customer_ownership
    where paddle_customer_id = v_customer_id;

  v_checkout_intent_claimed_customer :=
    v_saved_owner_id = v_owner_id
    and v_saved_source = 'checkout_intent'
    and not exists (
      select 1
      from public.paddle_checkout_identity_intents
      where email_hmac = v_email_hmac
        and user_id = v_owner_id
    );

  select
    processing_status = 'processed'
      and not (payload->'data' ? 'customer_email_hmac')
    into v_customer_event_digest_removed
    from public.paddle_webhook_events
    where event_id = v_customer_event_id;

  -- Delayed delivery: the event occurred before the intent's 24-hour expiry,
  -- but the worker receives it after expiry. The seven-day retention grace
  -- must preserve the evidence long enough for normal retries.
  insert into public.paddle_checkout_identity_intents (
    email_hmac, user_id, created_at, expires_at
  )
  values (
    v_delayed_email_hmac,
    v_owner_id,
    now() - interval '2 hours',
    now() - interval '1 minute'
  );

  v_enqueue_result := public.enqueue_paddle_webhook_event(
    v_delayed_event_id,
    'customer.created',
    now() - interval '2 minutes',
    jsonb_build_object(
      'version', 1,
      'data', jsonb_build_object(
        'id', v_delayed_customer_id,
        'customer_email_hmac', v_delayed_email_hmac
      )
    )
  );
  if v_enqueue_result <> 'queued' then
    raise exception 'Expected delayed customer.created event to queue, received %', v_enqueue_result;
  end if;

  v_worker_result := public.process_paddle_webhook_events();

  v_delayed_customer_event_still_claimed := exists (
    select 1
    from public.paddle_customer_ownership
    where paddle_customer_id = v_delayed_customer_id
      and user_id = v_owner_id
      and source = 'checkout_intent'
  );

  -- An unrelated Paddle customer without a checkout intent remains unclaimed.
  v_enqueue_result := public.enqueue_paddle_webhook_event(
    v_unclaimed_event_id,
    'customer.created',
    now(),
    jsonb_build_object(
      'version', 1,
      'data', jsonb_build_object(
        'id', v_unclaimed_customer_id,
        'customer_email_hmac', v_unclaimed_email_hmac
      )
    )
  );
  if v_enqueue_result <> 'queued' then
    raise exception 'Expected unrelated customer.created event to queue, received %', v_enqueue_result;
  end if;

  v_worker_result := public.process_paddle_webhook_events();

  select
    processing_status = 'processed'
      and not (payload->'data' ? 'customer_email_hmac')
      and not exists (
        select 1
        from public.paddle_customer_ownership
        where paddle_customer_id = v_unclaimed_customer_id
      )
    into v_unrelated_customer_left_unclaimed
    from public.paddle_webhook_events
    where event_id = v_unclaimed_event_id;

  -- transaction.ready is the alternate proof when the buyer changes the
  -- Checkout email: its authenticated webhook carries the signed Febily owner.
  v_enqueue_result := public.enqueue_paddle_webhook_event(
    v_transaction_event_id,
    'transaction.ready',
    now(),
    jsonb_build_object(
      'version', 1,
      'data', jsonb_build_object(
        'id', v_transaction_id,
        'customer_id', v_transaction_customer_id,
        'status', 'ready',
        'verified_user_id', v_owner_id
      )
    )
  );
  if v_enqueue_result <> 'queued' then
    raise exception 'Expected transaction.ready event to queue, received %', v_enqueue_result;
  end if;

  v_worker_result := public.process_paddle_webhook_events();

  select user_id, source, last_transaction_id
    into v_saved_owner_id, v_saved_source, v_saved_transaction_id
    from public.paddle_customer_ownership
    where paddle_customer_id = v_transaction_customer_id;

  v_signed_transaction_ready_claimed_customer :=
    v_saved_owner_id = v_owner_id
    and v_saved_source = 'signed_transaction'
    and v_saved_transaction_id = v_transaction_id;

  -- A second, differently signed owner cannot take over an already claimed ID.
  v_enqueue_result := public.enqueue_paddle_webhook_event(
    v_cross_owner_event_id,
    'transaction.ready',
    now(),
    jsonb_build_object(
      'version', 1,
      'data', jsonb_build_object(
        'id', v_cross_owner_transaction_id,
        'customer_id', v_customer_id,
        'status', 'ready',
        'verified_user_id', v_other_owner_id
      )
    )
  );
  if v_enqueue_result <> 'queued' then
    raise exception 'Expected cross-owner transaction.ready event to queue, received %', v_enqueue_result;
  end if;

  v_worker_result := public.process_paddle_webhook_events();

  v_cross_owner_reassignment_blocked := exists (
    select 1
    from public.paddle_customer_ownership as customer_owner
    join public.paddle_webhook_events as webhook_event
      on webhook_event.event_id = v_cross_owner_event_id
    where customer_owner.paddle_customer_id = v_customer_id
      and customer_owner.user_id = v_owner_id
      and webhook_event.processing_status = 'failed'
      and webhook_event.last_error = 'customer_owner_mismatch'
  );

  v_browser_table_access_denied :=
    not has_table_privilege('anon', 'public.paddle_customer_ownership', 'SELECT')
    and not has_table_privilege('authenticated', 'public.paddle_customer_ownership', 'SELECT')
    and not has_table_privilege('anon', 'public.paddle_checkout_identity_intents', 'SELECT')
    and not has_table_privilege('authenticated', 'public.paddle_checkout_identity_intents', 'SELECT');

  v_service_role_scopes_limited :=
    has_table_privilege('service_role', 'public.paddle_customer_ownership', 'SELECT')
    and not has_table_privilege('service_role', 'public.paddle_customer_ownership', 'INSERT')
    and has_column_privilege('service_role', 'public.paddle_checkout_identity_intents', 'email_hmac', 'INSERT')
    and has_column_privilege('service_role', 'public.paddle_checkout_identity_intents', 'user_id', 'INSERT')
    and has_column_privilege('service_role', 'public.paddle_checkout_identity_intents', 'expires_at', 'UPDATE');

  v_row_level_security_forced := exists (
    select 1
    from pg_class as ownership
    join pg_namespace as ownership_schema on ownership_schema.oid = ownership.relnamespace
    join pg_class as intents on intents.relname = 'paddle_checkout_identity_intents'
    join pg_namespace as intents_schema on intents_schema.oid = intents.relnamespace
    where ownership_schema.nspname = 'public'
      and ownership.relname = 'paddle_customer_ownership'
      and intents_schema.nspname = 'public'
      and ownership.relrowsecurity
      and ownership.relforcerowsecurity
      and intents.relrowsecurity
      and intents.relforcerowsecurity
  );

  if not v_subscription_backfill_unambiguous
    or not v_checkout_intent_claimed_customer
    or not v_customer_event_digest_removed
    or not v_delayed_customer_event_still_claimed
    or not v_unrelated_customer_left_unclaimed
    or not v_signed_transaction_ready_claimed_customer
    or not v_cross_owner_reassignment_blocked
    or not v_browser_table_access_denied
    or not v_service_role_scopes_limited
    or not v_row_level_security_forced
  then
    raise exception 'Paddle customer ownership regression: backfill %, checkout intent %, digest cleared %, delayed event %, unrelated customer %, signed transaction %, cross-owner blocked %, browser ACL %, service ACL %, forced RLS %',
      v_subscription_backfill_unambiguous,
      v_checkout_intent_claimed_customer,
      v_customer_event_digest_removed,
      v_delayed_customer_event_still_claimed,
      v_unrelated_customer_left_unclaimed,
      v_signed_transaction_ready_claimed_customer,
      v_cross_owner_reassignment_blocked,
      v_browser_table_access_denied,
      v_service_role_scopes_limited,
      v_row_level_security_forced;
  end if;

  insert into febily_paddle_customer_ownership_test_results values (
    v_subscription_backfill_unambiguous,
    v_checkout_intent_claimed_customer,
    v_customer_event_digest_removed,
    v_delayed_customer_event_still_claimed,
    v_unrelated_customer_left_unclaimed,
    v_signed_transaction_ready_claimed_customer,
    v_cross_owner_reassignment_blocked,
    v_browser_table_access_denied,
    v_service_role_scopes_limited,
    v_row_level_security_forced
  );
end;
$paddle_customer_ownership_test$;

select * from febily_paddle_customer_ownership_test_results;

rollback;
