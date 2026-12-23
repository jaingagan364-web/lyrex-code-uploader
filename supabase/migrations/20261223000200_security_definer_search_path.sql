-- Forward-only hardening for every Febily application SECURITY DEFINER RPC.
--
-- PostgreSQL implicitly searches the session's temporary schema first for
-- relation/type names unless pg_temp is explicitly listed. Keep all
-- application SECURITY DEFINER functions on trusted schemas first and pg_temp
-- last. The Supabase-owned rls_auto_enable helper is intentionally excluded:
-- it has a pg_catalog-only path and is not an application RPC.

do $preflight$
declare
  v_missing text[];
  v_not_security_definer text[];
begin
  select array_agg(expected.signature order by expected.signature)
    into v_missing
  from unnest(array[
    'public.claim_paddle_webhook_event(text,text,timestamptz)',
    'public.apply_paddle_subscription_event(text,uuid,text,text,text,timestamptz,timestamptz)',
    'public.apply_paddle_subscription_event(text,uuid,text,text,text,timestamptz,timestamptz,timestamptz)',
    'public.claim_vapi_assistant_provisioning(uuid,uuid)',
    'public.complete_vapi_assistant_provisioning(uuid,uuid,text)',
    'public.reserve_business_calendar_booking(uuid,uuid,text,timestamptz,timestamptz,integer)',
    'public.complete_business_calendar_booking(uuid,uuid,uuid,text)',
    'public.release_business_calendar_booking(uuid,uuid)',
    'public.set_business_calendar_booking_contact(uuid,uuid,text,text,boolean)',
    'public.activate_vapi_call_reservation(uuid,text)',
    'public.reserve_vapi_call_minutes(uuid,uuid,timestamptz,timestamptz,integer)',
    'public.settle_vapi_call_reservation(uuid,text)',
    'public.release_vapi_call_reservation(uuid,uuid)',
    'public.reserve_vapi_inbound_call_minutes(text,text,text,text,text,text)',
    'public.release_vapi_inbound_call_reservation(text)',
    'public.record_vapi_call_usage_and_settle(uuid,text,uuid,uuid,timestamptz,timestamptz,timestamptz,timestamptz,integer,numeric,text)',
    'public.get_vapi_subscription_usage_snapshot(uuid,timestamptz)',
    'public.get_vapi_subscription_usage_seconds(uuid,timestamptz)',
    'public.get_vapi_recent_call_history(uuid,uuid,integer)'
  ]) as expected(signature)
  where to_regprocedure(expected.signature) is null;

  if cardinality(v_missing) > 0 then
    raise exception 'Expected application SECURITY DEFINER functions are missing: %',
      array_to_string(v_missing, ', ');
  end if;

  select array_agg(expected.signature order by expected.signature)
    into v_not_security_definer
  from unnest(array[
    'public.claim_paddle_webhook_event(text,text,timestamptz)',
    'public.apply_paddle_subscription_event(text,uuid,text,text,text,timestamptz,timestamptz)',
    'public.apply_paddle_subscription_event(text,uuid,text,text,text,timestamptz,timestamptz,timestamptz)',
    'public.claim_vapi_assistant_provisioning(uuid,uuid)',
    'public.complete_vapi_assistant_provisioning(uuid,uuid,text)',
    'public.reserve_business_calendar_booking(uuid,uuid,text,timestamptz,timestamptz,integer)',
    'public.complete_business_calendar_booking(uuid,uuid,uuid,text)',
    'public.release_business_calendar_booking(uuid,uuid)',
    'public.set_business_calendar_booking_contact(uuid,uuid,text,text,boolean)',
    'public.activate_vapi_call_reservation(uuid,text)',
    'public.reserve_vapi_call_minutes(uuid,uuid,timestamptz,timestamptz,integer)',
    'public.settle_vapi_call_reservation(uuid,text)',
    'public.release_vapi_call_reservation(uuid,uuid)',
    'public.reserve_vapi_inbound_call_minutes(text,text,text,text,text,text)',
    'public.release_vapi_inbound_call_reservation(text)',
    'public.record_vapi_call_usage_and_settle(uuid,text,uuid,uuid,timestamptz,timestamptz,timestamptz,timestamptz,integer,numeric,text)',
    'public.get_vapi_subscription_usage_snapshot(uuid,timestamptz)',
    'public.get_vapi_subscription_usage_seconds(uuid,timestamptz)',
    'public.get_vapi_recent_call_history(uuid,uuid,integer)'
  ]) as expected(signature)
  join pg_proc p on p.oid = to_regprocedure(expected.signature)
  join pg_namespace n on n.oid = p.pronamespace
  where n.nspname <> 'public' or not p.prosecdef;

  if cardinality(v_not_security_definer) > 0 then
    raise exception 'Expected application RPCs must remain SECURITY DEFINER functions in public: %',
      array_to_string(v_not_security_definer, ', ');
  end if;

  if (
    select count(*)
    from pg_proc p
    join pg_namespace n on n.oid = p.pronamespace
    where n.nspname = 'public'
      and p.prosecdef
      and p.proname <> 'rls_auto_enable'
  ) <> 19 then
    raise exception 'Unexpected public SECURITY DEFINER function set; review this migration before applying';
  end if;
end;
$preflight$;

alter function public.claim_paddle_webhook_event(text, text, timestamptz)
  set search_path = pg_catalog, public, pg_temp;

alter function public.apply_paddle_subscription_event(text, uuid, text, text, text, timestamptz, timestamptz)
  set search_path = pg_catalog, public, pg_temp;

alter function public.apply_paddle_subscription_event(text, uuid, text, text, text, timestamptz, timestamptz, timestamptz)
  set search_path = pg_catalog, public, pg_temp;

alter function public.claim_vapi_assistant_provisioning(uuid, uuid)
  set search_path = pg_catalog, public, pg_temp;

alter function public.complete_vapi_assistant_provisioning(uuid, uuid, text)
  set search_path = pg_catalog, public, pg_temp;

alter function public.reserve_business_calendar_booking(uuid, uuid, text, timestamptz, timestamptz, integer)
  set search_path = pg_catalog, public, pg_temp;

alter function public.complete_business_calendar_booking(uuid, uuid, uuid, text)
  set search_path = pg_catalog, public, pg_temp;

alter function public.release_business_calendar_booking(uuid, uuid)
  set search_path = pg_catalog, public, pg_temp;

alter function public.set_business_calendar_booking_contact(uuid, uuid, text, text, boolean)
  set search_path = pg_catalog, public, pg_temp;

alter function public.activate_vapi_call_reservation(uuid, text)
  set search_path = pg_catalog, public, pg_temp;

alter function public.reserve_vapi_call_minutes(uuid, uuid, timestamptz, timestamptz, integer)
  set search_path = pg_catalog, public, pg_temp;

alter function public.settle_vapi_call_reservation(uuid, text)
  set search_path = pg_catalog, public, pg_temp;

alter function public.release_vapi_call_reservation(uuid, uuid)
  set search_path = pg_catalog, public, pg_temp;

alter function public.reserve_vapi_inbound_call_minutes(text, text, text, text, text, text)
  set search_path = pg_catalog, public, pg_temp;

alter function public.release_vapi_inbound_call_reservation(text)
  set search_path = pg_catalog, public, pg_temp;

alter function public.record_vapi_call_usage_and_settle(uuid, text, uuid, uuid, timestamptz, timestamptz, timestamptz, timestamptz, integer, numeric, text)
  set search_path = pg_catalog, public, pg_temp;

alter function public.get_vapi_subscription_usage_snapshot(uuid, timestamptz)
  set search_path = pg_catalog, public, pg_temp;

alter function public.get_vapi_subscription_usage_seconds(uuid, timestamptz)
  set search_path = pg_catalog, public, pg_temp;

alter function public.get_vapi_recent_call_history(uuid, uuid, integer)
  set search_path = pg_catalog, public, pg_temp;
