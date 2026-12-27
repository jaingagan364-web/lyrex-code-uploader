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
    raise exception 'Disposable-only test refused: expected postgres on febily_full_sequence or febily_production_baseline';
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
  v_subscription_backfill_unambiguous boolean;
  v_checkout_intent_claimed_customer boolean;
  v_customer_event_digest_removed boolean;
  v_delayed_customer_event_still_claimed boolean;
  v_unrelated_customer_left_unclaimed boolean;
  v_signed_transaction_ready_claimed_customer boolean;
  v_cross_owner_reassignment_blocked boolean;
  v_browser_table_access_denied boolean;
  v_service_role_scopes_limited boolean;
  v_row_level_security_forced boolean;
  v_saved_owner_id uuid;
  v_saved_source text;
  v_saved_transaction_id text;
begin
  select owner_id into v_owner_id
    from public.businesses
    where owner_id is not null
    order by id
    limit 1;

  if v_owner_id is null then
    raise exception 'A real disposable authenticated business-owner fixture is required';
  end if;

  -- Create a second disposable Auth identity so database-level owner
  -- immutability is exercised even on a one-customer Production clone.
  v_other_owner_id := gen_random_uuid();
  insert into auth.users (id) values (v_other_owner_id);

  select
    not exists (
      select 1
      from (
        select
          paddle_customer_id,
          min(user_id::text)::uuid as owner_id
        from public.subscriptions
        where paddle_customer_id ~ '^ctm_[a-z0-9]{26}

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
    raise exception 'Expected customer.created identity event to queue, received %', v_enqueue_result;
  end if;

  v_worker_result := public.process_paddle_webhook_events();

  select user_id, source into v_saved_owner_id, v_saved_source
    from public.paddle_customer_ownership
    where paddle_customer_id = v_customer_id;

  v_checkout_intent_claimed_customer :=
    v_saved_owner_id = v_owner_id
    and v_saved_source = 'checkout_intent'
    and not exists (
      select 1 from public.paddle_checkout_identity_intents
      where email_hmac = v_email_hmac and user_id = v_owner_id
    );

  select
    processing_status = 'processed'
    and not (payload->'data' ? 'customer_email_hmac')
  into v_customer_event_digest_removed
  from public.paddle_webhook_events
  where event_id = v_customer_event_id;

  -- The signed provider event occurred before intent expiry but arrived at
  -- the worker after expiry. Retention grace lets normal queue retry finish.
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

  select exists (
    select 1 from public.paddle_customer_ownership
    where paddle_customer_id = v_delayed_customer_id
      and user_id = v_owner_id
      and source = 'checkout_intent'
  ) into v_delayed_customer_event_still_claimed;

  -- An event without a live intent must never claim its customer.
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
      select 1 from public.paddle_customer_ownership
      where paddle_customer_id = v_unclaimed_customer_id
    )
  into v_unrelated_customer_left_unclaimed
  from public.paddle_webhook_events
  where event_id = v_unclaimed_event_id;

  -- transaction.ready is the fallback proof if Checkout's email was edited:
  -- the Paddle-signed event carries the transaction's authenticated custom_data.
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

  -- A second signed transaction naming another Febily owner must be
  -- quarantined while the original customer's owner remains unchanged.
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

  select
    not has_table_privilege('anon', 'public.paddle_customer_ownership', 'SELECT')
    and not has_table_privilege('authenticated', 'public.paddle_customer_ownership', 'SELECT')
    and not has_table_privilege('anon', 'public.paddle_checkout_identity_intents', 'SELECT')
    and not has_table_privilege('authenticated', 'public.paddle_checkout_identity_intents', 'SELECT')
  into v_browser_table_access_denied;

  select
    has_table_privilege('service_role', 'public.paddle_customer_ownership', 'SELECT')
    and not has_table_privilege('service_role', 'public.paddle_customer_ownership', 'INSERT')
    and has_column_privilege('service_role', 'public.paddle_checkout_identity_intents', 'email_hmac', 'INSERT')
    and has_column_privilege('service_role', 'public.paddle_checkout_identity_intents', 'user_id', 'INSERT')
    and has_column_privilege('service_role', 'public.paddle_checkout_identity_intents', 'expires_at', 'UPDATE')
  into v_service_role_scopes_limited;

  select
    ownership.relrowsecurity
    and ownership.relforcerowsecurity
    and intents.relrowsecurity
    and intents.relforcerowsecurity
  into v_row_level_security_forced
  from pg_class as ownership
  join pg_namespace as ownership_schema on ownership_schema.oid = ownership.relnamespace
  join pg_class as intents on intents.relname = 'paddle_checkout_identity_intents'
  join pg_namespace as intents_schema on intents_schema.oid = intents.relnamespace
  where ownership_schema.nspname = 'public'
    and ownership.relname = 'paddle_customer_ownership'
    and intents_schema.nspname = 'public';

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
    raise exception 'Paddle customer ownership regression: safe backfill %, checkout intent %, digest cleared %, delayed event %, unrelated unclaimed %, signed transaction %, cross-owner blocked %, browser ACL %, service ACL %, forced RLS %',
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
end
$paddle_customer_ownership_test$;

select * from febily_paddle_customer_ownership_test_results;

rollback;

        group by paddle_customer_id
        having count(distinct user_id) = 1
           and count(*) filter (where user_id is null) = 0
      ) as safe_existing
      left join public.paddle_customer_ownership as mapping
        on mapping.paddle_customer_id = safe_existing.paddle_customer_id
      where mapping.user_id is distinct from safe_existing.owner_id
    )
    and (
      current_database() <> 'febily_full_sequence'
      or (
        exists (
          select 1 from public.subscriptions
          where paddle_customer_id = 'ctm_aaaaaaaaaaaaaaaaaaaaaaaaaa'
        )
        and exists (
          select 1 from public.paddle_customer_ownership
          where paddle_customer_id = 'ctm_aaaaaaaaaaaaaaaaaaaaaaaaaa'
            and user_id = v_owner_id
            and source = 'subscription_backfill'
        )
      )
    )
  into v_subscription_backfill_unambiguous;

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
    raise exception 'Expected customer.created identity event to queue, received %', v_enqueue_result;
  end if;

  v_worker_result := public.process_paddle_webhook_events();

  select user_id, source into v_saved_owner_id, v_saved_source
    from public.paddle_customer_ownership
    where paddle_customer_id = v_customer_id;

  v_checkout_intent_claimed_customer :=
    v_saved_owner_id = v_owner_id
    and v_saved_source = 'checkout_intent'
    and not exists (
      select 1 from public.paddle_checkout_identity_intents
      where email_hmac = v_email_hmac and user_id = v_owner_id
    );

  select
    processing_status = 'processed'
    and not (payload->'data' ? 'customer_email_hmac')
  into v_customer_event_digest_removed
  from public.paddle_webhook_events
  where event_id = v_customer_event_id;

  -- An event without a live intent must never claim its customer.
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
      select 1 from public.paddle_customer_ownership
      where paddle_customer_id = v_unclaimed_customer_id
    )
  into v_unrelated_customer_left_unclaimed
  from public.paddle_webhook_events
  where event_id = v_unclaimed_event_id;

  -- transaction.ready is the fallback proof if Checkout's email was edited:
  -- the Paddle-signed event carries the transaction's authenticated custom_data.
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

  -- A second signed transaction naming another Febily owner must be
  -- quarantined while the original customer's owner remains unchanged.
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

  select
    mapping.user_id = v_owner_id
      and event.processing_status = 'failed'
      and event.last_error = 'customer_owner_mismatch'
  into v_cross_owner_reassignment_blocked
  from public.paddle_customer_ownership as mapping
  join public.paddle_webhook_events as event
    on event.event_id = v_cross_owner_event_id
  where mapping.paddle_customer_id = v_customer_id;

  select
    not has_table_privilege('anon', 'public.paddle_customer_ownership', 'SELECT')
    and not has_table_privilege('authenticated', 'public.paddle_customer_ownership', 'SELECT')
    and not has_table_privilege('anon', 'public.paddle_checkout_identity_intents', 'SELECT')
    and not has_table_privilege('authenticated', 'public.paddle_checkout_identity_intents', 'SELECT')
  into v_browser_table_access_denied;

  select
    has_table_privilege('service_role', 'public.paddle_customer_ownership', 'SELECT')
    and not has_table_privilege('service_role', 'public.paddle_customer_ownership', 'INSERT')
    and has_column_privilege('service_role', 'public.paddle_checkout_identity_intents', 'email_hmac', 'INSERT')
    and has_column_privilege('service_role', 'public.paddle_checkout_identity_intents', 'user_id', 'INSERT')
    and has_column_privilege('service_role', 'public.paddle_checkout_identity_intents', 'expires_at', 'UPDATE')
  into v_service_role_scopes_limited;

  select
    ownership.relrowsecurity
    and ownership.relforcerowsecurity
    and intents.relrowsecurity
    and intents.relforcerowsecurity
  into v_row_level_security_forced
  from pg_class as ownership
  join pg_namespace as ownership_schema on ownership_schema.oid = ownership.relnamespace
  join pg_class as intents on intents.relname = 'paddle_checkout_identity_intents'
  join pg_namespace as intents_schema on intents_schema.oid = intents.relnamespace
  where ownership_schema.nspname = 'public'
    and ownership.relname = 'paddle_customer_ownership'
    and intents_schema.nspname = 'public';

  if not v_subscription_backfill_unambiguous
    or not v_checkout_intent_claimed_customer
    or not v_customer_event_digest_removed
    or not v_unrelated_customer_left_unclaimed
    or not v_signed_transaction_ready_claimed_customer
    or not v_cross_owner_reassignment_blocked
    or not v_browser_table_access_denied
    or not v_service_role_scopes_limited
    or not v_row_level_security_forced
  then
    raise exception 'Paddle customer ownership regression: safe backfill %, checkout intent %, digest cleared %, unrelated unclaimed %, signed transaction %, cross-owner blocked %, browser ACL %, service ACL %, forced RLS %',
      v_subscription_backfill_unambiguous,
      v_checkout_intent_claimed_customer,
      v_customer_event_digest_removed,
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
    v_unrelated_customer_left_unclaimed,
    v_signed_transaction_ready_claimed_customer,
    v_cross_owner_reassignment_blocked,
    v_browser_table_access_denied,
    v_service_role_scopes_limited,
    v_row_level_security_forced
  );
end
$paddle_customer_ownership_test$;

select * from febily_paddle_customer_ownership_test_results;

rollback;
