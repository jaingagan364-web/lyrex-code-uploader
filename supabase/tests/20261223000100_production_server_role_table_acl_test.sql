-- Rollback-only assertions for the Production server-role table ACL migration.
-- This test must run only on an isolated disposable database.

begin;

do $acl_test$
declare
  v_table text;
  v_privilege text;
  v_allowed text[];
  v_expected record;
  v_rel regclass;
  v_table_privileges text[] := ARRAY[
    'SELECT','INSERT','UPDATE','DELETE','TRUNCATE','REFERENCES','TRIGGER'
  ]::text[];
  v_non_read_table_privileges text[] := ARRAY[
    'INSERT','UPDATE','DELETE','TRUNCATE','REFERENCES','TRIGGER'
  ]::text[];
begin
  -- PostgreSQL 17 introduced MAINTAIN. Keep the test compatible with older
  -- CI targets while asserting the PG17 privilege on Production's major version.
  if current_setting('server_version_num')::integer >= 170000 then
    v_table_privileges := array_append(v_table_privileges, 'MAINTAIN');
    v_non_read_table_privileges := array_append(v_non_read_table_privileges, 'MAINTAIN');
  end if;
  -- Every application table remains protected by RLS, and no PUBLIC/anon
  -- table ACL is carried into the release schema.
  for v_table in
    select unnest(array[
      'businesses',
      'subscriptions',
      'paddle_webhook_events',
      'business_calendar_connections',
      'business_calendar_oauth_states',
      'business_calendar_booking_holds',
      'business_vapi_phone_numbers',
      'vapi_call_usage',
      'vapi_call_reservations',
      'legal_policy_acceptances'
    ])
  loop
    v_rel := to_regclass(format('public.%I', v_table));
    if v_rel is null then
      raise exception 'Expected table public.% is missing', v_table;
    end if;

    if not (select relrowsecurity from pg_class where oid = v_rel) then
      raise exception 'RLS is disabled on public.%', v_table;
    end if;

    if exists (
      select 1
      from aclexplode(coalesce(
        (select relacl from pg_class where oid = v_rel),
        acldefault('r', (select relowner from pg_class where oid = v_rel))
      )) a
      where a.grantee = 0
    ) then
      raise exception 'PUBLIC retains a direct table ACL on public.%', v_table;
    end if;

    foreach v_privilege in array v_table_privileges
    loop
      if has_table_privilege('anon', v_rel, v_privilege) then
        raise exception 'anon retains % on public.%', v_privilege, v_table;
      end if;
    end loop;
  end loop;

  -- Authenticated users may read only their own business/subscription rows
  -- through the existing RLS policies. They receive no direct write privileges.
  if not has_table_privilege('authenticated', 'public.businesses', 'SELECT')
    or not has_table_privilege('authenticated', 'public.subscriptions', 'SELECT')
  then
    raise exception 'Authenticated owner SELECT access was removed';
  end if;

  foreach v_table in array array[
    'paddle_webhook_events',
    'business_calendar_connections',
    'business_calendar_oauth_states',
    'business_calendar_booking_holds',
    'business_vapi_phone_numbers',
    'vapi_call_usage',
    'vapi_call_reservations',
    'legal_policy_acceptances'
  ]
  loop
    foreach v_privilege in array v_table_privileges
    loop
      if has_table_privilege('authenticated', format('public.%I', v_table), v_privilege) then
        raise exception 'authenticated retains % on server-only table public.%', v_privilege, v_table;
      end if;
    end loop;
  end loop;

  foreach v_privilege in array v_non_read_table_privileges
  loop
    if has_table_privilege('authenticated', 'public.businesses', v_privilege)
      or has_table_privilege('authenticated', 'public.subscriptions', v_privilege)
    then
      raise exception 'authenticated retains direct write/excess privilege % on owner tables', v_privilege;
    end if;
  end loop;

  if not exists (
    select 1 from pg_policies
    where schemaname='public' and tablename='businesses'
      and policyname='Owners can view businesses'
      and cmd='SELECT'
      and 'authenticated' = any(roles)
      and cardinality(roles) = 1
      and permissive = 'PERMISSIVE'
      and regexp_replace(lower(qual), '\s+', '', 'g') = '(owner_id=(selectauth.uid()asuid))'
  ) or (
    select count(*) from pg_policies
    where schemaname='public' and tablename='businesses' and cmd='SELECT'
  ) <> 1 or exists (
    select 1 from pg_policies
    where schemaname='public' and tablename='businesses'
      and policyname in ('Owners can create businesses','Owners can update businesses')
  ) then
    raise exception 'Businesses owner-read-only RLS policy contract is incorrect';
  end if;

  if not exists (
    select 1 from pg_policies
    where schemaname='public' and tablename='subscriptions'
      and policyname='Users can view their own subscriptions'
      and cmd='SELECT'
      and 'authenticated' = any(roles)
      and cardinality(roles) = 1
      and permissive = 'PERMISSIVE'
      and regexp_replace(lower(qual), '\s+', '', 'g') = '(user_id=(selectauth.uid()asuid))'
  ) or (
    select count(*) from pg_policies
    where schemaname='public' and tablename='subscriptions' and cmd='SELECT'
  ) <> 1 then
    raise exception 'Subscriptions SELECT policy is not owner-scoped to auth.uid()';
  end if;

  -- New postgres-owned public tables must not inherit unsafe/non-DML ACLs.
  create table public.__febily_future_acl_test (id uuid primary key);
  foreach v_table in array array['anon','authenticated','service_role']
  loop
    foreach v_privilege in array v_table_privileges
    loop
      if has_table_privilege(v_table, 'public.__febily_future_acl_test', v_privilege) then
        raise exception 'Future public tables still inherit % for role %', v_privilege, v_table;
      end if;
    end loop;
  end loop;

  if exists (
    select 1
    from aclexplode(coalesce(
      (select relacl from pg_class where oid='public.__febily_future_acl_test'::regclass),
      acldefault('r', (select relowner from pg_class where oid='public.__febily_future_acl_test'::regclass))
    )) a
    where a.grantee = 0
  ) then
    raise exception 'Future public tables still inherit PUBLIC ACLs';
  end if;

  drop table public.__febily_future_acl_test;

  -- New postgres-owned public sequences must not inherit access either.
  create sequence public.__febily_future_acl_sequence;
  foreach v_table in array array['anon','authenticated','service_role']
  loop
    foreach v_privilege in array array['USAGE','SELECT','UPDATE']
    loop
      if has_sequence_privilege(v_table, 'public.__febily_future_acl_sequence', v_privilege) then
        raise exception 'Future public sequences still inherit % for role %', v_privilege, v_table;
      end if;
    end loop;
  end loop;

  if exists (
    select 1
    from aclexplode(coalesce(
      (select relacl from pg_class where oid='public.__febily_future_acl_sequence'::regclass),
      acldefault('S', (select relowner from pg_class where oid='public.__febily_future_acl_sequence'::regclass))
    )) a
    where a.grantee = 0
  ) then
    raise exception 'Future public sequences still inherit PUBLIC ACLs';
  end if;
  drop sequence public.__febily_future_acl_sequence;

  -- PostgreSQL normally grants PUBLIC EXECUTE on new functions. The default
  -- privilege revocation must keep that grant out of future application RPCs.
  create function public.__febily_future_acl_function()
  returns integer language sql as 'select 1';
  foreach v_table in array array['anon','authenticated','service_role']
  loop
    if has_function_privilege(v_table, 'public.__febily_future_acl_function()', 'EXECUTE') then
      raise exception 'Future public functions still inherit EXECUTE for role %', v_table;
    end if;
  end loop;

  if exists (
    select 1
    from aclexplode(coalesce(
      (select proacl from pg_proc where oid='public.__febily_future_acl_function()'::regprocedure),
      acldefault('f', (select proowner from pg_proc where oid='public.__febily_future_acl_function()'::regprocedure))
    )) a
    where a.grantee = 0
  ) then
    raise exception 'Future public functions still inherit PUBLIC EXECUTE';
  end if;
  drop function public.__febily_future_acl_function();

  -- Exact service_role grants derived from current server-route operations.
  for v_expected in
    select * from (values
      ('businesses', array['SELECT','INSERT','UPDATE']::text[]),
      ('subscriptions', array['SELECT','UPDATE']::text[]),
      ('paddle_webhook_events', array['SELECT','UPDATE']::text[]),
      ('business_calendar_connections', array['SELECT','INSERT','UPDATE','DELETE']::text[]),
      ('business_calendar_oauth_states', array['SELECT','INSERT','UPDATE']::text[]),
      ('business_calendar_booking_holds', array['SELECT']::text[]),
      ('business_vapi_phone_numbers', array['SELECT','INSERT','UPDATE']::text[]),
      ('vapi_call_usage', array[]::text[]),
      ('vapi_call_reservations', array['SELECT','UPDATE']::text[]),
      ('legal_policy_acceptances', array['SELECT','INSERT']::text[])
    ) as expected(table_name, allowed)
  loop
    foreach v_privilege in array v_table_privileges
    loop
      if has_table_privilege(
        'service_role',
        format('public.%I', v_expected.table_name),
        v_privilege
      ) <> (v_privilege = any(v_expected.allowed))
      then
        raise exception 'service_role privilege mismatch: public.%, % (expected allowed: %)',
          v_expected.table_name, v_privilege, array_to_string(v_expected.allowed, ',');
      end if;
    end loop;
  end loop;

  -- The export endpoint must reach usage rows only through this owner-filtered
  -- SECURITY DEFINER function; direct service_role SELECT stays revoked.
  if not exists (
    select 1
    from pg_proc p
    where p.oid = to_regprocedure('public.export_vapi_call_usage_for_owner(uuid)')
      and p.proowner = 'postgres'::regrole
      and p.prosecdef
      and p.proconfig @> array['search_path=pg_catalog, public, pg_temp']::text[]
      and position('join public.businesses as business' in lower(p.prosrc)) > 0
      and position('where business.owner_id = p_owner_id' in lower(p.prosrc)) > 0
      and has_function_privilege('service_role', p.oid, 'EXECUTE')
      and not has_function_privilege('anon', p.oid, 'EXECUTE')
      and not has_function_privilege('authenticated', p.oid, 'EXECUTE')
      and not exists (
        select 1
        from aclexplode(coalesce(p.proacl, acldefault('f', p.proowner))) a
        where a.grantee = 0 and a.privilege_type = 'EXECUTE'
      )
  ) then
    raise exception 'Owner-scoped Vapi usage export RPC must be postgres-owned, search-path pinned, owner-filtered, and service_role-only';
  end if;

  if has_table_privilege('service_role', 'public.vapi_call_usage', 'SELECT') then
    raise exception 'service_role must not receive direct SELECT on the Vapi usage ledger';
  end if;
end;
$acl_test$;

rollback;
