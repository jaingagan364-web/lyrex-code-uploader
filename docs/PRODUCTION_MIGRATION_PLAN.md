# Febily Production database migration plan

**Decision — December 31, 2026:** NO-GO for Production activation. The December 30 read-only catalog audit confirms the previously reviewed 35-file candidate's key schema/security postconditions, but no migration-history ledger exists and exact per-file history/order cannot be reconstructed. The current `main` source adds one separate additive Calendar migration 36 (`20261231170000_google_calendar_app_created_appointments_calendar.sql`), and read-only Production inspection confirms its `appointments_calendar_id` column and service-role-only save RPC are absent. Staging has the migration postconditions. Migration 36 is not covered by the earlier approval of the exact 35-file set; it requires its own review, disposable PostgreSQL rehearsal, fresh Production preflight/backup, and explicit owner approval. This document is not execution authorization. Do not replay the old 35, run `supabase db push`, or mass-mark migration history.

> **Historical inventory — December 22, 2026; current scope reconciled December 28.** The 23-file list in this document's original plan reflects the release branch at that date and is not executable. At the pre-merge December 28 comparison, PR #1 changed **39 SQL migration files relative to the then-current `main`**. The pre-merge Production runbook selected 33 ordered candidates and excluded or replaced six original migrations. PR #35 has since merged the generation-fenced booking reserve/complete RPCs, and PR #36 merged the live booking-write lease fence to `main` at `57ff1320198e8074daaf7eb0f87027a3838e3e39`. The validated no-deploy candidate contains migration 35, `20261229170000_calendar_booking_live_write_lease_fencing.sql`, to serialize owner Calendar changes against an active external booking write. The full 35/19 PostgreSQL 17 rehearsal passed on exact code/test head `ce43894a0993e782bcefe5f3d9bddd0dffb620bf`. A December 30 read-only Production catalog audit subsequently found the reviewed candidate's expected application tables, inspected columns, key indexes/constraints, RLS and critical function/ACL postconditions present. The Supabase migration-history ledger remains absent, so this postcondition audit does not establish the exact per-file execution order or timestamps. Do not infer that the database is empty, replay any migration, or mass-mark migration history. Use [`PRODUCTION_MIGRATION_RUNBOOK_DRAFT.md`](./PRODUCTION_MIGRATION_RUNBOOK_DRAFT.md) for the 36-file candidate Production sequence and six-file exclusion table, and [`RELEASE_READINESS.md`](./RELEASE_READINESS.md) for current release gates. Migration 36 is a new additive Calendar delta, not part of the earlier owner-approved 35-file set; it requires a passing 36/20 rehearsal, a fresh Production preflight/backup, and separate explicit owner approval. Both remain Draft/NO-GO. Do not apply this 23-file historical list, the full 39-file PR diff, or run `supabase db push` against Production.

**Release branch:** `fix/secure-paddle-subscription-linking`  
**Historical application migration set as of December 22, 2026:** 23 ordered files under `supabase/migrations/` (the local 22-file full-stack rehearsal below is historical evidence from before the legal-acceptance ledger was added)  
**Historical workflow verification recorded for SQL-hardening commit `b20157bd97df921fee84045eec6638ba1b2e0de6` — superseded for current release evidence:** Production Paddle SQL compatibility #106, Release Chain quality #371, and Quality checks #457 passed on that historical commit. The reference to a Vercel Preview is historical only and is not the current Preview evidence; current private Netlify deployment, source/test heads, host-selection gate, and exact-head CI are recorded in `RELEASE_READINESS.md` and `PRODUCTION_RELEASE_RECOVERY_PLAN_DRAFT.md`. This document is a schema inventory/rehearsal record, not the executable host/deployment cutover procedure. PR #1 merged on December 29, 2026 (merge commit `7be237277237c132a44bb06b5c2e582ec2751a46`); that source integration does not authorize a Production deployment or migration.


## Current live Production postcondition audit — December 30, 2026 (read-only; supersedes dated baseline snapshots)

The Production project `vyvarpusnxzilmtgxwmz` is ACTIVE_HEALTHY on PostgreSQL 17.6, queried as `postgres`. All 15 expected application tables in the current 35-file candidate were found. The inspected candidate columns, eight key release indexes (all valid and ready), booking exclusion/provisioning constraints, and RLS settings were present. The current Paddle 7-/8-argument subscription RPCs, webhook queue RPCs, Vapi usage/history RPCs, generation-fenced Calendar reserve/complete RPCs, and live-booking connection-mutation guard RPCs were present with their reviewed pinned search paths and service-role execution restrictions. The inspected application table grants/default ACLs match the reviewed least-privilege contract. The database's 30-second Paddle event processor and daily history-cleanup jobs are active under `postgres`, with recent processor runs succeeding.

The expected `supabase_migrations.schema_migrations` and `public.schema_migrations` tables do not exist; Supabase `list_migrations` returns an empty list. This is missing migration-history evidence, **not** proof that none of the candidate DDL exists. The audit verifies current postconditions only and cannot prove that each migration file ran exactly once or in the proposed order. Do not replay the list, run `supabase db push`, invent or mass-mark migration history, or make manual ACL/data changes to match a guessed ledger.

Production data remains: one business with a non-null unique owner; one legacy subscription whose `user_id` and `business_id` remain NULL and whose `current_period_start` remains NULL; zero Paddle webhook event rows. Preserve the orphaned subscription unchanged pending authoritative Paddle evidence and a separately reviewed repair decision. This audit was read-only and made no SQL, row, ACL, extension, Cron or secret changes.

The fresh December 30 logical backup is preserved privately at `~/febily-full-restore/production-backup-2026-12-30-filtered/` with roles/schema/data exports and verified checksums. Do not upload the SQL/Auth/session data to GitHub or chat.

## Current hosted baseline — December 26, 2026 (read-only)

- **Production:** PostgreSQL 17.6; current connection role `postgres`; three public base tables (`businesses`, `subscriptions`, `paddle_webhook_events`); 35 public columns; two public functions; no `supabase_migrations.schema_migrations` table/ledger. Current row counts: businesses=1, subscriptions=1, paddle_webhook_events=0.
- **Existing Production subscription:** exactly one row. It is labelled `active`, but has no `user_id` or `business_id`, and `current_period_end` is 2024-05-12. Its Paddle subscription, transaction and customer reference columns are populated. The Production subscriptions table has no `current_period_start` column. This row remains unresolved; no owner assignment, cancellation, deletion or billing-period repair is authorised or inferred from the stale status.
- **Staging:** PostgreSQL 17.11; 12 public base tables, 124 public columns, 221 public functions; seven hosted migration-ledger entries, from `20261222000100` through `20261225135017`. Those seven versions represent selected hosted Staging migrations, not the full branch migration list.
- **Migration-scope reconciliation — refreshed December 28 (pre-merge snapshot):** PR #1 changed 39 SQL migration files relative to the then-current `main`. The previously validated Production cutover list contained 33 ordered migrations; the validated candidate then added `20261229160000_calendar_booking_connection_generation_fencing.sql`, and the current candidate adds `20261229170000_calendar_booking_live_write_lease_fencing.sql` as step 35. Six changed files are explicitly skipped/replaced: `20261030000000_paddle_webhook_events.sql` and `20261030000001_paddle_event_rpc.sql` because the ledger table/claim RPC already exist; `20261030000002_require_verified_subscription_owner.sql` because candidate 001 supersedes it; `20261211000000_vapi_call_usage_metering.sql` because its estimated one-month backfill is replaced by the no-estimate Production candidate; `20261213000200_atomic_paddle_billing_period.sql` because it is explicitly Preview/Staging-only and candidate 001 supersedes it; and `20261216000100_paddle_transaction_event_ordering.sql` because candidate 003 is the Production-safe replacement. The six must not be added to the 35-item sequence.
- **Exact current-head CI — December 26:** PR #1 head `e174b299d78c3753f55eeabee18805e613fab739` passed all five PR workflows. The Production SQL compatibility workflow applied the reviewed 30-migration sequence to a fresh synthetic PostgreSQL baseline and passed all 16 rollback-only tests. Netlify reported 416/416 application tests, 3/3 scheduled-function safety tests and zero production dependency vulnerabilities. This does not establish current live Production compatibility or authorise database changes.

## Current live Production preflight — December 27, 2026 (read-only; supersedes older dated counts below)

The Production Supabase project `Febily` is `ACTIVE_HEALTHY`, PostgreSQL `17.6.1.166` in `us-east-1`. Exact current row counts are `businesses=1`, `subscriptions=1`, and `paddle_webhook_events=0`; the sole business has no duplicate owner group. The sole subscription remains an expired orphan with both `user_id` and `business_id` NULL, no Paddle event cursor, and no `current_period_start` column in the current schema. Do not assign, backfill, delete, cancel, or otherwise repair it without authoritative provider evidence and a separately reviewed, approved repair plan. Supabase reports no applied migrations, and neither migration-history table exists. The legacy seven-argument `apply_paddle_subscription_event` and three-argument claim RPC remain SECURITY DEFINER with `search_path=public, pg_temp`; the old ACLs and default grants remain in place. Installed extensions are `pgcrypto`, `pg_stat_statements`, `plpgsql`, `supabase_vault`, and `uuid-ossp`; `btree_gist` and `pg_cron` are available but not installed. The exact read-only queries and grant details are recorded in `docs/PRODUCTION_MIGRATION_RUNBOOK_DRAFT.md`. No Production SQL, data, grants, extension, secret, environment variable, deployment or provider setting was changed.

## Current Staging migration-ledger refresh — December 28, 2026 (read-only)

A fresh read-only query of Febily-Staging (`qrffqubafezdiabydaep`) on December 28 returned these ten ledger versions: `20261222000100`, `20261224063143`, `20261224092151`, `20261224094313`, `20261224172604`, `20261225125758`, `20261225135017`, `20261227132936`, `20261228065304`, and `20261228092816`. At that snapshot, the repository tree contained 39 SQL migration files and 29 had no Staging ledger row. The current candidate branch now contains a 40th SQL file (the new 34th Production-candidate migration), so 30 repository migration files are not represented in that unchanged Staging ledger snapshot. This is migration-history drift, not an apply queue: no `supabase db push`, mass-marking, or replay is authorised. This refresh queried only the migration ledger; it made no schema/data/ledger changes and did not inspect any secret values.

## 1. What has been rehearsed

The owner created a Supabase local development stack and restored the December 18, 2026 Production backup into its local `postgres` database. The backup contained roles, schema, and data dumps with SHA-256 checksums. It was not uploaded to GitHub.

A second disposable local database, `febily_production_baseline`, was created to represent the original Production public schema. The backup's public schema restored successfully after adding the local-only Supabase prerequisites and a minimal `auth.users(id)` placeholder needed to resolve the original public foreign keys. This baseline is for public-schema comparison; it is not a full Supabase Auth/Storage disaster-recovery clone.

The original 22 ordered application migration files in the December 20 rehearsal were copied into the local rehearsal. A separate legal-policy acceptance migration was added to the branch on December 22 and is not included in that historical 22-file restore result. The final migration initially failed because its second `DO` block had malformed dollar quoting. That was corrected in commit `9b25e93`; the corrected final migration then completed locally with exit code 0.

The migrated local database passed a read-only object audit:
- 9 expected public application tables present.
- 9 key expected columns present.
- 17 key expected RPC functions present.
- 5 key expected indexes present.
- The final calendar resource ownership generated column, validation constraint, and unique index were all present.

The two public schemas were dumped using the same `pg_dump` version/options and compared. The raw unified diff contained 2,128 lines; the structural-line filter showed 83 added structural statements and zero removed structural statements. This is a text-diff summary, not a count of database objects or a proof that every migration is harmless. The migration files were also statically inspected: no top-level `DROP TABLE`, `DROP COLUMN`, `TRUNCATE`, or `DELETE FROM` cleanup statement was found. The consent migration intentionally drops the previous four-argument booking-contact RPC signature before creating the consent-required signature. A provisioning-status check constraint is also deliberately replaced.

The local rehearsal is meaningful evidence that the ordered changes can be applied to a database restored from the December 18 snapshot. It does **not** prove current Production compatibility, lock duration, live data correctness, provider behavior, or a complete disaster-recovery restore.

## 2. Canonical Production migration sequence — 36-file candidate (migration 36 separately approved)

**This section supersedes the December 22 inventory below.** The Production execution order is dependency-driven, is not a simple lexicographic glob of all migration filenames, and must match `docs/PRODUCTION_MIGRATION_RUNBOOK_DRAFT.md` exactly. The runbook is the operator's canonical sequence; this plan mirrors it to prevent an outdated shorter list being used during a cutover.

1. `20261106000000_business_vapi_assistant.sql`
2. `20261111000000_vapi_provisioning_lease.sql`
3. `20261112000000_business_google_calendar_connections.sql`
4. `20261116000000_business_calendar_booking_holds.sql`
5. `20261121000000_business_calendar_booking_customer_contact.sql`
6. `20261121000100_booking_contact_consent.sql`
7. `20261219000100_production_paddle_billing_period_compatibility.sql`
8. `20261219000200_production_vapi_call_usage_no_estimated_backfill.sql`
9. `20261211000100_vapi_call_reservations.sql`
10. `20261211000200_vapi_call_reservation_release.sql`
11. `20261211000300_vapi_inbound_phone_metering.sql`
12. `20261211000400_vapi_call_usage_atomic_settlement.sql`
13. `20261211000500_vapi_duplicate_usage_integrity.sql`
14. `20261213000100_vapi_inbound_reservation_release.sql`
15. `20261213000300_require_current_billing_period_start.sql`
16. `20261213000400_require_current_period_for_booking_holds.sql`
17. `20261214000100_atomic_dashboard_usage_snapshot.sql`
18. `20261216000200_unique_business_calendar_resource_owner.sql`
19. `20261219000300_production_paddle_transaction_event_ordering.sql`
20. `20261219000400_vapi_dashboard_recent_call_history.sql`
21. `20261222000100_legal_policy_acceptances.sql`
22. `20261223000100_production_server_role_table_acl.sql`
23. `20261223000200_security_definer_search_path.sql`
24. `20261224063143_google_calendar_connection_generation_fencing.sql`
25. `20261224070000_paddle_webhook_durable_queue.sql`
26. `20261224110000_unique_business_owner.sql`
27. `20261224130000_calendar_booking_uncertain_holds.sql`
28. `20261224172604_calendar_booking_owner_resolution.sql`
29. `20261225000100_unindexed_foreign_key_indexes.sql`
30. `20261225125758_account_export_vapi_usage_rpc.sql`
31. `20261227132936_paddle_customer_ownership_intents.sql`
32. `20261228065304_paddle_checkout_identity_upsert_permissions.sql`
33. `20261228092816_google_calendar_pending_selection.sql`
34. `20261229160000_calendar_booking_connection_generation_fencing.sql`
35. `20261229170000_calendar_booking_live_write_lease_fencing.sql`
36. `20261231170000_google_calendar_app_created_appointments_calendar.sql`

**New candidate step 34 — Calendar booking connection-generation fencing:** the earlier reserve and completion RPCs checked the active Calendar account and ID but did not require the persistent connection generation captured before provider access. OAuth disconnect/reconnect, same-account reauthorization, and Calendar selection changes advance that generation. The new migration replaces the reserve/complete RPC signatures with generation-required, service-role-only forms, using the same business → generation → connection lock order as OAuth changes. Vapi booking and owner-side reconciliation pass the captured generation so old requests cannot reserve/confirm after the connection is superseded. The matching rollback-only regression is Test 19. The 34/19 PostgreSQL 17 result on code/test head `944e544b037f68f174e848e24cf489a0d4ba42f6` validates the generation-fenced reserve/complete predecessor only. PR #36 then added the live-write lease guard: Calendar switch, disconnect, same-account OAuth save and reconnect-required refresh result are refused while a non-expired creating booking hold is active. Test 19 verifies those attempts leave the generation, selected Calendar, connection status and stored credential unchanged, then confirms owner changes proceed after the booking is complete. The exact 35/19 PostgreSQL 17 rehearsal passed on code/test head `ce43894a0993e782bcefe5f3d9bddd0dffb620bf`; all six required PR workflows passed on that exact head. The migration remains unapplied to Staging and Production.

**New candidate step 35 — Calendar live-write lease fencing:** reserve and complete generation checks alone leave a gap after a booking hold is committed but before the provider event POST. Migration 35 replaces the existing Calendar connection mutation RPCs so a connection-changing operation locks the per-business generation row and refuses to switch/disconnect/reauthorize while a non-expired `creating` booking hold exists. Reconnect-required refresh failures also take the conflicting lock and cannot invalidate the connection during that window. This prevents a customer booking from being written to a Calendar that the owner switched away from during the active booking operation. The existing uncertain-hold path still handles expired leases and ambiguous Google responses. Test 19 covers the blocked mutation RPCs and safe resumption after completion. The exact 35/19 PostgreSQL 17 rehearsal passed on code/test head `ce43894a0993e782bcefe5f3d9bddd0dffb620bf`; no Staging or Production migration was applied.

**New candidate step 36 — Febily-created Appointments calendar:** migration `20261231170000_google_calendar_app_created_appointments_calendar.sql` adds `business_calendar_connections.appointments_calendar_id` and a postgres-owned SECURITY DEFINER wrapper that calls the already generation-fenced, live-booking-lease-aware connection-save RPC, then stores the distinct Febily-created Appointments calendar ID in the same transaction. The wrapper is service-role-only and pins `search_path = pg_catalog, public, pg_temp`. Its rollback-only Test 20 verifies the new column and RPC privileges, rejects a blank calendar ID, wrong owner and stale connection generation without creating a connection, then proves a valid owner save stores the selected salon calendar, distinct Appointments calendar, encrypted token and granted scope set while advancing the existing generation. Staging postconditions are present; Production lacks the column/RPC. This candidate step is not covered by the prior 35-migration approval and must not be applied to Production until the full 36/20 PostgreSQL 17 rehearsal, release-day backup/live preflight, and separate explicit owner approval pass. PostgreSQL exposes the wrapper under the 63-character identifier `save_business_google_calendar_connection_with_appointments_cale`; application RPC calls must use this exact stored name.

### Six original migrations excluded or replaced

| Original migration | Production treatment |
|---|---|
| `20261030000000_paddle_webhook_events.sql` | Skip: the ledger, index, RLS and grants already exist in Production. |
| `20261030000001_paddle_event_rpc.sql` | Skip: the claim RPC and legacy subscription RPC already exist; candidate 001 replaces/hardens the subscription RPC while preserving the claim RPC. |
| `20261030000002_require_verified_subscription_owner.sql` | Superseded by candidate 001's strict legacy update-only overload and verified eight-argument RPC. |
| `20261211000000_vapi_call_usage_metering.sql` | Replace with candidate 002; the original migration estimates missing period starts from one month before the end date. |
| `20261213000200_atomic_paddle_billing_period.sql` | Superseded by candidate 001; its own header restricts it to Preview/Staging. |
| `20261216000100_paddle_transaction_event_ordering.sql` | Replace with candidate 003, which preflights the existing transaction ID column before adding event-ordering metadata. |

Do not apply an excluded original migration together with its Production replacement. Do not include `supabase/tests/*.sql`, seeds, fixtures, or Preview/Staging data in the Production migration package.

## 3. Production-specific blockers to resolve before applying

### A. Production-safe Paddle billing compatibility — prepared, not applied

The original `20261213000200_atomic_paddle_billing_period.sql` is explicitly Preview/Staging-only and remains excluded. Production instead uses the reviewed candidate `20261219000100_production_paddle_billing_period_compatibility.sql` at step 7 of the current 35-file candidate sequence. It preflights the observed Production columns, adds nullable `current_period_start`, restricts the legacy seven-argument RPC to updates of already-linked subscriptions (no new unowned inserts and no orphan claiming), and creates the HMAC-owner-gated eight-argument RPC used by the release webhook. It does not backfill billing periods or mutate existing subscription rows. The candidate's companion rollback-only test verifies the two overloads, service-role-only grants, UUID-shaped identity spoofing rejection and preservation of the existing orphan. The disposable PostgreSQL 17 release rehearsal has passed; this is preparation evidence only. No Production function, schema or data was changed. Do not apply this candidate without a fresh release-day preflight and separate explicit owner approval.

### B. Production Vapi metering without estimated period backfill — prepared, not applied

The original `20261211000000_vapi_call_usage_metering.sql` is excluded from Production because it estimates a missing period start as `current_period_end - interval '1 month'`. The canonical sequence uses `20261219000200_production_vapi_call_usage_no_estimated_backfill.sql` at step 8 instead. It creates the usage ledger and usage-seconds RPC without estimating any historical start; missing/unknown period starts remain NULL and fail closed until an authoritative Paddle event supplies the exact value. The candidate's companion rollback-only test passed against the observed Production baseline in disposable PostgreSQL 17 CI. No Production billing period, usage row or subscription row has been backfilled or changed. Migrations 18 and 19 from the old timestamp list are not the governing order: follow the exact 35-file dependency order above and the mirrored runbook.

### C. Existing unlinked Production subscription — investigation required

**Read-only owner evidence reviewed December 19, 2026:**

- The Production `public.subscriptions` table returned exactly one row. Its status is `active`, but `current_period_end` is in May 2024; the row was created October 10, 2026 and last updated October 12, 2026.
- The row has a Paddle subscription ID and transaction ID, but both `user_id` and `business_id` are null.
- The owner searched the exact subscription ID in Paddle Live and Paddle Sandbox with Status=All; neither environment returned a match.
- The owner searched the exact transaction ID in Paddle Live and Paddle Sandbox with Status=All; neither environment returned a match.
- No row was changed, canceled, refunded, deleted, or migrated during this investigation.

**Code-path finding:** the repository's `main` branch implementation of `src/routes/api/paddle/webhook.ts` writes subscriptions directly with the Supabase service-role client. It accepts `custom_data.user_id` when it merely matches UUID syntax; it does not verify the checkout-identity HMAC. When the value is absent it omits `user_id`, and its direct insert can create an unowned subscription. The release branch replaces this with a webhook that verifies the signed checkout identity and sends the verified user ID to the service-role-only eight-argument RPC. The Production cutover must replace the legacy webhook; changing the SQL RPC alone does not block direct writes made by the old main-branch handler. The durable Paddle event ledger is introduced by the later release migration `20261030000000_paddle_webhook_events.sql`; the October 10 row predates that migration, so the new event ledger cannot be assumed to explain its origin.

**Interpretation:** the record is consistent with an orphan created by the older webhook path, but the searches do not prove whether it was once a real subscription, whether it was later deleted, or whether the current Live/Sandbox seller accounts are the same accounts that originally sent the webhook. The owner confirmed on December 19, 2026 that the Live seller display name “Lyrex” is the same intended merchant account used for Febily; Lyrex was the earlier planned site name. The label difference is therefore not evidence of a wrong merchant account.

**Additional read-only evidence reviewed December 19, 2026:**

- The Production row's `paddle_customer_id` is populated; exact-ID lookups in Paddle Live and Sandbox Customers with Status=All both returned “No results” (recorded below).
- Paddle Live Account Settings shows Company legal name `Lyrex`, Company display name not set, and Product website not set. The page says Paddle manages these details and directs account holders to `sellers@paddle.com` for changes. The owner clarified that Lyrex was the earlier planned site name and says the website's current public brand is now `Fably`.
- Do not replace a legal company name with a product brand unless Paddle confirms that the field should reflect the actual registered contracting entity and the legal details are correct. Once the final public brand and canonical website URL are confirmed, request the appropriate display-name/product-website updates from Paddle Support; no account setting has been changed.

**Customer lookup update, December 19, 2026:** The owner searched the exact Production-row customer ID in Paddle Live `Customers` with Status=All; the dashboard returned “No results.” Together with the earlier Live/Sandbox subscription and transaction ID no-matches, this is consistent with an orphaned legacy row, but it does not establish whether the customer was deleted, whether the IDs belong to a former merchant environment, or the original webhook event.

**Provider lookup completed, December 19, 2026:** The owner searched the exact customer ID in the confirmed Paddle Sandbox `Customers` page with Status=All; the dashboard returned “No results.” The customer ID, subscription ID, and transaction ID from this single Production row therefore returned no matches in either the intended Live or Sandbox seller dashboards. This makes the row a strong orphan/legacy-record candidate, but it does not establish its full history or prove that deletion is safe. Preserve it unchanged pending a reviewed data-repair decision. Do not create, refund, cancel, edit, or delete provider records.

### D. Live Production schema inventory — read-only owner query, December 19, 2026

A read-only SQL inventory was run directly in the Supabase project labelled **Production**. It returned 18 rows covering the migration-history marker, seven expected application tables, and ten expected RPC functions.

**Observed objects:**
- Present tables: `public.subscriptions` and `public.paddle_webhook_events`.
- Missing expected tables: `public.business_calendar_connections`, `public.business_calendar_oauth_states`, `public.business_vapi_phone_numbers`, `public.vapi_call_reservations`, and `public.vapi_call_usage`.
- Present expected RPCs: `public.claim_paddle_webhook_event(text, text, timestamptz)` and one overload of `public.apply_paddle_subscription_event`.
- Missing expected RPCs: `activate_vapi_call_reservation`, `get_vapi_subscription_usage_seconds`, `record_vapi_call_usage_and_settle`, `release_vapi_call_reservation`, `release_vapi_inbound_call_reservation`, `reserve_vapi_call_minutes`, `reserve_vapi_inbound_call_minutes`, and `settle_vapi_call_reservation`.
- The query reported `supabase_migrations.schema_migrations` as missing. Do not infer which individual migration files have or have not been applied solely from this absence; the existing Paddle table/functions prove that at least some Paddle-related schema is already present, but migration tracking is unavailable in the expected location.

- The owner subsequently pasted the complete `pg_get_functiondef` result for the installed seven-argument function. Direct source review confirms there is no `verified_owner_required` guard in either branch: if an existing subscription row has `user_id IS NULL` and `p_user_id IS NULL`, the function continues and updates that unowned row; if no row exists and `p_user_id IS NULL`, it continues to insert a new unowned subscription. It does contain owner-mismatch checks when both IDs are non-null, business-owner validation, event-order protection, `FOR UPDATE`, and `current_period_end` handling. It does not reference or write `current_period_start`. The release branch's corrective seven-argument migration `20261030000002_require_verified_subscription_owner.sql` adds both missing-owner rejection paths; the later eight-argument migration `20261213000200_atomic_paddle_billing_period.sql` carries those guards and writes both billing-period boundaries atomically, but its header explicitly limits it to Preview/Staging.

- A further targeted read-only query returned `has_period_start_column=false`, `has_period_end_column=true`, and `function_handles_period_start=false`. Its two regex checks for particular null-owner guard patterns returned false. Treat those regex results only as “the exact text pattern was not found”; inspect the full `pg_get_functiondef` before concluding there is no logically equivalent owner check. The missing `subscriptions.current_period_start` column is a confirmed schema gap and must be accounted for before any Vapi metering migration or application rollout. No Production schema was changed.
- The follow-up read-only `pg_proc` audit returned exactly two rows: `claim_paddle_webhook_event` and one `apply_paddle_subscription_event` overload. Both are `SECURITY DEFINER`, both have `search_path=public, pg_temp`, and both return the expected `text` / `jsonb` types. The privilege checks show `anon` cannot execute either, `authenticated` cannot execute either, and `service_role` can execute both. A subsequent read-only argument audit returned exactly one `apply_paddle_subscription_event` row with `pronargs = 7`; no eight-argument overload exists in Production. The screenshot clipped the full argument text, so exact identity argument types and full function source still require a narrow follow-up. No function was called or changed by these inspections.

**Paddle webhook-ledger audit — read-only, December 19, 2026:**

The owner ran a full read-only JSON audit of `public.paddle_webhook_events` and `public.claim_paddle_webhook_event(text,text,timestamptz)`. The table has the seven columns expected by `20261030000000_paddle_webhook_events.sql`: `event_id` (text, non-null), `event_type` (text, non-null), `occurred_at` (timestamptz, non-null), `received_at` (timestamptz, non-null default now), `processing_status` (text, non-null default processing), `processed_at` (nullable timestamptz), and `last_error` (nullable text). Its primary key uniquely indexes `event_id`; its processing status check permits processing/processed/failed; and `paddle_webhook_events_status_received_idx` exists.

RLS is enabled (but not FORCE RLS), the table owner is `postgres`, and there are no explicit RLS policies. `anon` and `authenticated` have no SELECT/INSERT/UPDATE/DELETE/TRUNCATE privileges. `service_role` has all table privileges under the original migration's `GRANT ALL`. The webhook application paths only read, insert/upsert and update ledger events; repository code has no delete/truncate/references/trigger path. The Production-specific candidate replaces `GRANT ALL` with an explicit `SELECT, INSERT, UPDATE` allowlist for `service_role`, revoking `DELETE`, `TRUNCATE`, `REFERENCES`, and `TRIGGER`; its disposable SQL test verifies this least-privilege boundary. The claim RPC is `SECURITY DEFINER`, uses `search_path=public, pg_temp`, returns text, and is executable by `service_role` only. Its body matches the original migration's behavior: insert a processing claim; reclaim a failed event or a processing event whose lease is older than five minutes; return processed for completed duplicates and busy for a live in-progress claim. No ledger object needs to be recreated, and the initial ledger/function migrations must be excluded from the Production-specific apply set. This audit did not enumerate RLS policy definitions or write/execute any event claim.

**Interpretation:** Production is partially prepared and does not contain the complete schema expected by the release-branch application. The inventory is not a migration history, full schema diff, or authorization to migrate. Do not run the complete migration directory, re-run the first Paddle migrations, or assume the missing migration-history schema means the database is empty. First determine the exact existing object definitions, signatures, grants, RLS settings, columns, constraints, and preconditions against each reviewed migration. The existing subscription row identified above remains an unresolved orphan candidate and must not be deleted.


**Production-specific candidates prepared in GitHub, December 19, 2026:**

- `supabase/migrations/20261219000100_production_paddle_billing_period_compatibility.sql` checks the known subscription columns, adds `current_period_start` as nullable, restricts the legacy seven-argument RPC to updates of already-linked subscriptions (no new inserts and no orphan claiming, even when passed a UUID-shaped owner), creates the eight-argument atomic RPC for writes from the HMAC-verifying release webhook, and restores `service_role`-only execution grants. It does not backfill billing dates or mutate subscription rows. Its companion `supabase/tests/20261219000100_production_paddle_billing_period_compatibility_test.sql` checks both overloads, grants, ownerless creation, UUID spoofing, and existing-orphan non-mutation.
- `supabase/migrations/20261219000200_production_vapi_call_usage_no_estimated_backfill.sql` is the Production replacement for application migration 10 (`20261211000000_vapi_call_usage_metering.sql`). It creates the usage ledger and usage-seconds RPC but deliberately omits the Staging migration's `current_period_end - interval '1 month'` estimate. A row with no authoritative Paddle period start remains NULL and must fail closed for metering until a verified Paddle event supplies an exact start. Its companion `supabase/tests/20261219000200_production_vapi_usage_migration_test.sql` asserts that behavior and the table/RPC grants.

- `supabase/migrations/20261219000300_production_paddle_transaction_event_ordering.sql` adds the nullable `subscriptions.paddle_transaction_event_occurred_at` column after verifying the existing `paddle_transaction_id` column. It performs no backfill and preserves the existing transaction references. Its companion `supabase/tests/20261219000300_production_paddle_transaction_event_ordering_test.sql` verifies that behavior.

The GitHub Actions workflow `.github/workflows/production-paddle-sql-compatibility.yml` has now successfully rehearsed all three Production-specific candidates against a disposable PostgreSQL 16 database using a minimal fixture matching the observed Production baseline. The expanded candidate 001 test passed **32/32** assertions, including the Paddle event-ledger RLS/least-privilege boundary (`service_role` retains only SELECT/INSERT/UPDATE; DELETE/TRUNCATE/REFERENCES/TRIGGER are denied; `PUBLIC`, `anon`, and `authenticated` have no table ACLs). The atomic billing-period test passed 7/7 assertions. Candidate 002 passed all 13 schema/permission/no-estimated-backfill assertions, including no direct table privileges for `service_role` on the historical Vapi usage ledger (access is through the approved SECURITY DEFINER RPCs). Candidate 003 passed all 4 transaction-ordering/preservation assertions. All tests completed successfully and rolled back. **56 assertions in total passed.** On commit `d679d959afb2a421976cdc16a3197f8ea8b87360`, Production Paddle SQL compatibility #117, Quality checks #466, and Release Chain quality #393 passed. A sequenced draft runbook is in `docs/PRODUCTION_MIGRATION_RUNBOOK_DRAFT.md`. The earlier full local restore rehearsal applied the original 22 migration set, not these three new Production variants. The guarded 19-migration Production-specific sequence has since completed successfully against the December 18 restored local Production baseline on December 19, 2026, and all four rollback-only regression tests passed. **No candidate has been executed against the real Supabase Production database.** Before Production, obtain a fresh full backup, repeat the read-only live schema/constraint/grant preflight against the current project, review the final migration sequence and rollback plan, estimate locks, and coordinate the verified-webhook deployment cutover. For Production, the no-estimate Vapi migration replaces (not follows) the original Staging migration 10. The old main-branch webhook must be replaced by the release webhook that verifies the checkout-identity HMAC before any subscription writes are re-enabled.

### D.1 Read-only Vapi and Calendar schema inventory — December 19, 2026

The owner ran a second read-only Production inventory. Confirmed present in `public.businesses`: `owner_id uuid` and `updated_at timestamptz`. Confirmed absent: `vapi_assistant_id`, `vapi_provisioning_status`, `vapi_provisioned_at`, `vapi_provisioning_started_at`, `vapi_provisioning_error`, and `businesses_vapi_provisioning_status_check`.

All six release tables in this check are absent: `business_calendar_connections`, `business_calendar_oauth_states`, `business_calendar_booking_holds`, `business_vapi_phone_numbers`, `vapi_call_usage`, and `vapi_call_reservations`. This confirms they should be created by the ordered application migrations, not repaired in place. `btree_gist` is available in the database installation but is not currently installed; the booking-holds migration `20261116000000_business_calendar_booking_holds.sql` begins with `create extension if not exists btree_gist`. Reconfirm extension-creation permissions in the restored full-schema rehearsal; do not manually install it in Production during this audit.

### D.2 Earlier full local backup/restore and 22-migration rehearsal — December 18–19, 2026

The owner already completed a local restore rehearsal; this work must not be repeated. The December 18 Production `roles.sql`, `schema.sql`, and `data.sql` exports were verified as non-empty and checksummed. On the isolated local Supabase stack, `roles.sql` could not be applied because the local stack reserves `supabase_admin`; that single-transaction attempt rolled back. The Production schema and data exports then restored successfully into the local `postgres` database. The restored application row counts were 1 business, 1 subscription, and 0 Paddle webhook event rows.

The owner copied the 22 original migration files from the release branch into `~/febily-restore-rehearsal/supabase/migrations`, verified the copy against the branch, and applied the ordered migrations locally. The first loop exited when a migration error closed the shell; inspection showed the 22nd calendar-resource migration needed a corrected DO delimiter. That final migration was applied separately with exit code 0, and the follow-up object audit returned **9/9 tables, 9/9 columns, 17/17 functions, and 5/5 indexes** with no missing items. The local database therefore contains the restored Production data plus all 22 original release migrations. These were the original application migrations, not the three Production-specific candidates in this PR.

A separate local database `febily_production_baseline` was created and the original `schema.sql` restored schema-only after creating local Supabase compatibility prerequisites (including an `auth.users(id)` placeholder). It intentionally has no Production data. A same-tool PostgreSQL `pg_dump --schema-only` comparison between the baseline public schema and the locally migrated public schema produced a 2,128-line raw diff; the structural scan found **83 added statements and 0 removed structural statements**. This is useful additive-change evidence, not an approved Production apply script, and it predates the three Production-specific candidates.

The guarded script `scripts/local/rehearse-production-baseline.sh` has now completed successfully on the owner's PC against the already-created local `febily_production_baseline`. It applied the 19-item Production-specific sequence, passed all four rollback-only regression tests, preserved the three public-table row counts (businesses=1, subscriptions=1, paddle_webhook_events=0), and confirmed Supabase Production was not contacted. Do not reinstall Supabase, re-export the backup, re-restore the original data, or reapply the original 22 migrations. The script is intentionally not idempotent and must not be rerun against the already-migrated baseline. Do not treat this successful local rehearsal as permission to apply SQL to Production.

### D.3 Read-only full-backup contents inventory — completed December 19, 2026

The owner ran `scripts/local/inspect-production-backup.sh` against the existing December 18 backup. All three SQL files passed the SHA-256 manifest check. The inventory reported:

| Backup component | Schema definitions in `schema.sql` | COPY data in `data.sql` |
|---|---:|---:|
| `public` application tables | 3 | businesses 1 row; subscriptions 1 row; paddle_webhook_events 0 rows |
| `auth.users` | Managed schema supplied by local Supabase | 2 rows |
| `auth.identities` | Managed schema supplied by local Supabase | 2 rows |
| `auth.sessions` | Managed schema supplied by local Supabase | 6 rows |
| `storage.buckets` | Managed schema supplied by local Supabase | 0 rows |
| `storage.objects` | Managed schema supplied by local Supabase | 0 rows |

**Interpretation:** This is the standard Supabase platform backup format, not evidence that the Auth/Storage schema was accidentally omitted. Supabase's supported platform-to-self-hosted restore process intentionally excludes managed `auth`, `storage`, `cron`, and `vault` schema definitions from `schema.sql`, while `data.sql` includes the Auth/Storage records. A fresh local Supabase stack supplies its own compatible managed service schemas; the dump's data is restored into those tables. The local platform stack's Auth/Storage versions can differ from the managed project's versions, so the restore must be tested and any version/column mismatch investigated before migration rehearsal. See the current [Supabase platform restore guide](https://supabase.com/docs/guides/self-hosting/restore-from-platform).

Storage bucket/object metadata row counts are both zero in this backup; no Storage object bodies are present in the SQL export. The Auth dump contains highly sensitive account data (including password hashes and active session/refresh-token material). Keep `roles.sql`, `schema.sql`, `data.sql`, and checksums in private local storage only; never upload them to GitHub or chat, and remove temporary copies when the restore work is complete.

The inventory itself was read-only. It did not connect to PostgreSQL, execute SQL, restore data, or modify the backup. A second independent local Supabase native stack, `febily-role-parity` (stack ID prefix `de5b88f2`), was provisioned on December 20, 2026. All three backup SQL checksums passed; `schema.sql` and `data.sql` were restored into the new stack, with Auth/Storage schemas supplied by the local platform stack. The second stack reported 27 `auth` tables and 12 `storage` tables, and the inspected counts matched the backup: `auth.users=2`, `auth.identities=2`, `auth.sessions=6`, `storage.buckets=0`, `storage.objects=0`, `public.businesses=1`, `public.subscriptions=1`, and `public.paddle_webhook_events=0`. This confirms the inspected public and Auth/Storage data rows in a second independent stack, but not exact managed-service-version parity, custom Auth/Storage policies/triggers, or complete role/default-privilege parity. Neither the original `roles.sql` nor the CLI-generated role-only export was imported: the original dump failed on the reserved `supabase_admin` role, and the generated file still contained an `ALTER ROLE supabase_admin` statement. The `anon`, `authenticated`, and `authenticator` statement timeouts did match the Production export (3s/8s/8s). A complete role/default-privilege comparison remains a separate open item; do not repeat the completed restore/migration rehearsal solely for that limitation. Use only privately stored connection strings; never share them in chat.


The release branch now includes `scripts/local/inspect-production-backup.sh`. Before selecting a full restore method, run it against the existing December 18 SQL backup. It checks the existing SHA-256 manifest and reports schema table-definition counts plus COPY block/row counts for key Auth, Storage, and public application tables. It does not connect to a database, execute SQL, print row contents, or change the backup. Automated tests exercise the parser and confirm that a deliberately modified SQL file fails checksum verification before any inventory is accepted.

The official restore guide also requires checking non-default extensions and public-schema default privileges before replay. It warns that Auth/Storage service versions may differ and that a successful data import does not restore JWT secrets, custom Auth/Storage policies or triggers, cron jobs, Vault secrets, or Storage file bodies. Those omitted items are not necessary to claim a successful database migration rehearsal, but must be documented as restore limitations. Do not import Auth records into an already-populated Auth schema or into the existing migrated rehearsal database.

### E. Live Production preflight

Before any Production migration:
1. Take a fresh Production backup immediately before the maintenance window. The December 18 backup is a rehearsal input, not the release-day backup.
2. Preserve roles, schema, and data dumps with checksums in secure storage. Separately preserve Storage object contents if a complete project recovery point is required; the SQL dump's Storage metadata is not the underlying object files.
3. Verify that the backup can be restored in an isolated project/database, and record the limitations of the restore rehearsal.
4. Confirm the exact live Production schema, extensions, constraints, indexes, RPC signatures, row counts, and subscription billing-period values against the reviewed baseline. Do not rely on a stale local snapshot.
5. Check calendar resource canonicalization/duplicate preconditions and subscription data assumptions before unique indexes or data backfills.
6. Estimate table locks and migration duration, identify any migration that needs an online/concurrent strategy, and agree an operator-visible maintenance window.
7. Confirm webhook deliveries, cron, and customer-facing writes are paused or safely gated as appropriate for the actual migration sequence.

## 4. Production apply procedure — not yet authorized

Once the blockers are resolved and separate approval is recorded:

1. Freeze the exact release commit and exact approved SQL package. No moving branch refs during the maintenance window.
2. Capture a fresh pre-migration Production recovery point and verify checksums/restore evidence.
3. Run only the approved application migrations in the exact 35-file dependency order in Section 2 and the canonical runbook, one file at a time, with immediate error stop and captured output. **Do not use a lexicographic migration glob or generic `supabase db push`.** Do not use a blind loop that closes the shell on error; do not rerun a partial batch automatically.
4. Keep `supabase/tests/*.sql`, seed fixtures, Preview test data, and Staging-only migrations/data out of Production.
5. If any migration fails, stop immediately. Record the exact file/error and inspect the transaction outcome before deciding whether to repair forward or restore. Never assume all files either committed or rolled back as a group.
6. Run read-only post-migration checks for table/column/RPC/index/constraint presence, RPC execute grants, row invariants, calendar uniqueness, subscription period validity, and RLS/service-role boundaries.
7. Deploy the matching application code only after the compatible RPC/schema set is installed and checked. Keep all Production launch switches unset/false during this stage.
8. Verify production logs, webhook delivery, scheduled-job authentication, and database health before any feature gate is enabled.
9. Request a separate explicit go-live approval. A passed migration or merged PR is not itself authorization to enable customer traffic.

## 5. Rollback and recovery

These migrations are not a single reversible transaction. Several are additive, some replace functions/constraints, and migration 10 includes a data backfill. Do not promise that a reverse SQL script can safely undo them.

The rollback decision must be made per failure point:
- If a migration fails inside its own transaction, first verify which statements committed; then fix forward or restore only under the approved plan.
- If the matching application has not deployed and all changes are safely additive, leaving the additive schema in place may be safer than attempting destructive reversal.
- If the application has deployed and data writes have occurred, a full database restore may discard post-backup transactions. This requires explicit business approval and a record of how webhook/customer activity will be reconciled.
- Preserve Vapi/Paddle/Google credentials and provider state separately; database restore does not roll back external provider actions.

## 6. Current authorization

**No Production database operation is authorized by this document.** Do not run `supabase db push`, do not paste the migration folder into the Production SQL editor, and do not enable Production launch flags. PR #1 has already merged; source integration is not a substitute for final go-live approval.

Next Production decision is an engineering review of the explicit Staging-only Paddle billing migration and the subscription-period backfill. The Vapi phone-number capacity decision is separate from this database plan.

## 5. Updated Production-specific public-schema baseline rehearsal — December 19, 2026

The guarded script `scripts/local/rehearse-production-baseline.sh` was run successfully on the owner's local Ubuntu/WSL Supabase stack against the separate `febily_production_baseline` database, using the already-restored December 18 Production backup. This disposable target was a restored **public application schema baseline**, not a full Supabase project restore: it imported only the `public` rows for `businesses`, `subscriptions`, and `paddle_webhook_events`, and used minimal local `auth.users(id)` UUID placeholders needed for public foreign keys. It did not restore or validate Supabase Auth user records/sessions, Storage schemas/objects, or every non-public system schema. The script's database URL guards accepted only the two local databases; it did not connect to Supabase Production.

- All 19 migrations in the documented Production-specific runbook sequence completed successfully on the local baseline. This sequence includes the three Production-specific candidates and deliberately excludes the original Vapi usage migration that performs an estimated one-month billing-period backfill.
- All four rollback-only regression tests passed:
  - `20261219000100_production_paddle_billing_period_compatibility_test.sql`
  - `20261219000200_production_vapi_usage_migration_test.sql`
  - `20261219000300_production_paddle_transaction_event_ordering_test.sql`
  - `20261213000200_paddle_billing_period_atomicity_test.sql`
- Each test transaction ended with `ROLLBACK`.
- Final public application row counts on the local baseline were unchanged and matched the backup: `businesses=1`, `subscriptions=1`, and `paddle_webhook_events=0`.
- The script reported: `SUCCESS: all 19 Production-specific migrations and four rollback-only regression tests passed on the LOCAL baseline database.`
- GitHub Actions for exact release commit `5bd7789b3e8f9f52656561c2ee6410bd1c739837` also completed successfully for **Production Paddle SQL compatibility** (run 57), **Quality checks** (run 414), and **Release chain quality** (run 276).

This closes the requirement to rehearse the 19-item Production-specific sequence against the local public-schema application baseline only. A separate full Supabase native-stack restore and the 20-migration/five-test sequence were completed on December 20, 2026 in `febily-role-parity`; all inspected row counts matched the December 18 backup and post-test counts remained unchanged. The remaining restore limitation is complete role/default-privilege parity: neither role SQL export was imported because each included an `ALTER ROLE supabase_admin` statement. Candidate 001 and its broad-grant CI fixture were subsequently corrected, and the disposable SQL compatibility test passed on commit `b20157bd97df921fee84045eec6638ba1b2e0de6`. Do not repeat the completed restore or migration rehearsal just to address role parity. The historical public-schema-only rehearsal does not authorize a Production migration, code merge, deployment, billing action, provider purchase, or phone launch. It does not prove the live Production schema has not changed since the December 19 read-only inventory, determine safe lock duration, or validate live Paddle/Vapi/Google behavior. The overall Production decision remains **NO-GO** until role/default-privilege limitations are accepted or resolved, a fresh Production backup/live-schema preflight and rollback/forward-repair review are complete, all external gates pass, and separate explicit go-live approval is given.


## December 20, 2026 update — second independent native-stack restore and 20-migration replay

A second independent Supabase native stack, `febily-role-parity` (stack ID prefix `de5b88f2`), was provisioned separately from the first stack. The December 18 backup checksums for `roles.sql`, `schema.sql`, and `data.sql` all passed. The public schema and data were restored to this stack; managed Auth/Storage schema definitions were supplied by the fresh local stack. It reported 27 Auth tables and 12 Storage tables. Restored counts matched the backup: businesses=1, subscriptions=1, Paddle webhook events=0, Auth users=2, identities=2, sessions=6, Storage buckets=0 and objects=0.

All 20 Production-specific migrations completed in order on this stack. The five rollback-only tests were run: Paddle billing compatibility, Production Vapi usage migration, Paddle transaction event ordering, Paddle billing-period atomicity, and Vapi dashboard recent call history. The first test initially failed because the restored backup ACLs granted broad table privileges to `anon` and `authenticated` on `paddle_webhook_events`. The owner inspected the actual ACLs, then applied a narrowly scoped local-only `REVOKE ALL PRIVILEGES` for those two browser roles. After that reconciliation, all five tests passed and ended with `ROLLBACK`. This preserved the legacy ownerless subscription row; no real subscription was repaired or relinked.

The final read-only counts remained businesses=1, subscriptions=1, Paddle webhook events=0, Vapi usage=0, Vapi reservations=0, Auth users=2, identities=2, sessions=6. The Vapi dashboard-history test returned 12/12 true assertions. The separate role privilege audit confirmed the browser roles had no direct privileges on the Paddle ledger after reconciliation; `service_role` retained SELECT/INSERT/UPDATE and lacked DELETE/TRUNCATE.

The initial local correction exposed a migration/fixture gap: candidate migration 001 needed to remove browser-role grants itself, rather than depend on a manually corrected database. In commit `b20157bd97df921fee84045eec6638ba1b2e0de6`, the migration was changed to revoke `PUBLIC`, `anon`, `authenticated`, and the previous `service_role` ACL before granting only SELECT/INSERT/UPDATE to `service_role`. The PostgreSQL CI fixture was changed to start with broad grants for `PUBLIC`, `anon`, `authenticated`, and `service_role`, so the candidate migration must perform the hardening. The expanded 32-assertion test and fixture passed in Production Paddle SQL compatibility run #117; Quality checks #466 and Release Chain quality #393 also passed on commit `d679d959afb2a421976cdc16a3197f8ea8b87360`. The CI run is the evidence that the amended migration itself handles the restored broad-grant condition. The already-migrated second stack was not destructively reset or replayed after this targeted migration edit.

**Restore limitation:** the backup's original `roles.sql` was not imported because it includes the Supabase-reserved `supabase_admin` role. The CLI-generated role-only export was also not imported because its content still included an `ALTER ROLE supabase_admin` statement. The three checked role statement timeouts (anon 3s, authenticated 8s, authenticator 8s) matched Production, but complete role/default-privilege parity, other role settings, custom Auth/Storage policies/triggers, and exact managed-service version parity remain unproven. No additional restore or repeat of the 20 migrations/five tests is needed for the current evidence. A fresh Production backup, live-schema/privilege preflight, rollback/forward-repair rehearsal, provider verification, legal/privacy approval, operational readiness and explicit go-live approval remain outstanding. No Production SQL or Production deployment was performed.

## 6. Legal policy acceptance ledger — added December 22, 2026

The release branch now includes `20261222000100_legal_policy_acceptances.sql` and its rollback-only security test. It creates `public.legal_policy_acceptances` with:
- one row per Supabase user and current Terms/Privacy version pair;
- a PostgreSQL-generated `accepted_at` timestamp (not chosen by the browser);
- a foreign key to `auth.users(id)` with cascade on account deletion;
- row-level security enabled;
- no browser-role table privileges; and
- service-role SELECT/INSERT only, with no UPDATE or DELETE grants.

The authenticated `/api/legal/acceptance` endpoint validates the user using Supabase Auth, requires both explicit acceptance flags and exact current versions, performs an idempotent insert, and reads the row back. App API gates check this table rather than user-editable Auth metadata. A rollback-only SQL test verifies RLS and table ACLs. The Production Paddle SQL compatibility workflow has been extended with a minimal Auth-table fixture, applies this additive migration, and runs the ledger privilege test on disposable PostgreSQL.

**Rehearsal status:** the previously completed December 20 full restore and five-test local stack replay predate this new migration. The guarded local Production-baseline script now lists the complete 21-migration release sequence in the same order as `docs/PRODUCTION_MIGRATION_RUNBOOK_DRAFT.md`, including `20261219000400_vapi_dashboard_recent_call_history.sql` before this legal-acceptance migration, and invokes all six rollback-only SQL tests. `tests/production-migration-sequence.test.mjs` enforces the exact sequence and verifies every listed migration/test file exists. This is a static code-level consistency check only: the updated helper has not been executed against a fresh local baseline after the ledger addition. The existing baseline is already migrated and the script is not idempotent; do not rerun it there. A future full rehearsal must use a newly restored isolated baseline. CI's per-migration PostgreSQL compatibility tests are separate from a full 21-step restore/rehearsal and from a fresh release-day Production backup/schema preflight. None of this authorises applying the migration or running the script against Production.

