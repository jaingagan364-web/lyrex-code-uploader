-- Rollback-only regression for the 120 / 450 / 900 monthly plan allowances.
-- Verifies both voice reservation RPCs, privileges, and the existing 10-minute cap.

begin;

do $$
declare
  v_browser text := pg_get_functiondef(
    'public.reserve_vapi_call_minutes(uuid,uuid,timestamptz,timestamptz,integer)'::regprocedure
  );
  v_inbound text := pg_get_functiondef(
    'public.reserve_vapi_inbound_call_minutes(text,text,text,text,text,text)'::regprocedure
  );
  v_browser_oid oid := 'public.reserve_vapi_call_minutes(uuid,uuid,timestamptz,timestamptz,integer)'::regprocedure;
  v_inbound_oid oid := 'public.reserve_vapi_inbound_call_minutes(text,text,text,text,text,text)'::regprocedure;
begin
  if position('p_included_minutes not in (120, 450, 900)' in v_browser) = 0 then
    raise exception 'Browser reservation does not validate the 120/450/900 plan allowances';
  end if;
  if position('then 120' in v_inbound) = 0
    or position('then 450' in v_inbound) = 0
    or position('then 900' in v_inbound) = 0
    or position('then 150' in v_inbound) > 0
    or position('then 600' in v_inbound) > 0
    or position('then 1200' in v_inbound) > 0 then
    raise exception 'Inbound Paddle price-ID mapping is not exactly 120/450/900';
  end if;
  if position('v_session_seconds := 600' in v_browser) = 0
    or position('if v_remaining_seconds < 600' in v_browser) = 0
    or position('if v_remaining_seconds < 600' in v_inbound) = 0 then
    raise exception 'The existing 10-minute session reservation guard changed unexpectedly';
  end if;
  if not has_function_privilege('service_role', v_browser_oid, 'EXECUTE')
    or not has_function_privilege('service_role', v_inbound_oid, 'EXECUTE') then
    raise exception 'service_role must retain execution on both reservation RPCs';
  end if;
  if not coalesce((
    select proconfig @> ARRAY['search_path=pg_catalog, public, pg_temp']
    from pg_proc where oid = v_browser_oid
  ), false)
    or not coalesce((
    select proconfig @> ARRAY['search_path=pg_catalog, public, pg_temp']
    from pg_proc where oid = v_inbound_oid
  ), false) then
    raise exception 'Both SECURITY DEFINER reservation RPCs must retain the hardened search_path';
  end if;
  if has_function_privilege('anon', v_browser_oid, 'EXECUTE')
    or has_function_privilege('authenticated', v_browser_oid, 'EXECUTE')
    or has_function_privilege('anon', v_inbound_oid, 'EXECUTE')
    or has_function_privilege('authenticated', v_inbound_oid, 'EXECUTE') then
    raise exception 'Browser roles must not execute either reservation RPC directly';
  end if;
end;
$$;

select '120/450/900 plan allowance and 10-minute reservation checks passed' as result;

rollback;
