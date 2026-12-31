-- Febily: separate read-only availability from app-managed appointment writes.
-- Each connected business keeps its selected salon calendar for free/busy checks
-- and a distinct secondary calendar created by Febily for confirmed events.

do $preflight$
begin
  if current_user <> 'postgres'
    or to_regclass('public.business_calendar_connections') is null
    or to_regprocedure(
      'public.save_business_google_calendar_connection(uuid,uuid,bigint,timestamp with time zone,text,text,text,text[])'
    ) is null then
    raise exception 'Febily app-created appointments calendar preflight failed';
  end if;
end;
$preflight$;

alter table public.business_calendar_connections
  add column if not exists appointments_calendar_id text;

comment on column public.business_calendar_connections.appointments_calendar_id is
  'Google secondary calendar created by Febily for appointment event writes; calendar_id remains the salon calendar used only for free/busy availability checks.';

create or replace function public.save_business_google_calendar_connection_with_appointments_calendar(
  p_business_id uuid,
  p_owner_id uuid,
  p_expected_generation bigint,
  p_oauth_state_created_at timestamptz,
  p_calendar_id text,
  p_appointments_calendar_id text,
  p_account_email text,
  p_refresh_token_encrypted text,
  p_granted_scopes text[]
)
returns jsonb
language plpgsql
security definer
set search_path = pg_catalog, public, pg_temp
as $save_calendar_connection_with_appointments$
declare
  v_result jsonb;
  v_updated integer;
begin
  if p_appointments_calendar_id is null
    or nullif(btrim(p_appointments_calendar_id), '') is null
    or length(p_appointments_calendar_id) > 1024 then
    return jsonb_build_object('result', 'invalid_appointments_calendar');
  end if;

  -- Reuse the existing owner, account-grant, generation, connection and live-
  -- booking-lease checks. This wrapper and the underlying save execute in one
  -- transaction, so the selected calendar, encrypted token and appointments
  -- calendar ID become visible atomically.
  v_result := public.save_business_google_calendar_connection(
    p_business_id,
    p_owner_id,
    p_expected_generation,
    p_oauth_state_created_at,
    p_calendar_id,
    p_account_email,
    p_refresh_token_encrypted,
    p_granted_scopes
  );

  if coalesce(v_result->>'result', '') <> 'saved' then
    return v_result;
  end if;

  update public.business_calendar_connections c
  set appointments_calendar_id = btrim(p_appointments_calendar_id),
      updated_at = clock_timestamp()
  where c.business_id = p_business_id
    and c.connection_status = 'connected'
    and c.calendar_id = p_calendar_id
    and lower(btrim(coalesce(c.account_email, ''))) = lower(btrim(p_account_email));

  get diagnostics v_updated = row_count;
  if v_updated <> 1 then
    raise exception 'Could not atomically store the Febily appointments calendar ID';
  end if;

  return v_result;
end;
$save_calendar_connection_with_appointments$;

revoke all on function public.save_business_google_calendar_connection_with_appointments_calendar(
  uuid, uuid, bigint, timestamptz, text, text, text, text, text[]
) from public, anon, authenticated, service_role;
grant execute on function public.save_business_google_calendar_connection_with_appointments_calendar(
  uuid, uuid, bigint, timestamptz, text, text, text, text, text[]
) to service_role;

comment on function public.save_business_google_calendar_connection_with_appointments_calendar(
  uuid, uuid, bigint, timestamptz, text, text, text, text, text[]
) is
  'Atomically saves the selected free/busy calendar, encrypted Google grant, and Febily-created appointments calendar while reusing the established account-grant, connection-generation and live-booking lease safeguards. Service-role only.';

do $postflight$
begin
  if not exists (
    select 1 from information_schema.columns
    where table_schema = 'public'
      and table_name = 'business_calendar_connections'
      and column_name = 'appointments_calendar_id'
      and data_type = 'text'
  ) or to_regprocedure(
    'public.save_business_google_calendar_connection_with_appointments_calendar(uuid,uuid,bigint,timestamp with time zone,text,text,text,text,text[])'
  ) is null then
    raise exception 'Febily app-created appointments calendar postflight failed';
  end if;
end;
$postflight$;
