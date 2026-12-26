begin;

do $$
declare
  v_table regclass := to_regclass('public.legal_policy_acceptances');
begin
  if v_table is null then
    raise exception 'legal_policy_acceptances table is missing';
  end if;

  if not (
    select c.relrowsecurity
    from pg_class c
    where c.oid = v_table
  ) then
    raise exception 'legal_policy_acceptances must have row-level security enabled';
  end if;

  if has_table_privilege('anon', v_table, 'SELECT')
     or has_table_privilege('anon', v_table, 'INSERT')
     or has_table_privilege('authenticated', v_table, 'SELECT')
     or has_table_privilege('authenticated', v_table, 'INSERT') then
    raise exception 'Browser roles must not read or insert legal acceptance records';
  end if;

  if not has_table_privilege('service_role', v_table, 'SELECT')
     or not has_table_privilege('service_role', v_table, 'INSERT') then
    raise exception 'service_role must be able to read and append legal acceptance records';
  end if;

  if has_table_privilege('service_role', v_table, 'UPDATE')
     or has_table_privilege('service_role', v_table, 'DELETE') then
    raise exception 'service_role must not update or delete legal acceptance records';
  end if;

  if not exists (
    select 1
    from pg_constraint
    where conrelid = v_table
      and conname = 'legal_policy_acceptances_pkey'
      and contype = 'p'
  ) then
    raise exception 'user/version pair must have a primary-key uniqueness constraint';
  end if;

  if not exists (
    select 1
    from pg_policies
    where schemaname = 'public'
      and tablename = 'legal_policy_acceptances'
      and policyname = 'legal_policy_acceptances_service_role_select'
      and cmd = 'SELECT'
      and roles = array['service_role']::name[]
  ) then
    raise exception 'service-role SELECT policy is missing';
  end if;

  if not exists (
    select 1
    from pg_policies
    where schemaname = 'public'
      and tablename = 'legal_policy_acceptances'
      and policyname = 'legal_policy_acceptances_service_role_insert'
      and cmd = 'INSERT'
      and roles = array['service_role']::name[]
  ) then
    raise exception 'service-role INSERT policy is missing';
  end if;
end;
$$;

rollback;
