-- Add the missing leading-column indexes for the four uncovered application
-- foreign keys identified by the December 25 Production/Staging read-only audits.
--
-- This is intentionally separate from the existing 28-migration schema/ACL
-- sequence. Apply only after all referenced application tables exist and after
-- the release-day row-count/lock preflight. The inspected Production/Staging
-- tables are tiny (Production subscriptions=1; Staging subscriptions=21,
-- OAuth states=35, Vapi reservations=14), so ordinary transactional CREATE
-- INDEX is appropriate for this controlled maintenance sequence. Do not use
-- CONCURRENTLY inside the single-transaction migration runner.

create index if not exists subscriptions_user_id_idx
  on public.subscriptions using btree (user_id);

create index if not exists business_calendar_oauth_states_business_id_idx
  on public.business_calendar_oauth_states using btree (business_id);

create index if not exists business_calendar_oauth_states_owner_id_idx
  on public.business_calendar_oauth_states using btree (owner_id);

create index if not exists vapi_call_reservations_business_id_idx
  on public.vapi_call_reservations using btree (business_id);
