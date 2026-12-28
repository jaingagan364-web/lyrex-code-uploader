begin;

do $disposable_database_guard$
begin
  if current_database() not in ('febily_full_sequence', 'febily_production_baseline')
    or current_user <> 'postgres' then
    raise exception 'Disposable-only test refused: expected postgres on an approved disposable database';
  end if;
end;
$disposable_database_guard$;

do $pending_calendar_selection_test$
declare
  v_table_owner text;
  v_rls_enabled boolean;
  v_rls_forced boolean;
  v_browser_access_denied boolean;
  v_public_access_denied boolean;
  v_service_role_scope_limited boolean;
  v_policies_complete boolean;
  v_expiry_index_exists boolean;
  v_required_columns_present boolean;
begin
  select
    pg_get_userbyid(c.relowner),
    c.relrowsecurity,
    c.relforcerowsecurity
  into v_table_owner, v_rls_enabled, v_rls_forced
  from pg_class c
  join pg_namespace n on n.oid = c.relnamespace
  where n.nspname = 'public'
    and c.relname = 'business_calendar_pending_connections'
    and c.relkind = 'r';

  if v_table_owner is distinct from 'postgres'
    or v_rls_enabled is distinct from true
    or v_rls_forced is distinct from true then
    raise exception 'Pending Calendar credentials table must be postgres-owned with FORCE RLS';
  end if;

  v_required_columns_present := (
    select count(*) = 9
    from information_schema.columns
    where table_schema = 'public'
      and table_name = 'business_calendar_pending_connections'
      and column_name in (
        'business_id',
        'owner_id',
        'connection_generation',
        'oauth_state_created_at',
        'account_email',
        'refresh_token_encrypted',
        'granted_scopes',
        'expires_at',
        'created_at'
      )
  );

  v_browser_access_denied :=
    not has_table_privilege('anon', 'public.business_calendar_pending_connections', 'SELECT')
    and not has_table_privilege('anon', 'public.business_calendar_pending_connections', 'INSERT')
    and not has_table_privilege('anon', 'public.business_calendar_pending_connections', 'UPDATE')
    and not has_table_privilege('anon', 'public.business_calendar_pending_connections', 'DELETE')
    and not has_table_privilege('anon', 'public.business_calendar_pending_connections', 'TRUNCATE')
    and not has_table_privilege('authenticated', 'public.business_calendar_pending_connections', 'SELECT')
    and not has_table_privilege('authenticated', 'public.business_calendar_pending_connections', 'INSERT')
    and not has_table_privilege('authenticated', 'public.business_calendar_pending_connections', 'UPDATE')
    and not has_table_privilege('authenticated', 'public.business_calendar_pending_connections', 'DELETE')
    and not has_table_privilege('authenticated', 'public.business_calendar_pending_connections', 'TRUNCATE');

  v_public_access_denied := not exists (
    select 1
    from pg_class c
    join pg_namespace n on n.oid = c.relnamespace
    cross join lateral aclexplode(c.relacl) acl
    where n.nspname = 'public'
      and c.relname = 'business_calendar_pending_connections'
      and acl.grantee = 0
  );

  v_service_role_scope_limited :=
    has_table_privilege('service_role', 'public.business_calendar_pending_connections', 'SELECT')
    and has_table_privilege('service_role', 'public.business_calendar_pending_connections', 'INSERT')
    and has_table_privilege('service_role', 'public.business_calendar_pending_connections', 'UPDATE')
    and has_table_privilege('service_role', 'public.business_calendar_pending_connections', 'DELETE')
    and not has_table_privilege('service_role', 'public.business_calendar_pending_connections', 'TRUNCATE')
    and not has_table_privilege('service_role', 'public.business_calendar_pending_connections', 'REFERENCES')
    and not has_table_privilege('service_role', 'public.business_calendar_pending_connections', 'TRIGGER');

  if current_setting('server_version_num')::integer >= 170000 then
    v_service_role_scope_limited := v_service_role_scope_limited
      and not has_table_privilege('service_role', 'public.business_calendar_pending_connections', 'MAINTAIN');
  end if;

  select
    count(*) = 4
    and bool_and(roles = array['service_role']::name[])
    and bool_or(policyname = 'business_calendar_pending_connections_service_role_select' and cmd = 'SELECT')
    and bool_or(policyname = 'business_calendar_pending_connections_service_role_insert' and cmd = 'INSERT')
    and bool_or(policyname = 'business_calendar_pending_connections_service_role_update' and cmd = 'UPDATE')
    and bool_or(policyname = 'business_calendar_pending_connections_service_role_delete' and cmd = 'DELETE')
  into v_policies_complete
  from pg_policies
  where schemaname = 'public'
    and tablename = 'business_calendar_pending_connections';

  select exists (
    select 1
    from pg_index i
    join pg_class idx on idx.oid = i.indexrelid
    join pg_namespace n on n.oid = idx.relnamespace
    where n.nspname = 'public'
      and idx.relname = 'business_calendar_pending_connections_expiry_idx'
      and i.indisvalid
      and i.indisready
      and not i.indisunique
  ) into v_expiry_index_exists;

  if not v_required_columns_present
    or not v_browser_access_denied
    or not v_public_access_denied
    or not v_service_role_scope_limited
    or not v_policies_complete
    or not v_expiry_index_exists then
    raise exception 'Pending Calendar selection security regression: columns %, browser denied %, PUBLIC denied %, service role limited %, policies complete %, expiry index valid %',
      v_required_columns_present,
      v_browser_access_denied,
      v_public_access_denied,
      v_service_role_scope_limited,
      v_policies_complete,
      v_expiry_index_exists;
  end if;
end;
$pending_calendar_selection_test$;

rollback;
