-- Rollback-only tests for the durable Paddle webhook outbox and worker.
-- The scheduler cleanup must retain unrelated Supabase jobs' run history.
-- Uses synthetic Paddle identifiers and the existing CI business-owner fixture.
-- No Paddle API calls or hosted provider changes occur.

begin;

create temporary table febily_paddle_queue_test_results (
  duplicate_suppressed boolean,
  subscription_created boolean,
  initial_transaction_attached boolean,
  pre_creation_transaction_retried_and_applied boolean,
  newer_transaction_applied boolean,
  stale_transaction_rejected boolean,
  transient_failure_retried boolean,
  retry_limit_quarantined boolean,
  cron_schedule_present boolean,
  cron_owner_access boolean,
  cron_history_cleanup_present boolean,
  browser_roles_denied boolean,
  internal_worker_acl boolean
);

do $$
declare
  v_owner_id uuid;
  v_event_id text;
  v_result text;
  v_worker_result jsonb;
  v_subscription_id text := 'sub_febily_queue_' || gen_random_uuid()::text;
  v_created_transaction_id text := 'txn_febily_created_' || gen_random_uuid()::text;
  v_pre_creation_subscription_id text := 'sub_febily_precreation_' || gen_random_uuid()::text;
  v_pre_creation_transaction_id text := 'txn_febily_precreation_newer_' || gen_random_uuid()::text;
  v_pre_creation_created_transaction_id text := 'txn_febily_precreation_initial_' || gen_random_uuid()::text;
  v_pre_creation_event_id text;
  v_pre_creation_created_event_id text;
  v_pre_creation_transaction_retried_and_applied boolean;
  v_new_transaction_id text := 'txn_febily_queue_newer_' || gen_random_uuid()::text;
  v_stale_transaction_id text := 'txn_febily_stale_' || gen_random_uuid()::text;
  v_duplicate_suppressed boolean;
  v_subscription_created boolean;
  v_initial_transaction_attached boolean;
  v_newer_transaction_applied boolean;
  v_stale_transaction_rejected boolean;
  v_transient_failure_retried boolean;
  v_retry_limit_quarantined boolean;
  v_cron_schedule_present boolean;
  v_cron_owner_access boolean;
  v_cron_history_cleanup_present boolean;
  v_browser_roles_denied boolean;
  v_internal_worker_acl boolean;
  v_attempt integer;
  v_saved_transaction_id text;
  v_period_start timestamptz := now() - interval '1 minute';
  v_period_end timestamptz := now() + interval '29 days';
begin
  select owner_id into v_owner_id
    from public.businesses
    where owner_id is not null
    order by id
    limit 1;

  if v_owner_id is null then
    raise exception 'A business owner fixture is required for Paddle queue tests';
  end if;

  v_event_id := 'evt_febily_queue_created_' || gen_random_uuid()::text;

  v_result := public.enqueue_paddle_webhook_event(
    v_event_id,
    'subscription.created',
    now() - interval '2 minutes',
    jsonb_build_object(
      'version', 1,
      'data', jsonb_build_object(
        'id', v_subscription_id,
        'customer_id', 'ctm_febily_queue_test',
        'transaction_id', v_created_transaction_id,
        'status', 'active',
        'verified_user_id', v_owner_id,
        'price_id', 'pri_febily_queue_test',
        'current_period_start', v_period_start,
        'current_period_end', v_period_end
      )
    )
  );

  if v_result <> 'queued' then
    raise exception 'Expected first event to queue, received %', v_result;
  end if;

  v_result := public.enqueue_paddle_webhook_event(
    v_event_id,
    'subscription.created',
    now() - interval '2 minutes',
    jsonb_build_object('version', 1, 'data', jsonb_build_object('id', 'ignored_duplicate'))
  );
  v_duplicate_suppressed := v_result = 'duplicate';

  v_worker_result := public.process_paddle_webhook_events();

  select exists (
    select 1 from public.subscriptions
    where paddle_subscription_id = v_subscription_id
      and user_id = v_owner_id
      and business_id is not null
      and current_period_start = v_period_start
      and current_period_end = v_period_end
  ) into v_subscription_created;

  select exists (
    select 1 from public.subscriptions
    where paddle_subscription_id = v_subscription_id
      and paddle_transaction_id = v_created_transaction_id
  ) into v_initial_transaction_attached;

  if not v_duplicate_suppressed or not v_subscription_created or not v_initial_transaction_attached then
    raise exception 'Initial queue processing/duplicate test failed: %, %, %, worker=%',
      v_duplicate_suppressed, v_subscription_created, v_initial_transaction_attached, v_worker_result;
  end if;

  -- Force the transaction.completed delivery to precede subscription.created.
  -- The worker must retry it, then apply it after the subscription exists.
  v_pre_creation_event_id := 'evt_febily_precreation_transaction_' || gen_random_uuid()::text;
  v_result := public.enqueue_paddle_webhook_event(
    v_pre_creation_event_id,
    'transaction.completed',
    now() - interval '40 seconds',
    jsonb_build_object(
      'version', 1,
      'data', jsonb_build_object(
        'id', v_pre_creation_transaction_id,
        'subscription_id', v_pre_creation_subscription_id,
        'customer_id', 'ctm_febily_precreation_test',
        'verified_user_id', v_owner_id
      )
    )
  );
  perform public.process_paddle_webhook_events();

  select processing_status = 'queued' and attempt_count = 1
    into v_pre_creation_transaction_retried_and_applied
    from public.paddle_webhook_events
    where event_id = v_pre_creation_event_id;

  if not coalesce(v_pre_creation_transaction_retried_and_applied, false) then
    raise exception 'Transaction event received before subscription.created was not kept queued for retry';
  end if;

  v_pre_creation_created_event_id := 'evt_febily_precreation_subscription_' || gen_random_uuid()::text;
  v_result := public.enqueue_paddle_webhook_event(
    v_pre_creation_created_event_id,
    'subscription.created',
    now() - interval '50 seconds',
    jsonb_build_object(
      'version', 1,
      'data', jsonb_build_object(
        'id', v_pre_creation_subscription_id,
        'customer_id', 'ctm_febily_precreation_test',
        'transaction_id', v_pre_creation_created_transaction_id,
        'status', 'active',
        'verified_user_id', v_owner_id,
        'price_id', 'pri_febily_queue_test',
        'current_period_start', v_period_start,
        'current_period_end', v_period_end
      )
    )
  );

  if v_result <> 'queued' then
    raise exception 'Expected delayed subscription.created event to queue, received %', v_result;
  end if;

  update public.paddle_webhook_events
    set available_at = now()
    where event_id = v_pre_creation_event_id
      and processing_status = 'queued';
  perform public.process_paddle_webhook_events();

  select exists (
    select 1
    from public.paddle_webhook_events transaction_event
    join public.paddle_webhook_events creation_event
      on creation_event.event_id = v_pre_creation_created_event_id
    join public.subscriptions subscription
      on subscription.paddle_subscription_id = v_pre_creation_subscription_id
    where transaction_event.event_id = v_pre_creation_event_id
      and transaction_event.processing_status = 'processed'
      and transaction_event.attempt_count = 2
      and creation_event.processing_status = 'processed'
      and subscription.paddle_transaction_id = v_pre_creation_transaction_id
  ) into v_pre_creation_transaction_retried_and_applied;

  v_result := public.enqueue_paddle_webhook_event(
    'evt_febily_queue_newer_' || gen_random_uuid()::text,
    'transaction.completed',
    now() - interval '30 seconds',
    jsonb_build_object(
      'version', 1,
      'data', jsonb_build_object(
        'id', v_new_transaction_id,
        'subscription_id', v_subscription_id,
        'customer_id', 'ctm_febily_queue_test',
        'verified_user_id', v_owner_id
      )
    )
  );
  perform public.process_paddle_webhook_events();

  select paddle_transaction_id into v_saved_transaction_id
    from public.subscriptions
    where paddle_subscription_id = v_subscription_id;
  v_newer_transaction_applied := v_saved_transaction_id = v_new_transaction_id;

  v_result := public.enqueue_paddle_webhook_event(
    'evt_febily_queue_stale_' || gen_random_uuid()::text,
    'transaction.completed',
    now() - interval '3 minutes',
    jsonb_build_object(
      'version', 1,
      'data', jsonb_build_object(
        'id', v_stale_transaction_id,
        'subscription_id', v_subscription_id,
        'customer_id', 'ctm_febily_queue_test',
        'verified_user_id', v_owner_id
      )
    )
  );
  perform public.process_paddle_webhook_events();

  select paddle_transaction_id into v_saved_transaction_id
    from public.subscriptions
    where paddle_subscription_id = v_subscription_id;
  v_stale_transaction_rejected := v_saved_transaction_id = v_new_transaction_id;

  v_event_id := 'evt_febily_queue_retry_' || gen_random_uuid()::text;
  v_result := public.enqueue_paddle_webhook_event(
    v_event_id,
    'subscription.updated',
    now(),
    jsonb_build_object(
      'version', 1,
      'data', jsonb_build_object(
        'id', v_subscription_id,
        'status', 'active',
        'verified_user_id', v_owner_id,
        'price_id', 'pri_febily_queue_test',
        'current_period_start', 'not-a-timestamp',
        'current_period_end', v_period_end
      )
    )
  );
  perform public.process_paddle_webhook_events();

  select processing_status = 'queued' and attempt_count = 1
    into v_transient_failure_retried
    from public.paddle_webhook_events
    where event_id = v_event_id;

  for v_attempt in 2..10 loop
    update public.paddle_webhook_events
      set available_at = now()
      where event_id = v_event_id;
    perform public.process_paddle_webhook_events();
  end loop;

  select processing_status = 'failed' and attempt_count = 10
    into v_retry_limit_quarantined
    from public.paddle_webhook_events
    where event_id = v_event_id;

  select exists (
    select 1 from cron.job
    where jobname = 'febily-paddle-webhook-processor'
      and schedule = '30 seconds'
      and username = 'postgres'
  ) into v_cron_schedule_present;

  select exists (
    select 1 from cron.job
    where jobname = 'febily-paddle-cron-history-cleanup'
      and schedule = '0 3 * * *'
      and username = 'postgres'
      and command like '%delete from cron.job_run_details%'
      and command like '%where jobid in%'
      and command like '%febily-paddle-webhook-processor%'
      and command like '%febily-paddle-cron-history-cleanup%'
      and command like '%14 days%'
  ) into v_cron_history_cleanup_present;

  v_cron_owner_access :=
    has_schema_privilege('postgres', 'cron', 'USAGE')
    and has_table_privilege('postgres', 'cron.job', 'SELECT')
    and has_table_privilege('postgres', 'cron.job', 'INSERT')
    and has_table_privilege('postgres', 'cron.job', 'UPDATE');

  v_browser_roles_denied :=
    not has_function_privilege('anon',
      'public.enqueue_paddle_webhook_event(text,text,timestamptz,jsonb)', 'EXECUTE')
    and not has_function_privilege('authenticated',
      'public.enqueue_paddle_webhook_event(text,text,timestamptz,jsonb)', 'EXECUTE')
    and not has_function_privilege('anon',
      'public.process_paddle_webhook_events()', 'EXECUTE')
    and not has_function_privilege('authenticated',
      'public.process_paddle_webhook_events()', 'EXECUTE')
    and not has_function_privilege('service_role',
      'public.process_paddle_webhook_events()', 'EXECUTE');

  -- The database worker and its transaction-reference helper execute as the
  -- postgres-owned SECURITY DEFINER functions only; the service-role client
  -- may enqueue events but cannot invoke or bypass the background processor.
  v_internal_worker_acl :=
    has_function_privilege('postgres',
      'public.process_paddle_webhook_events()', 'EXECUTE')
    and has_function_privilege('postgres',
      'public.apply_paddle_transaction_reference(text,text,text,uuid,timestamptz,boolean)', 'EXECUTE')
    and not has_function_privilege('anon',
      'public.apply_paddle_transaction_reference(text,text,text,uuid,timestamptz,boolean)', 'EXECUTE')
    and not has_function_privilege('authenticated',
      'public.apply_paddle_transaction_reference(text,text,text,uuid,timestamptz,boolean)', 'EXECUTE')
    and not has_function_privilege('service_role',
      'public.apply_paddle_transaction_reference(text,text,text,uuid,timestamptz,boolean)', 'EXECUTE')
    and not has_function_privilege('service_role',
      'public.process_paddle_webhook_events()', 'EXECUTE');

  if not v_pre_creation_transaction_retried_and_applied
    or not v_newer_transaction_applied
    or not v_stale_transaction_rejected
    or not v_transient_failure_retried
    or not v_retry_limit_quarantined
    or not v_cron_schedule_present
    or not v_cron_owner_access
    or not v_cron_history_cleanup_present
    or not v_browser_roles_denied
    or not v_internal_worker_acl
  then
    raise exception 'Paddle queue regression failed: pre-creation retry %, newer %, stale %, retry %, quarantine %, processor cron %, cron owner access %, cron cleanup %, browser ACL %, internal worker ACL %',
      v_pre_creation_transaction_retried_and_applied,
      v_newer_transaction_applied,
      v_stale_transaction_rejected,
      v_transient_failure_retried,
      v_retry_limit_quarantined,
      v_cron_schedule_present,
      v_cron_owner_access,
      v_cron_history_cleanup_present,
      v_browser_roles_denied,
      v_internal_worker_acl;
  end if;

  insert into febily_paddle_queue_test_results values (
    v_duplicate_suppressed,
    v_subscription_created,
    v_initial_transaction_attached,
    v_pre_creation_transaction_retried_and_applied,
    v_newer_transaction_applied,
    v_stale_transaction_rejected,
    v_transient_failure_retried,
    v_retry_limit_quarantined,
    v_cron_schedule_present,
    v_cron_owner_access,
    v_cron_history_cleanup_present,
    v_browser_roles_denied,
    v_internal_worker_acl
  );
end
$$;

select * from febily_paddle_queue_test_results;

rollback;
