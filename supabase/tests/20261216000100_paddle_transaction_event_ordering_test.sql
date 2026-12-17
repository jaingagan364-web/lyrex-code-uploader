-- Febily staging-only regression for out-of-order Paddle transaction events.
-- Uses one existing linked staging subscription and synthetic transaction IDs.
-- All row changes are rolled back; no Paddle API calls are made.

begin;

create temporary table febily_paddle_transaction_ordering_test (
  first_reference_applied boolean,
  newer_reference_applied boolean,
  older_event_rejected boolean,
  equal_timestamp_rejected boolean,
  delayed_creation_event_cannot_overwrite_newer_reference boolean,
  final_reference_is_newest boolean
);

do $$
declare
  v_subscription public.subscriptions%rowtype;
  v_created_at timestamptz := now() - interval '3 minutes';
  v_renewal_at timestamptz := now() - interval '1 minute';
  v_stale_at timestamptz := now() - interval '2 minutes';
  v_first_rows integer;
  v_newer_rows integer;
  v_stale_rows integer;
  v_equal_rows integer;
  v_creation_rows integer;
  v_saved_transaction_id text;
  v_saved_event_at timestamptz;
  v_first_reference_applied boolean;
  v_newer_reference_applied boolean;
  v_older_event_rejected boolean;
  v_equal_timestamp_rejected boolean;
  v_delayed_creation_event_cannot_overwrite_newer_reference boolean;
  v_final_reference_is_newest boolean;
begin
  select s.*
    into v_subscription
    from public.subscriptions s
    join public.businesses b on b.id = s.business_id and b.owner_id = s.user_id
    where s.paddle_subscription_id is not null
      and s.user_id is not null
      and s.business_id is not null
    order by s.updated_at desc
    limit 1
    for update;

  if not found then
    raise exception 'No linked Febily-Staging Paddle subscription is available for this test';
  end if;

  -- Start from a synthetic legacy/new-subscription state with no transaction
  -- reference or ordering timestamp. This reset exists only inside this
  -- rollback-only test transaction.
  update public.subscriptions
    set paddle_transaction_id = null,
        paddle_transaction_event_occurred_at = null
    where id = v_subscription.id;

  -- subscription.created may fill the initial transaction reference.
  update public.subscriptions
    set paddle_transaction_id = 'txn_febily_created_' || gen_random_uuid()::text,
        paddle_transaction_event_occurred_at = v_created_at
    where id = v_subscription.id
      and paddle_transaction_id is null
      and paddle_transaction_event_occurred_at is null;

  get diagnostics v_first_rows = row_count;
  v_first_reference_applied := v_first_rows = 1;

  -- A later transaction event replaces the creation transaction reference.
  update public.subscriptions
    set paddle_transaction_id = 'txn_febily_renewal_' || gen_random_uuid()::text,
        paddle_transaction_event_occurred_at = v_renewal_at
    where id = v_subscription.id
      and (
        paddle_transaction_event_occurred_at is null
        or paddle_transaction_event_occurred_at < v_renewal_at
      );

  get diagnostics v_newer_rows = row_count;
  v_newer_reference_applied := v_newer_rows = 1;

  -- An older event delivered late must not overwrite the newer renewal ID.
  update public.subscriptions
    set paddle_transaction_id = 'txn_febily_stale_' || gen_random_uuid()::text,
        paddle_transaction_event_occurred_at = v_stale_at
    where id = v_subscription.id
      and (
        paddle_transaction_event_occurred_at is null
        or paddle_transaction_event_occurred_at < v_stale_at
      );

  get diagnostics v_stale_rows = row_count;
  v_older_event_rejected := v_stale_rows = 0;

  -- A delayed subscription.created event is older than the renewal and must
  -- not replace it, even though that code path normally only fills NULL IDs.
  update public.subscriptions
    set paddle_transaction_id = 'txn_febily_delayed_created_' || gen_random_uuid()::text,
        paddle_transaction_event_occurred_at = v_created_at
    where id = v_subscription.id
      and paddle_transaction_id is null
      and (
        paddle_transaction_event_occurred_at is null
        or paddle_transaction_event_occurred_at < v_created_at
      );

  get diagnostics v_creation_rows = row_count;
  v_delayed_creation_event_cannot_overwrite_newer_reference := v_creation_rows = 0;

  -- Equal event timestamps are treated as already applied, preventing replay
  -- from rewriting the reference when the occurrence-time ordering is tied.
  update public.subscriptions
    set paddle_transaction_id = 'txn_febily_equal_' || gen_random_uuid()::text
    where id = v_subscription.id
      and paddle_transaction_event_occurred_at < v_renewal_at;

  get diagnostics v_equal_rows = row_count;
  v_equal_timestamp_rejected := v_equal_rows = 0;

  select paddle_transaction_id, paddle_transaction_event_occurred_at
    into v_saved_transaction_id, v_saved_event_at
    from public.subscriptions
    where id = v_subscription.id;

  v_final_reference_is_newest :=
    v_saved_transaction_id like 'txn_febily_renewal_%'
    and v_saved_event_at = v_renewal_at;

  if not v_first_reference_applied
    or not v_newer_reference_applied
    or not v_older_event_rejected
    or not v_equal_timestamp_rejected
    or not v_delayed_creation_event_cannot_overwrite_newer_reference
    or not v_final_reference_is_newest
  then
    raise exception
      'Paddle transaction ordering regression failed: first %, newer %, stale %, equal %, delayed creation %, final %, value % at %',
      v_first_reference_applied,
      v_newer_reference_applied,
      v_older_event_rejected,
      v_equal_timestamp_rejected,
      v_delayed_creation_event_cannot_overwrite_newer_reference,
      v_final_reference_is_newest,
      v_saved_transaction_id,
      v_saved_event_at;
  end if;

  insert into febily_paddle_transaction_ordering_test values (
    v_first_reference_applied,
    v_newer_reference_applied,
    v_older_event_rejected,
    v_equal_timestamp_rejected,
    v_delayed_creation_event_cannot_overwrite_newer_reference,
    v_final_reference_is_newest
  );
end
$$;

select * from febily_paddle_transaction_ordering_test;

rollback;
