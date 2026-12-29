-- Rollback-only metadata test for the separately reviewed FK index migration.
-- This test must run only on the isolated local/CI rehearsal databases.

begin;

do $fk_index_test$
declare
  v_expected record;
  v_table regclass;
  v_column_attnum smallint;
  v_index record;
begin
  if current_database() not in ('febily_full_sequence', 'febily_production_baseline')
    or current_user <> 'postgres'
  then
    raise exception 'Disposable-only test refused: expected postgres on febily_full_sequence or febily_production_baseline';
  end if;

  for v_expected in
    select * from (values
      ('public.subscriptions', 'user_id', 'subscriptions_user_id_idx'),
      ('public.business_calendar_oauth_states', 'business_id', 'business_calendar_oauth_states_business_id_idx'),
      ('public.business_calendar_oauth_states', 'owner_id', 'business_calendar_oauth_states_owner_id_idx'),
      ('public.vapi_call_reservations', 'business_id', 'vapi_call_reservations_business_id_idx')
    ) as expected(table_name, column_name, index_name)
  loop
    v_table := to_regclass(v_expected.table_name);
    if v_table is null then
      raise exception 'Required FK table % is missing', v_expected.table_name;
    end if;

    select a.attnum
      into v_column_attnum
    from pg_attribute a
    where a.attrelid = v_table
      and a.attname = v_expected.column_name
      and not a.attisdropped;

    if v_column_attnum is null then
      raise exception 'Required FK column %.% is missing',
        v_expected.table_name, v_expected.column_name;
    end if;

    select
      i.indexrelid,
      i.indisvalid,
      i.indisready,
      i.indisunique,
      i.indnatts,
      i.indnkeyatts,
      i.indpred is null as non_partial,
      i.indkey[0]::smallint as leading_attnum,
      am.amname as access_method
    into v_index
    from pg_index i
    join pg_class idx on idx.oid = i.indexrelid
    join pg_am am on am.oid = idx.relam
    where i.indrelid = v_table
      and idx.relname = v_expected.index_name;

    if v_index.indexrelid is null then
      raise exception 'Expected index % on % is missing',
        v_expected.index_name, v_expected.table_name;
    end if;

    if not v_index.indisvalid
      or not v_index.indisready
      or v_index.indisunique
      or v_index.indnatts <> 1
      or v_index.indnkeyatts <> 1
      or not v_index.non_partial
      or v_index.leading_attnum <> v_column_attnum
      or v_index.access_method <> 'btree'
    then
      raise exception 'Index % does not provide the expected single-column B-tree coverage for %.%',
        v_expected.index_name, v_expected.table_name, v_expected.column_name;
    end if;
  end loop;
end;
$fk_index_test$;

rollback;
