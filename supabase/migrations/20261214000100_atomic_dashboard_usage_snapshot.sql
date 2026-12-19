-- Return used and reserved Vapi seconds from one MVCC statement snapshot.
-- This prevents dashboard totals from briefly double-counting or omitting a
-- call when the atomic settlement transaction commits between two queries.

create or replace function public.get_vapi_subscription_usage_snapshot(
  p_subscription_id uuid,
  p_billing_period_start timestamptz
)
returns jsonb
language sql
stable
security definer
set search_path = pg_catalog, public
as $$
  select jsonb_build_object(
    'used_seconds',
    (
      select coalesce(sum(duration_seconds), 0)::bigint
      from public.vapi_call_usage
      where subscription_id = p_subscription_id
        and billing_period_start = p_billing_period_start
    ),
    'reserved_seconds',
    (
      select coalesce(sum(reserved_seconds), 0)::bigint
      from public.vapi_call_reservations
      where subscription_id = p_subscription_id
        and billing_period_start = p_billing_period_start
        and status in ('reserved', 'active')
        and (
          status = 'active'
          or expires_at > now()
        )
    )
  );
$$;

revoke all on function public.get_vapi_subscription_usage_snapshot(uuid, timestamptz)
  from public, anon, authenticated;
grant execute on function public.get_vapi_subscription_usage_snapshot(uuid, timestamptz)
  to service_role;

comment on function public.get_vapi_subscription_usage_snapshot(uuid, timestamptz) is
  'Returns used and live reserved Vapi seconds from a single database statement snapshot so owner dashboard allowance totals remain consistent during atomic call settlement. Service-role only.';
