-- Forward-only hardening for every Febily application SECURITY DEFINER RPC.
--
-- The focused Production Paddle fixture contains only the three legacy RPCs
-- needed by its migration path; the full release rehearsal contains the full
-- application function set. Require the three legacy functions, then harden
-- every application SECURITY DEFINER function present in the target schema.
-- PostgreSQL searches the session's temporary schema first for relation/type
-- names unless pg_temp is explicitly listed. Keep pg_temp last.
--
-- The Supabase-owned rls_auto_enable helper is intentionally excluded: it
-- retains its pg_catalog-only path and is not an application RPC.

do $preflight$
begin
  if to_regprocedure('public.claim_paddle_webhook_event(text,text,timestamptz)') is null
    or to_regprocedure('public.claim_vapi_assistant_provisioning(uuid,uuid)') is null
    or to_regprocedure('public.complete_vapi_assistant_provisioning(uuid,uuid,text)') is null then
    raise exception 'Expected legacy Paddle/provisioning SECURITY DEFINER functions are missing';
  end if;

  if exists (
    select 1
    from pg_proc p
    join pg_namespace n on n.oid = p.pronamespace
    where n.nspname = 'public'
      and p.prosecdef
      and p.proname <> 'rls_auto_enable'
      and p.proowner <> (select oid from pg_roles where rolname = current_user)
  ) then
    raise exception 'All application SECURITY DEFINER functions must be owned by the migration role before path hardening';
  end if;
end;
$preflight$;

do $harden$
declare
  v_function record;
begin
  for v_function in
    select p.oid, p.proname, pg_get_function_identity_arguments(p.oid) as arguments
    from pg_proc p
    join pg_namespace n on n.oid = p.pronamespace
    where n.nspname = 'public'
      and p.prosecdef
      and p.proname <> 'rls_auto_enable'
  loop
    execute format(
      'alter function %s set search_path = pg_catalog, public, pg_temp',
      v_function.oid::regprocedure
    );
  end loop;
end;
$harden$;

-- Supabase's optional ensure_rls event-trigger helper is intentionally not
-- treated as an application RPC above. It is owned by postgres and returns
-- event_trigger; browser/service roles do not need direct EXECUTE privileges.
-- The event trigger continues to run as its owner after these grants are
-- removed. Production may not have this helper, so this step is conditional.
do $revoke_platform_helper$
begin
  if to_regprocedure('public.rls_auto_enable()') is not null then
    if not exists (
      select 1
      from pg_proc p
      join pg_event_trigger e on e.evtfoid = p.oid
      where p.oid = to_regprocedure('public.rls_auto_enable()')
        and p.prosecdef
        and p.proowner = (select oid from pg_roles where rolname = current_user)
        and p.proconfig @> ARRAY['search_path=pg_catalog']
        and e.evtname = 'ensure_rls'
        and e.evtevent = 'ddl_command_end'
        and e.evtowner = (select oid from pg_roles where rolname = current_user)
        and e.evtenabled = 'O'
    ) then
      raise exception 'Refusing to change privileges on an unexpected public.rls_auto_enable() function or event trigger';
    end if;

    execute 'revoke all privileges on function public.rls_auto_enable() from public, anon, authenticated, service_role';
  end if;
end;
$revoke_platform_helper$;
