# Febily Staging migration reconciliation

**Audit date:** December 24, 2026  
**Project:** `Febily-Staging` (`qrffqubafezdiabydaep`)  
**Database:** PostgreSQL 17.11  
**Method:** read-only catalog inspection, rollback-only transactional rehearsals, and six separately approved Staging schema migrations plus the separate legal-policy migration. The Staging database changes documented here did not modify Production or perform migration-history repair.

## Executive result

The release branch contains **36 SQL migration files**. Staging's `supabase_migrations.schema_migrations` ledger now records seven versions: `20261222000100`, `20261224063143`, `20261224092151`, `20261224094313`, `20261224172604`, `20261225125758`, and `20261225135017`; **29 of the 36 repository files have no Staging ledger record**. This count is distinct from the **30-migration Production cutover sequence** in `PRODUCTION_MIGRATION_RUNBOOK_DRAFT.md`; that ordered release sequence deliberately selects/substitutes files and is not a count of unrecorded Staging migrations. The base Google Calendar migration was approved using SQL originally named `20261224000100_google_calendar_connection_generation_fencing`; Supabase assigned `20261224063143`. The Paddle queue migration `20261224070000_paddle_webhook_durable_queue.sql` was separately approved; Supabase recorded `20261224092151`. The SECURITY DEFINER hardening migration `20261223000200_security_definer_search_path.sql` was approved; Supabase recorded `20261224094313`. The owner-resolution SQL was reviewed as `20261224140000_calendar_booking_owner_resolution`; after explicit owner approval, Supabase applied it and assigned ledger version `20261224172604`. Account-export RPC migration `20261225000200_account_export_vapi_usage_rpc.sql` was applied after separate approval; Supabase assigned ledger version `20261225125758`. Calendar uncertain-holds migration `20261224130000_calendar_booking_uncertain_holds.sql` was applied after separate approval; Supabase assigned ledger version `20261225135017`. The repository filenames retain their reviewed source migration prefixes, while the Supabase ledger records the server-assigned application versions. The other 29 files must not be applied or blindly marked applied: the repository includes Production-specific compatibility variants, and many corresponding schema effects already exist in Staging from earlier Staging/Preview migrations or manual setup.

All **12 current public application tables** exist and have RLS enabled, based on the December 25 Staging catalogue inventory. The inspected primary/unique/partial indexes, booking overlap exclusion constraint, Google Calendar resource-ownership uniqueness, Vapi phone mapping uniqueness, reservation and usage-ledger constraints are present and validated. A narrower source comparison found one non-blocking historical definition difference: the booking exclusion constraint lacks the partial predicate in the source migration, but the table's validated CHECK currently restricts rows to the same two statuses. Record this as migration-history drift; do not rebuild the live constraint solely to make its printed definition identical. The current schema is substantially ahead of its migration ledger.

## December 24 follow-up — Paddle durable queue migration applied

After explicit owner approval, `20261224070000_paddle_webhook_durable_queue.sql` was applied to Febily-Staging. Supabase recorded it as migration version `20261224092151` with name `paddle_webhook_durable_queue`. This is the server-assigned migration-ledger timestamp; the SQL file/version in GitHub remains `20261224070000`.

Read-only post-apply verification confirmed:

- PostgreSQL 17.11; `pg_cron` 1.6.4 is installed in `pg_catalog`.
- `paddle_webhook_events` now has nullable `payload`, non-null `attempt_count` (default 0), and non-null `available_at` (default now), plus the queued-state constraint and partial ready-queue index.
- The enqueue RPC is executable by `service_role` only. The processor and transaction-reference helper are executable by `postgres` only; `anon`, `authenticated`, and `service_role` cannot execute the worker/helper.
- Both Cron jobs are active and owned by `postgres`: `febily-paddle-webhook-processor` every 30 seconds, and `febily-paddle-cron-history-cleanup` daily at 03:00 UTC. The cleanup targets only run-history records for those two named Febily jobs older than 14 days.

The 30-second processor's first hosted Staging run succeeded at `2026-12-24 09:24:23 UTC` (`return_message = 1 row`). The daily cleanup job is scheduled for 03:00 UTC and has not reached its first run. No queue events were eligible at the time of this run. The existing event ledger remained at 127 rows: 120 `processed` and seven `failed`. No existing event was modified or replayed. The migration, schedules, ACLs, and first hosted worker invocation are therefore verified; an end-to-end real webhook enqueue and business-event settlement are still unproven.

No Production extension, migration, schedule, function, or setting was changed.

## December 25 follow-up — Calendar booking migration dependency gap identified before approval

A live Staging schema check before approval found a mismatch between the applied owner-resolution functions and their required booking-hold schema. `business_calendar_booking_holds` then lacked `google_calendar_id` and `google_calendar_account_email`; its validated status constraint permitted only `creating` and `confirmed`; and its reservation function was the old six-argument signature. The current application code selects both identity columns and calls the eight-argument reservation RPC. This was a real Staging dependency gap.

The pre-apply inspection found 18 existing booking-hold rows; all 18 were `confirmed`, all 18 had `google_event_id`, and there were zero expired `creating` rows. Migration 27 adds the two identity columns as nullable and permits the legacy both-null pair, preserving these records without inferring Calendar identity. It changes the reservation RPC signature and exclusion constraint so `creating`, `uncertain`, and `confirmed` remain protected. The migration passed the exact 30-migration/16-test disposable PostgreSQL rehearsal, including its subsequent owner-resolution tests. The owner approved Staging-only apply on December 25; the actual server-assigned ledger version and post-apply verification are recorded below. Production was not changed.

## December 25 follow-up — hosted Paddle worker and queue path verified in Staging

Read-only inspection of the hosted scheduler confirms `pg_cron` 1.6.4 is installed in `pg_catalog`; `public.process_paddle_webhook_events()` exists; and the two named jobs are active, owned by `postgres`, and pointed at the expected database/commands: `febily-paddle-webhook-processor` every 30 seconds and `febily-paddle-cron-history-cleanup` daily at 03:00 UTC. In the last 24 hours the processor recorded **2,877 succeeded** invocations and the history-cleanup job recorded one succeeded invocation. No job failure status appeared in that window.

The current hosted ledger contains **132** rows: **125 processed**, **7 failed**, **0 queued**, and **0 processing**. The seven failed rows are historical (November 4–19), all have `attempt_count=0`, `payload IS NULL`, and `last_error='verified_owner_required'`. They predate the current durable-payload path and cannot be replayed from this ledger; they remain quarantined and were not modified. Five records received on December 24 after the queue migration are marked processed but also have `payload IS NULL` and `attempt_count=0`, so they are not treated as proof that the durable queue path processed a new provider payload.

A rollback-only hosted Staging transaction then exercised the actual new queue path under its intended roles: `service_role` called `enqueue_paddle_webhook_event` and received `queued`; the same event ID returned `duplicate` on a second enqueue; `postgres` called `process_paddle_webhook_events()` and claimed/processed exactly one event with zero retries/quarantines; the synthetic subscription was linked to the verified owner and its initial transaction reference was attached. The transaction rolled back. A follow-up check confirms no synthetic event, subscription, or transaction reference remains and the hosted ledger counts remain 132/125/7/0/0.

**Scope of acceptance:** this proves the live Staging Cron schedule and database queue/owner/transaction processing path with synthetic data only. It does not prove a real Paddle Sandbox webhook reached the endpoint, does not validate the Live Paddle account/secret pairing, and does not authorize Production. A real signed provider delivery plus matching worker settlement remains a separate release gate. No live Paddle event was sent or replayed.

## December 25 follow-up — Calendar uncertain-holds prerequisite applied to Staging

After explicit owner approval, `20261224130000_calendar_booking_uncertain_holds.sql` was applied to **Febily-Staging only**. Supabase assigned ledger version `20261225135017`; the reviewed source file SHA is `ce352262e8ac9a3ed86d4dd2caded110d8581017`. No Production migration, configuration, or provider state was changed.

Post-apply catalog verification confirms:
- `public.business_calendar_booking_holds` remains postgres-owned with RLS enabled.
- `google_calendar_id` and `google_calendar_account_email` now exist; the new identity check constraint and status check constraint are validated.
- The exclusion constraint continues to cover `creating`, `uncertain`, and `confirmed` intervals.
- The legacy six-argument reservation function is absent; the eight-argument identity-aware reservation function exists.
- `mark_business_calendar_booking_uncertain(uuid,uuid)` and `complete_business_calendar_booking(uuid,uuid,uuid,text)` exist.
- All three new/updated functions are postgres-owned SECURITY DEFINER functions with `search_path=pg_catalog, public, pg_temp`; `service_role` can execute them; PUBLIC, `anon`, and `authenticated` cannot.
- The original **18/18 booking holds remain present and confirmed**, each with its existing Google event ID. Both new identity columns are NULL for all 18 legacy rows; there are no partial identity pairs, no `creating`/`uncertain` rows, and no unexpected statuses.

A service-role transaction smoke check called the new reservation/uncertain/completion functions with random non-existent business/booking IDs; they returned `business_not_owned`, `false`, and `false` respectively. Two synthetic-fixture transactions then exercised the actual hold lifecycle, including one run with `SET LOCAL ROLE service_role` for the application-facing RPC calls: wrong Calendar rejected; current Calendar accepted; hold claimed; transition to `uncertain`; overlap still blocked; exact-event completion idempotent; and an expired `creating` lease promoted to `uncertain` while preserving overlap. Both tests rolled back. A post-rollback count confirms there are still exactly 18 real Staging holds, all confirmed, with zero active/uncertain holds and no synthetic business, subscription, or connection rows. This exercises the database access path under the real server role without creating an external appointment or contacting Google.

Supabase post-DDL security/performance/health checks completed. Existing warnings remain: leaked-password protection disabled, `btree_gist` installed in `public`, seven intentional RLS-enabled/no-policy backend tables including booking holds, and four unindexed foreign keys. The recreated overlap index is newly reported as unused until normal booking traffic exercises it. No new function-execution or health failure was reported.

**Remaining acceptance:** no real appointment was created and no Google Calendar external write was performed during this database migration. A controlled Staging booking/uncertain-hold functional acceptance is still outstanding; the OAuth connect/disconnect/reauthorization tests remain separately complete. Production remains untouched.

## December 24 follow-up — Calendar owner-resolution migration applied

After explicit owner approval, the reviewed SQL named `20261224140000_calendar_booking_owner_resolution` was applied to **Febily-Staging only**. Supabase recorded server-assigned ledger version `20261224172604`; the repository migration/test filenames and guarded rehearsal script now use that actual version.

Read-only post-apply verification confirmed all five expected RPCs exist: owner-scoped uncertain-booking listing, atomic Calendar selection, generation-advancing OAuth credential save, generation-checked token-refresh result recording, and generation-bound uncertain-hold release. Each is SECURITY DEFINER with `search_path=pg_catalog, public, pg_temp`; `service_role` has EXECUTE, while `anon` and `authenticated` do not. The four-argument legacy release signature is absent and the five-argument generation-bound signature is present.

The apply preserved the live Staging data observed in the preflight: **four connected Calendar connections**, **four per-business generation rows** (maximum generation 1), zero revoked or reconnect-required connections, and all **18 existing booking holds**. The migration does not alter connection/booking rows or call Google. The rollback-only SQL test remains restricted to the disposable CI database and was not run against hosted Staging. No Production migration or OAuth operation was performed.


## December 24 follow-up — SECURITY DEFINER hardening applied

After explicit owner approval, `20261223000200_security_definer_search_path.sql` was applied to Febily-Staging. Supabase recorded server-assigned ledger version `20261224094313` with name `production_security_definer_search_path`; the GitHub source filename remains `20261223000200_security_definer_search_path.sql`.

Read-only post-apply verification found 27 public SECURITY DEFINER functions in total: 26 application functions and the platform-owned `rls_auto_enable()` event-trigger helper. All 26 application functions now use `search_path=pg_catalog, public, pg_temp`. The helper retains its narrower `pg_catalog`-only path, remains owned by `postgres`, and has no EXECUTE grant for `PUBLIC`, `anon`, `authenticated`, or `service_role`. The `ensure_rls` event trigger remains enabled and postgres-owned. The Paddle worker and transaction-reference helper remain postgres-only; ordinary application RPCs retain their service-role execution access. No application function body or business row was changed.

The rollback-only regression test `20261223000200_security_definer_search_path_test.sql` passed against Staging. It verified the application function paths/grants and created a transient public test table to confirm the event trigger still enables RLS; the test transaction rolled back. A fresh Supabase issue scan no longer reports the SECURITY DEFINER helper as executable by browser roles. Remaining warning-level findings are the existing `btree_gist` extension in `public` and disabled leaked-password protection; neither was changed by this migration.

No Production migration, function, ACL, or setting was changed.

### Exact index and generated-column comparison

The 11 named application indexes declared by the inspected migration files match the live Staging definitions, including the partial predicates on assistant IDs, active phone mappings, lease rows and canonical Calendar resources, plus the descending call-history time index. All 27 inspected application indexes report both `indisvalid = true` and `indisready = true`. The additional phone-number, Vapi phone-ID and Vapi call-ID unique indexes are supplied by inline table constraints; the business-owner index is part of the pre-existing baseline. The generated `business_calendar_connections.calendar_resource_key` expression also matches the source migration: `primary` resolves to the normalized account email, email-shaped calendar IDs are lowercased, and opaque IDs are trimmed.

The exact `pg_policies` inventory contains six policies across three tables: three owner-scoped policies on `businesses` (authenticated INSERT, UPDATE and SELECT), one owner-scoped SELECT policy on `subscriptions`, and service-role INSERT/SELECT policies on `legal_policy_acceptances`. The remaining **seven application tables have RLS enabled but no explicit policies**: `paddle_webhook_events`, the three Calendar tables, `business_calendar_booking_holds`, `business_vapi_phone_numbers`, `vapi_call_usage`, and `vapi_call_reservations`. These backend tables are accessed by the server role or restricted SECURITY DEFINER RPCs; browser roles do not have an RLS policy path to their rows. The candidate ACL migration preserves the four owner policies and two legal-acceptance service-role policies while stripping browser grants that would otherwise allow access to the owner tables.

The safe outcome is not `supabase db push` and not mass insertion into `schema_migrations`. Reconstruct migration history only after a per-file schema/function/policy/ACL comparison and evidence of the path by which the live Staging schema was created. Treat the ledger as **unreconciled**, not as a reliable execution log.

## Migration-by-migration evidence

“Footprint present” means the corresponding principal table, column, index, constraint, or function signature was found in the live database. It is not proof that the named file ran, ran in order, or produced an identical function body.

| Migration | Observed Staging evidence | Reconciliation |
|---|---|---|
| `20261030000000_paddle_webhook_events.sql` | `paddle_webhook_events` and its processing-status/received index exist; subscription event-ordering field exists. | Footprint present; ledger unrecorded. |
| `20261030000001_paddle_event_rpc.sql` | `claim_paddle_webhook_event` and both `apply_paddle_subscription_event` overloads exist. The claim RPC and seven-argument overload still have `search_path=public, pg_temp`. | Functions present; security configuration drift. |
| `20261030000002_require_verified_subscription_owner.sql` | Seven-argument RPC checks for a missing owner, but its body still permits a new subscription row when an owner UUID is supplied and does not reject an existing orphan before owner attachment. | Partial/unsafe legacy behavior; superseded by the reviewed compatibility candidate. |
| `20261106000000_business_vapi_assistant.sql` | Vapi assistant/provisioning columns and the partial unique assistant-ID index exist. | Footprint present; ledger unrecorded. |
| `20261111000000_vapi_provisioning_lease.sql` | Claim/complete provisioning RPCs and lease/status columns exist. Both functions retain `search_path=public, pg_temp`. | Footprint present; security configuration drift. |
| `20261112000000_business_google_calendar_connections.sql` | Calendar connection and OAuth-state tables, expected columns and OAuth expiry index exist. | Footprint present; ledger unrecorded. |
| `20261116000000_business_calendar_booking_holds.sql` | Booking-holds table, idempotency/lease indexes, reserve/complete/release RPCs, and the GiST no-overlap exclusion constraint exist. The live exclusion constraint has no partial predicate, unlike the source migration's `WHERE status IN ('creating','confirmed')`; the validated status CHECK currently permits only those two states. | Footprint present; semantically equivalent under the current status CHECK, but exact constraint-definition drift remains. |
| `20261121000000_business_calendar_booking_customer_contact.sql` | Customer name/phone fields and validated name/E.164 constraints exist; the original four-argument contact RPC was subsequently superseded. | Footprint present; superseded by consent migration. |
| `20261121000100_booking_contact_consent.sql` | Consent timestamp exists and the five-argument contact RPC includes an explicit consent boolean. | Footprint present; ledger unrecorded. |
| `20261211000000_vapi_call_usage_metering.sql` | Usage table, period columns, indexes and usage-seconds RPC exist. | Footprint present; inspect data provenance separately before any backfill assumption. |
| `20261211000100_vapi_call_reservations.sql` | Reservations table, period/status constraints, unique call ID and active-period index exist; reservation RPCs exist. | Footprint present; ledger unrecorded. |
| `20261211000200_vapi_call_reservation_release.sql` | Owner-scoped reservation-release RPC exists. | Function present; ledger unrecorded. |
| `20261211000300_vapi_inbound_phone_metering.sql` | Phone-mapping table, provider/status/number checks and one-active-per-business index exist; inbound reservation RPC exists. | Footprint present; ledger unrecorded. |
| `20261211000400_vapi_call_usage_atomic_settlement.sql` | Atomic usage-record/settlement RPC exists. | Function present; body/version verification remains part of exact history reconstruction. |
| `20261211000500_vapi_duplicate_usage_integrity.sql` | Usage ledger has a primary key on `vapi_call_id`; atomic settlement RPC exists. | Idempotency footprint present; exact function body/version still needs migration-source comparison. |
| `20261213000100_vapi_inbound_reservation_release.sql` | Inbound reservation-release RPC exists. | Function present; ledger unrecorded. |
| `20261213000200_atomic_paddle_billing_period.sql` | Nullable `subscriptions.current_period_start` and the eight-argument atomic Paddle RPC exist. | Footprint present; ledger unrecorded. |
| `20261213000300_require_current_billing_period_start.sql` | Current reservation RPC signature exists. | Function present; exact source-body comparison remains part of history reconstruction. |
| `20261213000400_require_current_period_for_booking_holds.sql` | Calendar booking reservation RPC exists. | Function present; exact source-body comparison remains part of history reconstruction. |
| `20261214000100_atomic_dashboard_usage_snapshot.sql` | Dashboard usage-snapshot RPC exists. | Function present; ledger unrecorded. |
| `20261216000100_paddle_transaction_event_ordering.sql` | `subscriptions.paddle_transaction_event_occurred_at` exists. | Footprint present; ledger unrecorded. |
| `20261216000200_unique_business_calendar_resource_owner.sql` | Unique partial index on non-null Calendar resource key exists. | Footprint present; ledger unrecorded. |
| `20261219000100_production_paddle_billing_period_compatibility.sql` | Billing-period column and both RPC overloads exist, but the live seven-argument RPC lacks the update-only/no-new-row guard. Its eight-argument overload has the older `pg_catalog, public` setting. | Production-specific candidate not applied; required legacy guard is missing. |
| `20261219000200_production_vapi_call_usage_no_estimated_backfill.sql` | Usage table and usage-seconds RPC exist. This is explicitly the Production variant that omits estimated historical period-start backfill; Staging's earlier metering migration is a separate path. | Do not treat as a Staging migration to replay. Keep its no-estimate behavior for the Production plan. |
| `20261219000300_production_paddle_transaction_event_ordering.sql` | Transaction event ordering column exists from the earlier Staging migration. | Production-specific idempotent footprint already exists in Staging; not evidence of this file's execution. |
| `20261219000400_vapi_dashboard_recent_call_history.sql` | Bounded recent-call-history RPC exists and is service-role-only. | Function present; ledger unrecorded. |
| `20261222000100_legal_policy_acceptances.sql` | Table, RLS, service-role SELECT/INSERT policies and restricted grants exist; this is the only recorded Staging migration version. | Recorded and footprint present. |
| `20261223000100_production_server_role_table_acl.sql` | Live ACLs still include broad service-role access to backend tables, direct browser writes on businesses, and excess non-DML grants. | Production-specific candidate not applied to Staging; least-privilege ACL drift confirmed. |
| `20261223000200_security_definer_search_path.sql` | At application, all 26 Febily application SECURITY DEFINER functions used `search_path=pg_catalog, public, pg_temp`; `rls_auto_enable()` retained its `pg_catalog`-only path and no longer grants EXECUTE to `PUBLIC`, `anon`, `authenticated`, or `service_role`. | Applied to Staging after explicit owner approval on December 24; Supabase recorded ledger version `20261224094313`. The rollback-only regression test passed and verified the `ensure_rls` event trigger still enables RLS. |
| `20261224063143_google_calendar_connection_generation_fencing.sql` | Per-business generation table, account-wide Google grant-state table, `business_calendar_oauth_states.connection_generation` column, and four disconnect/save/revocation/cleanup RPCs. | Applied to Staging on December 24 using the reviewed SQL originally requested as `20261224000100`; Supabase recorded ledger version `20261224063143`. Tables have RLS, server-only grants/policies and four service-role-only RPCs. No Production migration or provider grant revocation was performed. |
| `20261224070000_paddle_webhook_durable_queue.sql` | Queue payload/attempt/retry columns, enqueue RPC, PostgreSQL worker, and two named Cron schedules are present. | Applied to Staging after separate approval; Supabase recorded ledger version `20261224092151`. First processor invocation and subsequent scheduled invocation succeeded, but no real new webhook was processed in this acceptance. Not applied to Production. |
| `20261224110000_unique_business_owner.sql` | Candidate adds duplicate-owner preflight and a unique `businesses.owner_id` index; the current Staging owner-count snapshot had no duplicate owner groups. | Candidate remains unapplied to Staging and Production. It is part of the 30-step Production release sequence only after release-day duplicate preflight and approval. |
| `20261224130000_calendar_booking_uncertain_holds.sql` | Adds the Calendar identity columns, permits `uncertain`, retains all creating/uncertain/confirmed rows in the exclusion constraint, replaces the six-argument reservation RPC with the eight-argument Calendar-identity-aware RPC, and installs uncertain-mark/booking-completion functions. | Applied to Febily-Staging after explicit owner approval; Supabase assigned ledger version `20261225135017`. Post-apply checks confirm all 18 existing holds remain confirmed with Google event IDs and retain both new identity fields as NULL (legacy state, not inferred). New RPCs are postgres-owned SECURITY DEFINER functions with pinned search paths; only `service_role` can execute them. Not applied to Production. Appointment-booking browser acceptance remains separate. |
| `20261224172604_calendar_booking_owner_resolution.sql` | Owner-scoped uncertain-booking list, Calendar selection fencing, generation-advancing OAuth save, stale-refresh rejection, and generation-bound release RPCs. | Applied to Staging under ledger version `20261224172604`. Its required booking-hold schema prerequisite is now present after migration 27 was applied as ledger version `20261225135017`; catalog verification confirms the dependent functions can resolve the new columns/status state. Existing Calendar connections and all 18 booking holds remain preserved. Not applied to Production. |
| `20261225000100_unindexed_foreign_key_indexes.sql` | Candidate defines four B-tree indexes for the uncovered FK columns on subscriptions, OAuth states, and Vapi reservations. | Candidate and its rollback-only catalogue test passed PostgreSQL 17 CI run #939 (29 migrations/15 tests); it remains unapplied to Staging and Production pending release-day row-count/lock preflight and approval. |
| `20261225125758_account_export_vapi_usage_rpc.sql` | `export_vapi_call_usage_for_owner(uuid)` is installed as a postgres-owned SECURITY DEFINER RPC that joins Vapi usage to the owning business and filters by owner ID; direct role table access is explicitly revoked. | Applied to Febily-Staging with ledger version `20261225125758` after explicit approval. Post-apply catalogue verification confirmed the pinned search path, service_role-only EXECUTE, and no direct anon/authenticated/service_role privileges on the usage ledger. Not applied to Production. The dedicated rollback-only ACL regression is Test 16 in CI. |

## Confirmed live drift

### Legacy Paddle owner guard

A controlled rollback-only call to the seven-argument Paddle RPC, with a synthetic previously unseen subscription ID and a supplied owner UUID, returned evidence that a new row would be created. The surrounding transaction was rolled back. A separate post-rollback read confirmed zero synthetic subscription or webhook rows persisted.

This RPC is callable only by `service_role`, and the current release webhook calls the eight-argument overload. Nevertheless, the legacy signature is a service-role trust-boundary defect and must be made update-only before release compatibility is accepted.

### Table and default ACLs

The live Staging grants were compared table-by-table. In particular:

- `anon` has MAINTAIN/TRUNCATE/REFERENCES/TRIGGER on `businesses` and `subscriptions`.
- `authenticated` has direct INSERT/UPDATE plus excess non-DML grants on `businesses`; on `subscriptions` it has SELECT plus excess non-DML grants.
- `service_role` has all table privileges on most backend tables, including the Vapi usage ledger, rather than the narrower route-specific grants in the candidate migration.
- PostgreSQL 17's `postgres` default table ACLs also inherit `MAINTAIN`, `TRUNCATE`, `REFERENCES`, and `TRIGGER` to `anon`, `authenticated` and `service_role` for future public tables.

**December 25 PostgreSQL 17 MAINTAIN recheck (read-only):** Staging runs PostgreSQL 17.11. `MAINTAIN` is currently effective for `anon` and `authenticated` on `businesses` and `subscriptions`; `service_role` has it on those tables and several older backend tables (`business_calendar_booking_holds`, Calendar connections/OAuth states, Vapi phone mappings/reservations/usage, and the Paddle webhook ledger). The newer Calendar generation/account-grant and legal-acceptance tables do not show `MAINTAIN` for API roles. The postgres-owned public default table ACL also grants `MAINTAIN` to `anon`, `authenticated`, and `service_role`, so newly created public tables can inherit it unless their migration explicitly revokes it. The Production ACL candidate uses `REVOKE ALL PRIVILEGES`, which includes PostgreSQL 17 `MAINTAIN`, on the ten target application tables and future postgres-owned public table defaults. It has not been applied to Staging; no Staging privileges/defaults were changed.

The candidate ACL migration was checked against current route code: business profile changes use the authenticated server endpoint; Google Calendar disconnect requires DELETE on connection rows; OAuth callback consumes state via UPDATE; reservation and usage mutations use SECURITY DEFINER RPCs; and the usage ledger has no required direct route access.

A source audit covered all 22 files under `src/routes/api/` plus the shared server helpers used by those handlers. The resulting direct table-operation matrix matches the candidate migration's service-role allowlist:

| Table | Direct server-route operations observed | Candidate service_role grants |
|---|---|---|
| `businesses` | SELECT, INSERT, UPDATE | SELECT, INSERT, UPDATE |
| `subscriptions` | SELECT, UPDATE | SELECT, UPDATE |
| `paddle_webhook_events` | SELECT, UPDATE | SELECT, UPDATE |
| `business_calendar_connections` | SELECT, INSERT, UPDATE, DELETE | SELECT, INSERT, UPDATE, DELETE |
| `business_calendar_oauth_states` | INSERT, UPDATE (callback consumes the OAuth state with UPDATE) | SELECT, INSERT, UPDATE |
| `business_calendar_booking_holds` | SELECT | SELECT |
| `business_vapi_phone_numbers` | SELECT, INSERT, UPDATE | SELECT, INSERT, UPDATE |
| `vapi_call_usage` | No direct table access; reads/writes use restricted RPCs | No direct grant |
| `vapi_call_reservations` | SELECT, UPDATE (reconciliation compare-and-set) | SELECT, UPDATE |
| `legal_policy_acceptances` | SELECT, INSERT (upsert uses `ignoreDuplicates: true`, not UPDATE) | SELECT, INSERT |

Business setup and the Paddle webhook use a service-role client for business/subscription writes; browser sessions retain only owner-scoped SELECT on the two owner tables. The webhook claim RPC inserts/reclaims Paddle event claims under SECURITY DEFINER, so the route does not need direct INSERT on `paddle_webhook_events`. The OAuth-state callback uses UPDATE rather than DELETE. Calendar disconnect needs DELETE on connection rows. The usage/reservation state transitions remain in RPCs, while the stale-reservation reconciler uses direct SELECT and compare-and-set UPDATE. These observations support the exact grants, and the rollback-only ACL test independently asserts the full matrix.

The ACL migration also revokes the global PostgreSQL default `PUBLIC EXECUTE` grant for future functions created by role `postgres`; schema-scoped REVOKEs alone cannot remove that built-in global grant. Existing functions are not altered by this default-privilege change. Explicit defaults already configured for other schemas remain schema-specific entries. The disposable PostgreSQL test confirms a future public function has no inherited EXECUTE grant for PUBLIC, anon, authenticated or service_role.
The earlier ACL preflight confirmed all ten application tables then present in Staging were owned by `postgres` and had RLS enabled; after the December 24 Google Calendar fencing migration, Staging has twelve application tables, all postgres-owned with RLS enabled. The three existing Production application tables remain postgres-owned with RLS enabled. The ACL migration asserts both `current_user = 'postgres'` and postgres ownership of the ten application tables it was designed to reconcile before changing grants/defaults. The live default-privilege inventory also shows separate platform-managed `supabase_admin` defaults in `public`, including broad table, sequence and function grants to `anon`, `authenticated` and `service_role`. These are not the `postgres` defaults targeted by the application migration and are not modified, because `supabase_admin` is a reserved platform role. Both live SQL sessions reported `current_user = session_user = postgres`; the ACL migration now asserts this role at preflight and fails closed if run under another creator context. The application release migrations must be executed as `postgres`; otherwise the reserved-role defaults may apply to newly created objects and the intended ACL contract would not be guaranteed.

### PostgreSQL 17 unindexed foreign-key inventory — December 25 (read-only)

The current Staging Performance Advisor reports four unindexed foreign keys. A read-only catalogue inventory confirmed the existing indexes and table sizes:

| Table / foreign key | Existing index coverage | Table size / estimated rows | Finding |
|---|---|---:|---|
| `business_calendar_oauth_states.business_id` | Primary key on `state_hash`; expiry index on `expires_at` | 48 KB / ~30 rows | No index beginning with `business_id`. |
| `business_calendar_oauth_states.owner_id` | Primary key on `state_hash`; expiry index on `expires_at` | 48 KB / ~30 rows | No index beginning with `owner_id`. |
| `subscriptions.user_id` | Business ID index and unique Paddle ID indexes; primary key | 80 KB / ~19 rows | No index beginning with `user_id`. The release code's `src/lib/vapi-usage.ts` query filters by `user_id` and `business_id`. |
| `vapi_call_reservations.business_id` | Primary key, unique `vapi_call_id`, and active-period index beginning with `subscription_id` | 96 KB / ~6 rows | No index beginning with `business_id`. The existing active-period index covers the separate `subscription_id` FK. |

The row figures above are PostgreSQL catalogue estimates (`pg_class.reltuples`), not exact counts. The exact index definitions, validity, readiness, FK definitions and `pg_size_pretty` values were inspected read-only. The four findings are low-volume informational performance items today, not evidence of an application defect. The separate candidate migration `20261225000100_unindexed_foreign_key_indexes.sql` now creates idempotent B-tree indexes for those four leading FK columns, with a rollback-only catalogue assertion. The guarded helper, runbook and CI sequence now contain 29 migrations/15 tests; PostgreSQL 17 CI run #939 on `efd2289` passed all 29/15, including the four index assertions. The earlier native clone replay remains correctly described as the historical 28/14 baseline and did not include these indexes. No index was created and no Staging/Production schema was changed.

### Hosted role/default-privilege parity — December 25 (read-only)

Production (PostgreSQL 17.6) and Staging (PostgreSQL 17.11) were compared using identical catalogue queries:

- Both sessions had `session_user = current_user = postgres`; all seven inspected role attributes match exactly. `postgres` has the same `search_path="$user", public, extensions` in both projects. The `anon`, `authenticated`, and `authenticator` timeout/preload settings match, as do the `supabase_auth_admin` settings.
- The `postgres` default ACL fingerprints match for `public` and `storage` (including the PostgreSQL 17 `MAINTAIN` privilege in the existing defaults). The `supabase_auth_admin` default ACL fingerprint for `auth` also matches.
- The reserved `supabase_admin` defaults are identical in the shared `extensions`, `graphql`, `graphql_public`, `public`, and `realtime` schemas. Staging alone has 12 additional exploded default-ACL entries for `cron` (tables, sequences and functions), because Staging has `pg_cron 1.6.4` installed in `pg_catalog` and its managed `cron` schema is owned by `supabase_admin`. Production does not yet have the extension/schema; the reviewed Production migration sequence installs it.
- The only role-setting difference among the seven roles is `supabase_admin.statement_timeout=0` in Production, absent in Staging. This is a reserved platform role and is not the migration execution role. Do not change it, copy it into a local role script, or import the reserved `ALTER ROLE supabase_admin` line from `roles.sql`.

This closes the previously unexplained **hosted Production-vs-Staging role/default-ACL comparison**. It does not make the local native stack an exact managed-service clone: its PostgreSQL/Storage service versions and 46 extra Storage Iceberg table grants remain documented restore/version differences. The application release migrations are required to run as `postgres`; the candidate ACL migration enforces this so application objects use the matching `postgres` defaults, not the reserved `supabase_admin` defaults. No hosted roles, default ACLs, extensions or schemas were changed.
 
## PostgreSQL 17.11 compatibility scan — December 25 (read-only)

Supabase's [PostgreSQL 15.19 / 17.11 minor-release advisory](https://supabase.com/changelog/postgres-15-19-17-11-breaking-changes) identifies four possible upgrade actions: reindex affected `ltree` indexes; reindex `btree_gist` indexes whose key columns are `float4`/`float8` if they may contain `NaN`; inspect PGP data encrypted with legacy Blowfish/Cast5 ciphers; and identify user-created operators with non-built-in selectivity estimators before a future dump/restore or branch operation.

The current project metadata and same read-only catalogue checks show:

| Check | Febily-Staging | Febily Production |
|---|---|---|
| PostgreSQL | 17.11.0.003 | 17.6.1.166 |
| Database encoding / collation provider | UTF8 / ICU | UTF8 / ICU |
| `ltree` indexes | 0 | 0 |
| `btree_gist` indexes on `float4`/`float8` key columns | 0 | `btree_gist` is not installed; 0 existing indexes |
| User-defined operators with non-built-in restrict/join estimators (excluding extension-owned operators) | 0 | 0 |

Staging has `btree_gist` 1.7 installed in `public`; its current GiST booking-exclusion index uses non-floating key types and was not returned by Supabase's float-opclass detection query. Production has not yet installed `btree_gist`; the reviewed release migrations create it for Calendar booking constraints. No affected index was identified, and no `REINDEX`, extension move, or schema/data change was performed.

The reviewed application encrypts Google Calendar refresh-token material in the application runtime with Node.js `aes-256-gcm` (see `src/lib/google-calendar-server.ts`); no application-level PostgreSQL `pgp_*` encryption routine is known. This repository/source check is not a scan of arbitrary manually inserted or out-of-band database values. Before any future PostgreSQL 17.11 upgrade/restore decision, verify whether any PGP-formatted data was ever stored outside the application path; do not use the legacy-cipher probe on production data without identifying the exact table/column and a reviewed read-only scan.

This closes the current `ltree`, floating-point `btree_gist`, and custom-operator catalogue checks for the inspected project states. Re-run the advisory's detection queries only if either database's extensions/indexes/operators change or before a future upgrade/restore boundary; do not add a blanket reindex step.

## Staging data integrity snapshot — December 23, 2026

A read-only aggregate check was run after the object/ACL review. It did not select or disclose customer names, emails, phone numbers, provider IDs, call content or raw error text.

| Check | Aggregate result |
|---|---:|
| Businesses | 3 |
| Duplicate business-owner groups | 0 |
| Subscriptions | 20 |
| Subscriptions without owner or business link | 0 |
| Subscriptions referencing a nonexistent business | 0 |
| Active subscriptions | 3; all 3 have `current_period_start` populated |
| Active subscriptions with a currently valid billing period | 3 of 3 |
| Owners/businesses with more than one active subscription | 0 / 0 |
| Canceled subscriptions | 17; 16 have a NULL `current_period_start` |
| Paddle webhook events | 127 total: 120 processed, 7 failed |
| Failed Paddle events received in the last 7 days | 0 |
| Failed Paddle event date range | November 4–19, 2026 |
| Vapi call-usage rows | 11 |
| Vapi call-reservation rows | 12: 9 recorded, 3 released |
| Reservations referencing a nonexistent business or subscription | 0 |
| Nonterminal Vapi call reservations (including expired nonterminal rows) | 0 / 0 |
| Legal-policy acceptance rows | 1 |

The NULL billing-period starts are confined to canceled subscriptions in this snapshot; the active rows satisfy the release's billing-period-start gate. The seven failed webhook ledger rows have non-empty error text and no `processed_at`, but this aggregate check intentionally did not reveal or classify their raw error messages. They are historical Staging records, not recent failures; preserve them for a separate targeted, redacted review. Do not bulk-retry, delete, or mark them processed as part of migration reconciliation. No data was modified.

A further redacted grouping shows the seven failed events comprise one `subscription.activated`, two `subscription.canceled`, two `subscription.created`, and two `subscription.updated` events. All seven are more than 30 days old. None of their stored error messages matched the inspected SQLSTATE, uniqueness, permission, timeout, or signature-error patterns. That does not identify the root cause; retain these records for later message-level review under appropriate access controls.

### SECURITY DEFINER search paths

All inspected server-side application SECURITY DEFINER RPCs remain execute-restricted to `service_role`, apart from `rls_auto_enable()`, which is a platform event-trigger function rather than a normal callable REST RPC. The seven-argument Paddle apply overload, Paddle claim, Vapi provisioning claim/completion, and the remaining application RPCs had mixed historical search-path settings. The expanded `20261223000200` migration now iterates over every application SECURITY DEFINER function present in the target schema and pins it to `pg_catalog, public, pg_temp`; this avoids a brittle hard-coded list and at the December 24 application it covered all 26 application SECURITY DEFINER functions then present in Staging. For the separate `rls_auto_enable()` platform event-trigger helper, it conditionally verifies the expected postgres-owned `ensure_rls` trigger and `pg_catalog`-only path, then revokes unnecessary EXECUTE grants from PUBLIC, `anon`, `authenticated`, and `service_role`. The postgres owner retains execution authority, and the event trigger continues to enable RLS on newly created public tables. Application function bodies remain unchanged.

### Exact SECURITY DEFINER function-body comparison

At the earlier pre-hardening source-comparison snapshot, the 19 then-live application SECURITY DEFINER functions were compared against the relevant migration definitions in the release branch. Eighteen bodies match an applicable source definition exactly; the remaining `reserve_vapi_inbound_call_minutes` body has the same executable SQL as its migration source and differs only in two explanatory comment lines. The seven-argument `apply_paddle_subscription_event` body matches the older Staging definition from `20261030000002_require_verified_subscription_owner.sql`, not the newer Production compatibility definition in `20261219000100_production_paddle_billing_period_compatibility.sql`; this is the already-confirmed legacy no-new-row/owner-link guard gap, not unexplained code drift. The eight-argument Paddle overload matches the Production candidate body exactly. The application function bodies remain unchanged; `20261223000200` changes only the per-function `search_path` configuration.

This accounted for the 19 application functions present during that earlier source-comparison snapshot; subsequent migrations added further functions before the December 24 hardening application. `rls_auto_enable()` is excluded from that count because it is a PostgreSQL event-trigger function supplied by the platform, not an application RPC. This source comparison supports that the migration ledger's uncertainty is historical provenance/order, rather than a general unexplained function-body rewrite.

**December 25 follow-up — exact source-body and execute-ACL comparison for the later RPCs (read-only).** At release-branch head `0267b97ff823484684c7e485a4a53f35fd2930b8`, the live Staging `pg_proc.prosrc` bodies were compared byte-for-byte with the definitions in `20261224063143_google_calendar_connection_generation_fencing.sql`, `20261224070000_paddle_webhook_durable_queue.sql`, and `20261224172604_calendar_booking_owner_resolution.sql`. All **11 distinct functions** matched their committed source bodies exactly, including the final owner-resolution replacement of `save_business_google_calendar_connection`. All 11 are owned by `postgres`, are SECURITY DEFINER, and have `search_path=pg_catalog, public, pg_temp`; none is executable by `anon` or `authenticated`. The nine application-facing RPCs are executable by `service_role`; `apply_paddle_transaction_reference` and `process_paddle_webhook_events` remain postgres-only, preserving the internal Paddle worker boundary. This is a targeted exact comparison of the later migration-defined functions, not a fresh comparison of every historical function body or every Production-specific migration variant. No function, grant, row, or database setting was changed by the inspection.

## Rollback-only Staging rehearsal

The following three candidates and all three associated regression tests were run sequentially inside a single transaction against the actual Staging schema:

1. `20261219000100_production_paddle_billing_period_compatibility.sql` and its compatibility test.
2. `20261223000100_production_server_role_table_acl.sql` and its ACL test.
3. `20261223000200_security_definer_search_path.sql` and its new search-path test.

All completed successfully. The expanded search-path migration and test were then rehearsed again in a single actual-Staging transaction: all 19 application SECURITY DEFINER functions reported the exact `pg_catalog, public, pg_temp` path and retained service-role execution. The helper's browser/service-role EXECUTE grants were removed inside the test transaction; a direct anon call was denied, while a newly created public table still had RLS automatically enabled by `ensure_rls`. The transaction rolled back, and a post-rollback query confirmed the migration version was not added to the ledger. After the ACL candidate was strengthened to revoke PostgreSQL's global `PUBLIC EXECUTE` default for functions created by `postgres`, the ACL migration and complete rollback-only regression test were run again inside a single outer transaction against the actual Staging schema. The test now creates and checks a future table, sequence and function, in addition to verifying the exact service-role grant matrix. The outer transaction was rolled back. Post-rehearsal reads confirmed:

- none of the candidate migration versions were added to the ledger;
- the legacy function search paths remained unchanged;
- the broad table ACLs and both global/schema-scoped default-privilege records remained unchanged;
- the temporary table, sequence and function used by the ACL test left no objects behind; and
- the synthetic Paddle probe row count remained zero.

This proves the candidates and tests execute against the current Staging schema. It does not prove the unrecorded historical migrations ran in a particular order.

## December 24, 2026 read-only follow-up

The ledger and schema were rechecked after the owner accepted the current Privacy Policy version. The Staging ledger contains `20261222000100` and `20261224063143`; the repository contains 30 SQL migration files, 28 without Staging ledger records. Staging now has twelve application tables after the two Google Calendar coordination tables were added.

The approved Google Calendar fencing SQL was applied to hosted Staging on December 24. Supabase recorded the migration with generated ledger version `20261224063143` and name `20261224000100_google_calendar_connection_generation_fencing`; the branch migration file is now named `20261224063143_google_calendar_connection_generation_fencing.sql` so standard CLI history matching uses the actual ledger version. Read-only post-apply checks confirmed both coordination tables, the OAuth-state generation column, and all four RPCs exist. Staging has three businesses and three seeded generation rows (all generation 0); its three existing Calendar connections and 31 OAuth-state rows remain unchanged, with all 31 OAuth generations defaulted to 0. The account grant-state table has zero rows until an account-wide disconnect requires a coordination row. Both new tables have RLS enabled, three service-role policies each, no anon/authenticated table privileges, and service_role SELECT/INSERT/UPDATE without DELETE. All four RPCs are SECURITY DEFINER with `search_path=pg_catalog, public, pg_temp`, deny anon/authenticated EXECUTE, and grant EXECUTE to service_role.

This is a schema installation and privilege verification only. No real Google refresh token was read/decrypted or sent to Google, no connection was disconnected, and no provider grant was revoked. The destructive rollback-only behavior test remains disposable-only: it refuses before fixture selection unless `current_database()` is `febily_full_sequence` or `febily_production_baseline` and `current_user` is `postgres`; it also rejects pre-existing Calendar connections or synthetic grant markers. Hosted Staging has three real connection rows and is not a target for that behavioral test. A controlled provider-level connect/disconnect/revocation acceptance test remains separate. No other Staging migration and no Production migration was applied.

The pre-approval function ACL/path snapshot found **19 application SECURITY DEFINER functions** in Staging. At that earlier checkpoint, all 19 denied EXECUTE to `anon` and `authenticated` and allowed EXECUTE to `service_role`, but none had the exact release target path `pg_catalog, public, pg_temp`. The pre-approval snapshot also found that `public.rls_auto_enable()` retained default browser-role EXECUTE grants. After later migrations added functions, the owner approved and applied `20261223000200` on December 24. Post-apply inspection found 26 application SECURITY DEFINER functions with the exact target path; all deny browser-role EXECUTE. The platform helper remains `search_path=pg_catalog`, is owned by `postgres`, and denies EXECUTE to `PUBLIC`, `anon`, `authenticated`, and `service_role`; its `ensure_rls` event trigger remains enabled. The rollback-only regression test created a transient public test table, confirmed RLS was enabled by the event trigger, and rolled the transaction back. Supabase no longer reports the SECURITY DEFINER helper advisory. Browser roles still have no CREATE privilege on `public`.

The December 24 Supabase Advisor snapshot also reports the following:
- Staging and Production both have leaked-password protection disabled. The Supabase organization is on the Free plan, and current Supabase documentation says leaked-password protection is available on Pro and above. Do not attempt to enable it by plan workaround or upgrade automatically; record it as a Free-plan residual risk until the owner separately approves a budget/plan change. Reference: https://supabase.com/docs/guides/auth/password-security
- Staging reports `btree_gist` installed in `public` and four unindexed foreign keys (two Calendar OAuth-state references, `subscriptions.user_id`, and `vapi_call_reservations.business_id`). No index/extension change was made; assess dependencies and query workload first.
- Production reports the `paddle_webhook_events` RLS/no-policy informational lint finding, but the read-only ACL check confirms browser roles have no table privileges; it is not an instruction to add browser policies. Production also reports the unindexed `subscriptions.user_id` foreign key and one unused business-owner index. Do not drop indexes from an unused-index warning alone.

The owner completed the Privacy v3 acceptance in the Preview account flow. A read-only Staging query joined the Apex Style Studio owner to `public.legal_policy_acceptances` and found exactly one row for Terms `2026-12-22-v3` and Privacy `2026-12-24-v3`, timestamped `2026-12-24 06:09:23 UTC`. The owner action is recorded; no acceptance row was inserted by the audit.

Production migration history remains empty and its inspected public schema still consists of the three existing application tables; it is not an empty database. Do not infer a valid migration baseline or run `supabase db push`. The Google Calendar fencing migration (`20261224063143`), Paddle durable queue migration (`20261224092151`), and SECURITY DEFINER hardening migration (`20261224094313`) have been approved and applied to Staging. No Production migration, unrelated grant/function/Auth setting, extension, index, provider grant revocation, or application-data change was made.

## Safe next step

Before comparing statuses, keep these three quantities separate: **36 repository migration files**, **six Staging ledger entries**, and the **30-file ordered Production release sequence**. The 30 unrecorded Staging files are not a pending apply-list: the tree includes historical Staging/Preview migrations, Production-only compatibility variants, intentionally superseded files, and schema effects that may already exist without matching ledger entries. The table above records observed footprints and known approvals; it does not reconstruct a trustworthy execution order for the unrecorded history.

1. Preserve a fresh Staging backup and capture a schema-only/catalog snapshot before any repair.
2. Compare every historical Staging migration body against the current function definitions, constraints, indexes, RLS policies and grants; distinguish Staging migrations from Production-specific variants.
3. Determine whether the missing ledger rows were never written because SQL was run manually, or whether schema restore/import bypassed the migration tracker.
4. Prepare an explicit, reviewed ledger-reconciliation/forward-repair proposal with checksums and object-level evidence.
5. Only after separate owner approval, apply the narrow forward fixes in an approved order. Do not mass-mark 31 versions applied, run `supabase db push`, or replay the full migration directory.

**No Staging or Production database change is authorized or performed by this reconciliation.**
