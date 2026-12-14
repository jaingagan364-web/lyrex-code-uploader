-- Febily staging-only regression test for Paddle webhook idempotency and ownership.
-- Verifies duplicate delivery claims, retry after a failed claim, verified owner
-- requirements, owner mismatch rejection, and stale subscription event protection.
-- Uses synthetic Paddle IDs and rolls every mutation back; no Paddle API request is made.

begin;

create temporary table febily_paddle_webhook_integrity_test (
  missing_owner_rejected boolean,
  missing_owner_not_inserted boolean,
  verified_owner_accepted boolean,
  linked_business_preserved boolean,
  wrong_owner_rejected boolean,
  wrong_owner_did_not_mutate boolean,
  stale_event_ignored boolean,
  stale_event_did_not_mutate boolean,
  first_event_claimed boolean,
  concurrent_duplicate_busy boolean,
  processed_event_deduplicated boolean,
  failed_event_reclaimed boolean,
  stale_processing_event_reclaimed boolean,
  stale_worker_cannot_overwrite_reclaimed_claim boolean,
  service_role_can_execute boolean,
  authenticated_cannot_execute boolean,
  anon_cannot_execute boolean,
  service_role_can_read_event_ledger boolean,
  authenticated_cannot_read_event_ledger boolean,
  anon_cannot_read_event_ledger boolean
);

do $$
declare
  v_fixture public.subscriptions%rowtype;
  v_subscription_id text := 'sub_febily_integrity_' || gen_random_uuid()::text;
  v_event_id text := 'evt_febily_integrity_' || gen_random_uuid()::text;
  v_stale_processing_event_id text := 'evt_febily_stale_processing_' || gen_random_uuid()::text;
  v_event_at timestamptz := now() + interval '10 seconds';
  v_period_start timestamptz := now() - interval '30 seconds';
  v_period_end timestamptz := now() + interval '30 days';
  v_missing_owner_result jsonb;
  v_create_result jsonb;
  v_wrong_owner_result jsonb;
  v_stale_result jsonb;
  v_saved public.subscriptions%rowtype;
  v_owner_business_count integer;
  v_owner_business_id uuid;
  v_event_claim_first text;
  v_event_claim_duplicate text;
  v_event_claim_processed text;
  v_event_claim_retry text;
  v_stale_processing_first_claim text;
  v_stale_processing_retry_claim text;
  v_stale_processing_old_claim_at timestamptz;
  v_stale_processing_new_claim_at timestamptz;
  v_stale_processing_stale_update_rows integer;
  v_stale_processing_current_status text;
  v_stale_worker_cannot_overwrite boolean;
  v_missing_owner_not_inserted boolean;
  v_linked_business_preserved boolean;
  v_wrong_owner_did_not_mutate boolean;
  v_stale_event_did_not_mutate boolean;
  v_service_role_can_execute boolean;
  v_authenticated_cannot_execute boolean;
  v_anon_cannot_execute boolean;
  v_service_role_can_read boolean;
  v_authenticated_cannot_read boolean;
  v_anon_cannot_read boolean;
begin
  select s.*
    into v_fixture
    from public.subscriptions s
    join public.businesses b on b.id = s.business_id and b.owner_id = s.user_id
    where s.paddle_subscription_id is not null
      and s.user_id is not null
      and s.business_id is not null
      and s.price_id is not null
    order by s.updated_at desc
    limit 1
    for update;

  if not found then
    raise exception 'No linked staging subscription with a verified owner and plan was found';
  end if;

  select count(*), (array_agg(id))[1]
    into v_owner_business_count, v_owner_business_id
    from public.businesses
    where owner_id = v_fixture.user_id;

  -- A new Paddle subscription without the signed checkout owner must be rejected
  -- and must not create an orphan row.
  v_missing_owner_result := public.apply_paddle_subscription_event(
    v_subscription_id,
    null,
    'ctm_febily_integrity_test',
    'active',
    v_fixture.price_id,
    v_period_start,
    v_period_end,
    v_event_at
  );

  select not exists (
    select 1 from public.subscriptions
    where paddle_subscription_id = v_subscription_id
  ) into v_missing_owner_not_inserted;

  if v_missing_owner_result->>'accepted' is distinct from 'false'
    or v_missing_owner_result->>'reason' is distinct from 'verified_owner_required'
    or not v_missing_owner_not_inserted
  then
    raise exception 'Unverified Paddle subscription owner was not rejected safely: %, inserted=%',
      v_missing_owner_result, not v_missing_owner_not_inserted;
  end if;

  -- A subscription carrying a server-verified owner may be created and linked
  -- only when that owner has exactly one business profile.
  v_create_result := public.apply_paddle_subscription_event(
    v_subscription_id,
    v_fixture.user_id,
    'ctm_febily_integrity_test',
    'active',
    v_fixture.price_id,
    v_period_start,
    v_period_end,
    v_event_at
  );

  select *
    into v_saved
    from public.subscriptions
    where paddle_subscription_id = v_subscription_id;

  if v_create_result->>'accepted' is distinct from 'true'
    or v_create_result->>'stale' is distinct from 'false'
    or not found
    or v_saved.user_id is distinct from v_fixture.user_id
  then
    raise exception 'Verified Paddle subscription owner was not accepted: %, row=%',
      v_create_result, v_saved.id;
  end if;

  v_linked_business_preserved :=
    (v_owner_business_count = 1 and v_saved.business_id = v_owner_business_id)
    or (v_owner_business_count <> 1 and v_saved.business_id is null);

  if not v_linked_business_preserved then
    raise exception 'Paddle subscription was linked to the wrong business: expected count %, expected ID %, saved ID %',
      v_owner_business_count, v_owner_business_id, v_saved.business_id;
  end if;

  -- A later event must not transfer an existing subscription to another owner.
  v_wrong_owner_result := public.apply_paddle_subscription_event(
    v_subscription_id,
    gen_random_uuid(),
    'ctm_febily_wrong_owner',
    'canceled',
    null,
    now() + interval '1 day',
    now() + interval '31 days',
    v_event_at + interval '1 second'
  );

  select *
    into v_saved
    from public.subscriptions
    where paddle_subscription_id = v_subscription_id;

  v_wrong_owner_did_not_mutate :=
    v_saved.user_id = v_fixture.user_id
    and v_saved.status = 'active'
    and v_saved.current_period_start = v_period_start
    and v_saved.current_period_end = v_period_end
    and v_saved.paddle_customer_id = 'ctm_febily_integrity_test';

  if v_wrong_owner_result->>'accepted' is distinct from 'false'
    or v_wrong_owner_result->>'reason' is distinct from 'owner_mismatch'
    or not v_wrong_owner_did_not_mutate
  then
    raise exception 'Wrong-owner Paddle event was not rejected without mutation: %, preserved=%',
      v_wrong_owner_result, v_wrong_owner_did_not_mutate;
  end if;

  -- An older event arriving after the accepted event must not replace the
  -- latest status, billing boundaries, price, or owner.
  v_stale_result := public.apply_paddle_subscription_event(
    v_subscription_id,
    v_fixture.user_id,
    'ctm_febily_stale_event',
    'canceled',
    null,
    v_period_start - interval '1 day',
    v_period_end - interval '1 day',
    v_event_at - interval '1 second'
  );

  select *
    into v_saved
    from public.subscriptions
    where paddle_subscription_id = v_subscription_id;

  v_stale_event_did_not_mutate :=
    v_saved.user_id = v_fixture.user_id
    and v_saved.status = 'active'
    and v_saved.current_period_start = v_period_start
    and v_saved.current_period_end = v_period_end
    and v_saved.paddle_customer_id = 'ctm_febily_integrity_test';

  if v_stale_result->>'accepted' is distinct from 'true'
    or v_stale_result->>'stale' is distinct from 'true'
    or not v_stale_event_did_not_mutate
  then
    raise exception 'Stale Paddle event changed the subscription: %, preserved=%',
      v_stale_result, v_stale_event_did_not_mutate;
  end if;

  -- Event claims are durable: first delivery is claimed, a concurrent duplicate
  -- sees busy, a processed duplicate is acknowledged, and a failed delivery can
  -- be reclaimed for retry.
  v_event_claim_first := public.claim_paddle_webhook_event(
    v_event_id, 'subscription.created', v_event_at
  );
  v_event_claim_duplicate := public.claim_paddle_webhook_event(
    v_event_id, 'subscription.created', v_event_at
  );

  update public.paddle_webhook_events
    set processing_status = 'processed',
        processed_at = now(),
        last_error = null
    where event_id = v_event_id;

  v_event_claim_processed := public.claim_paddle_webhook_event(
    v_event_id, 'subscription.created', v_event_at
  );

  update public.paddle_webhook_events
    set processing_status = 'failed',
        processed_at = null,
        last_error = 'synthetic retry test'
    where event_id = v_event_id;

  v_event_claim_retry := public.claim_paddle_webhook_event(
    v_event_id, 'subscription.created', v_event_at
  );

  if v_event_claim_first is distinct from 'claimed'
    or v_event_claim_duplicate is distinct from 'busy'
    or v_event_claim_processed is distinct from 'processed'
    or v_event_claim_retry is distinct from 'claimed'
  then
    raise exception 'Paddle webhook event idempotency failed: %, %, %, %',
      v_event_claim_first, v_event_claim_duplicate, v_event_claim_processed, v_event_claim_retry;
  end if;

  -- A worker can crash after claiming an event and before recording failure.
  -- A redelivery after the five-minute claim lease must reclaim that stale
  -- processing row rather than remain busy forever.
  v_stale_processing_first_claim := public.claim_paddle_webhook_event(
    v_stale_processing_event_id, 'subscription.updated', v_event_at
  );

  update public.paddle_webhook_events
    set received_at = now() - interval '6 minutes'
    where event_id = v_stale_processing_event_id
      and processing_status = 'processing';

  -- Capture the aged lease token as the original worker's ownership marker.
  select received_at
    into v_stale_processing_old_claim_at
    from public.paddle_webhook_events
    where event_id = v_stale_processing_event_id;

  v_stale_processing_retry_claim := public.claim_paddle_webhook_event(
    v_stale_processing_event_id, 'subscription.updated', v_event_at
  );

  select received_at
    into v_stale_processing_new_claim_at
    from public.paddle_webhook_events
    where event_id = v_stale_processing_event_id;

  -- Simulate the original slow worker returning after a second delivery has
  -- reclaimed the event. Its stale claim token must not change the new row.
  update public.paddle_webhook_events
    set processing_status = 'failed',
        last_error = 'stale worker must not overwrite current claim'
    where event_id = v_stale_processing_event_id
      and processing_status = 'processing'
      and received_at = v_stale_processing_old_claim_at;

  get diagnostics v_stale_processing_stale_update_rows = row_count;

  select processing_status
    into v_stale_processing_current_status
    from public.paddle_webhook_events
    where event_id = v_stale_processing_event_id;

  v_stale_worker_cannot_overwrite :=
    v_stale_processing_stale_update_rows = 0
    and v_stale_processing_new_claim_at > v_stale_processing_old_claim_at
    and v_stale_processing_current_status = 'processing';

  if v_stale_processing_first_claim is distinct from 'claimed'
    or v_stale_processing_retry_claim is distinct from 'claimed'
    or not v_stale_worker_cannot_overwrite
  then
    raise exception
      'Stale processing claim safety failed: first %, retry %, old %, new %, stale updates %, current status %',
      v_stale_processing_first_claim,
      v_stale_processing_retry_claim,
      v_stale_processing_old_claim_at,
      v_stale_processing_new_claim_at,
      v_stale_processing_stale_update_rows,
      v_stale_processing_current_status;
  end if;

  v_service_role_can_execute :=
    has_function_privilege(
      'service_role',
      'public.claim_paddle_webhook_event(text,text,timestamptz)',
      'EXECUTE'
    )
    and has_function_privilege(
      'service_role',
      'public.apply_paddle_subscription_event(text,uuid,text,text,text,timestamptz,timestamptz,timestamptz)',
      'EXECUTE'
    );

  v_authenticated_cannot_execute :=
    not has_function_privilege(
      'authenticated',
      'public.claim_paddle_webhook_event(text,text,timestamptz)',
      'EXECUTE'
    )
    and not has_function_privilege(
      'authenticated',
      'public.apply_paddle_subscription_event(text,uuid,text,text,text,timestamptz,timestamptz,timestamptz)',
      'EXECUTE'
    );

  v_anon_cannot_execute :=
    not has_function_privilege(
      'anon',
      'public.claim_paddle_webhook_event(text,text,timestamptz)',
      'EXECUTE'
    )
    and not has_function_privilege(
      'anon',
      'public.apply_paddle_subscription_event(text,uuid,text,text,text,timestamptz,timestamptz,timestamptz)',
      'EXECUTE'
    );

  v_service_role_can_read :=
    has_table_privilege('service_role', 'public.paddle_webhook_events', 'SELECT');

  v_authenticated_cannot_read :=
    not has_table_privilege('authenticated', 'public.paddle_webhook_events', 'SELECT');

  v_anon_cannot_read :=
    not has_table_privilege('anon', 'public.paddle_webhook_events', 'SELECT');

  if not v_service_role_can_execute
    or not v_authenticated_cannot_execute
    or not v_anon_cannot_execute
    or not v_service_role_can_read
    or not v_authenticated_cannot_read
    or not v_anon_cannot_read
  then
    raise exception 'Paddle webhook RPC or ledger permissions are unsafe';
  end if;

  insert into febily_paddle_webhook_integrity_test values (
    true,
    v_missing_owner_not_inserted,
    true,
    v_linked_business_preserved,
    true,
    v_wrong_owner_did_not_mutate,
    true,
    v_stale_event_did_not_mutate,
    v_event_claim_first = 'claimed',
    v_event_claim_duplicate = 'busy',
    v_event_claim_processed = 'processed',
    v_event_claim_retry = 'claimed',
    v_stale_processing_retry_claim = 'claimed',
    v_stale_worker_cannot_overwrite,
    v_service_role_can_execute,
    v_authenticated_cannot_execute,
    v_anon_cannot_execute,
    v_service_role_can_read,
    v_authenticated_cannot_read,
    v_anon_cannot_read
  );
end
$$;

select * from febily_paddle_webhook_integrity_test;

rollback;
