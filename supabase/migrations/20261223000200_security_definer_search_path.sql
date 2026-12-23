-- Forward-only hardening for legacy SECURITY DEFINER RPCs that predate
-- the pg_catalog-first search_path convention.
--
-- These functions are already restricted to service_role. This migration
-- preserves their function bodies and execution grants while making built-in
-- object resolution explicit and keeping pg_temp last in the path.

do $preflight$
begin
  if to_regprocedure('public.claim_paddle_webhook_event(text,text,timestamptz)') is null then
    raise exception 'Expected claim_paddle_webhook_event(text,text,timestamptz) is missing';
  end if;
  if to_regprocedure('public.claim_vapi_assistant_provisioning(uuid,uuid)') is null then
    raise exception 'Expected claim_vapi_assistant_provisioning(uuid,uuid) is missing';
  end if;
  if to_regprocedure('public.complete_vapi_assistant_provisioning(uuid,uuid,text)') is null then
    raise exception 'Expected complete_vapi_assistant_provisioning(uuid,uuid,text) is missing';
  end if;
end;
$preflight$;

alter function public.claim_paddle_webhook_event(text, text, timestamptz)
  set search_path = pg_catalog, public, pg_temp;

alter function public.claim_vapi_assistant_provisioning(uuid, uuid)
  set search_path = pg_catalog, public, pg_temp;

alter function public.complete_vapi_assistant_provisioning(uuid, uuid, text)
  set search_path = pg_catalog, public, pg_temp;
