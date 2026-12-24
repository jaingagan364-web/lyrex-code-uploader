-- Rollback-only assertions for one business profile per authenticated owner.
-- Run only on the disposable PostgreSQL release rehearsal databases.

begin;

do $disposable_database_guard$
begin
  if current_database() not in ('febily_full_sequence', 'febily_production_baseline')
    or current_user <> 'postgres' then
    raise exception 'Disposable-only test refused: expected postgres on febily_full_sequence or febily_production_baseline';
  end if;
end;
$disposable_database_guard$;

do $business_owner_unique_test$
declare
  v_index regclass := to_regclass('public.businesses_owner_id_unique');
  v_index_definition text;
  v_owner_id uuid;
begin
  if v_index is null then
    raise exception 'Business owner uniqueness index is missing';
  end if;

  select pg_get_indexdef(v_index) into v_index_definition;
  if v_index_definition is distinct from
    'CREATE UNIQUE INDEX businesses_owner_id_unique ON public.businesses USING btree (owner_id)' then
    raise exception 'Business owner index does not uniquely cover owner_id: %', v_index_definition;
  end if;

  if exists (
    select 1
    from public.businesses
    where owner_id is not null
    group by owner_id
    having count(*) > 1
  ) then
    raise exception 'Duplicate business owners remain after the uniqueness migration';
  end if;

  select owner_id
    into v_owner_id
  from public.businesses
  where owner_id is not null
  order by id
  limit 1;

  if v_owner_id is null then
    raise exception 'A disposable business owner fixture is required';
  end if;

  begin
    insert into public.businesses (
      id, owner_id, business_name, business_type, timezone
    )
    values (
      gen_random_uuid(),
      v_owner_id,
      'Febily duplicate-owner uniqueness fixture',
      'salon',
      'UTC'
    );

    raise exception 'The business owner uniqueness index accepted a duplicate owner';
  exception
    when unique_violation then
      null;
  end;
end;
$business_owner_unique_test$;

rollback;
