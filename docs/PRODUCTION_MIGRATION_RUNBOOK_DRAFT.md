# Production Migration Runbook — Draft Only

**Status:** Draft; not approved for Production application.  
**Scope:** Supabase Production schema and Paddle/Vapi/Google Calendar release.  
**Prepared:** December 20, 2026.

This document is an execution design, not permission to run SQL. The files with the `production_` prefix are candidate Production migrations. They have passed disposable PostgreSQL rehearsals. The older public-schema-only helper replayed a 19-migration sequence plus four rollback-only tests against its separate minimal baseline. On December 20, 2026, a second independent Supabase native stack (`febily-role-parity`, stack ID prefix `de5b88f2`) was restored from the December 18 backup: all three SQL checksums passed; the public schema/data were restored; Auth/Storage data were loaded into the managed schemas supplied by the fresh local stack; 27 Auth tables and 12 Storage tables were present; and the inspected public/Auth/Storage row counts matched the backup. All 20 Production-specific migrations applied, and all five rollback-only regression tests passed after correcting the restored Paddle-ledger browser grants locally. That manual correction exposed a gap in candidate migration 001, which was amended in commit `b20157bd97df921fee84045eec6638ba1b2e0de6` to remove `PUBLIC`, `anon`, and `authenticated` access itself. The CI fixture now grants broad access to `PUBLIC`, `anon`, `authenticated`, and `service_role`; the regression test explicitly checks that no `PUBLIC` ACL remains. The expanded test passed in Production Paddle SQL compatibility run #117, with Quality checks #466 and Release Chain quality #393 green on commit `d679d959afb2a421976cdc16a3197f8ea8b87360`. Complete role/default-privilege parity remains unproven: the original `roles.sql` was not imported because it contains the reserved `supabase_admin` role; the CLI-generated role-only export was not imported because it still contained an `ALTER ROLE supabase_admin` statement. Other role settings, custom Auth/Storage policies/triggers, and exact managed-service version parity are also unverified. This is stronger full-stack restore/rehearsal evidence, but it is not Production compatibility proof. No candidate has been run against Supabase Production.

## 1. Confirmed Production baseline

The owner performed read-only checks in the Supabase project labelled Production. Findings are recorded in `docs/PRODUCTION_MIGRATION_PLAN.md` and `docs/RELEASE_READINESS.md`.

- Present and verified: `public.subscriptions`, `public.paddle_webhook_events`, `public.claim_paddle_webhook_event(text,text,timestamptz)`, and the older seven-argument `public.apply_paddle_subscription_event`.
- Confirmed missing by the owner's December 19 read-only inventory: `business_calendar_connections`, `business_calendar_oauth_states`, `business_calendar_booking_holds`, `business_vapi_phone_numbers`, `vapi_call_usage`, and `vapi_call_reservations`; business Vapi assistant/provisioning columns (`vapi_assistant_id`, `vapi_provisioning_status`, `vapi_provisioned_at`, `vapi_provisioning_started_at`, `vapi_provisioning_error`) and `businesses_vapi_provisioning_status_check` are also absent. `businesses.owner_id` and `businesses.updated_at` exist. `btree_gist` is available in the Postgres installation but not installed; the booking-holds migration creates it.
- No `supabase_migrations.schema_migrations` history table was found. Existing objects mean Production is not an empty database; do not use a blind `supabase db push` or replay all original Staging/Preview migrations.
- The existing Paddle event ledger has its expected columns, primary key, check constraint, index, RLS and claim-function behavior. The table is owned by `postgres`, RLS is enabled (not forced), and no explicit RLS policies exist. Browser roles have no table privileges. `service_role` has all table privileges from the original `GRANT ALL`; the Production candidate replaces that with only SELECT/INSERT/UPDATE and revokes DELETE/TRUNCATE/REFERENCES/TRIGGER.
- The installed seven-argument Paddle subscription function can update an already-unowned row or insert a new unowned subscription when it receives a null owner. The repository's `main` webhook also writes subscriptions directly and trusts UUID-shaped `custom_data.user_id` without the checkout identity HMAC.
- The Production Vapi usage ledger is created by candidate 002 with RLS enabled and no direct table privileges for `service_role`; the application uses restricted SECURITY DEFINER RPCs for reading and settlement. Vapi reservation rows are different: server routes directly read reservation rows and compare-and-set update reconciliation leases, so their access must support those operations.
- December 23 read-only ACL inspection confirmed that Production's `public.businesses` table granted `authenticated` INSERT/SELECT/UPDATE, but `service_role` had only REFERENCES/TRIGGER/TRUNCATE and therefore could not perform the release server routes' required reads, creates or updates. `anon` also held unnecessary REFERENCES/TRIGGER/TRUNCATE. Candidate 001 now resets the table ACL, keeps authenticated owner SELECT only, grants service_role SELECT/INSERT/UPDATE, and drops direct authenticated INSERT/UPDATE policies. A rollback-only regression assertion checks this exact access contract.
- `subscriptions.current_period_start` is absent, while `current_period_end` exists. Do not estimate a historical period start from the end date.
- Paddle IDs from the single unowned row returned no match in both current Live and Sandbox dashboards; retain the row unchanged pending a separate data-repair decision.

## 2. Files to skip or substitute

| Original migration | Production treatment |
|---|---|
| `20261030000000_paddle_webhook_events.sql` | Skip: table, index, RLS and grants already exist. |
| `20261030000001_paddle_event_rpc.sql` | Skip: claim RPC and legacy subscription RPC already exist; candidate 001 replaces/hardens subscription RPC while preserving claim RPC. |
| `20261030000002_require_verified_subscription_owner.sql` | Superseded by candidate 001's stricter legacy update-only overload and new eight-argument RPC. |
| `20261211000000_vapi_call_usage_metering.sql` | Replace with candidate 002. The original estimates missing period starts as `current_period_end - interval '1 month'`, which is not authoritative. |
| `20261213000200_atomic_paddle_billing_period.sql` | Superseded by candidate 001; its source header is Preview/Staging-only. |
| `20261216000100_paddle_transaction_event_ordering.sql` | Replace with candidate 003, which checks for the existing transaction ID column before adding ordering metadata. |

Do not apply either the original migration or its Production replacement in the same release.

## 3. Proposed application order

The first 20 steps in the sequence below were applied on December 20, 2026 to the second independent local Supabase native stack `febily-role-parity`, restored from the December 18 Production backup. The first Paddle-ledger test exposed broad restored browser-role grants and required a local-only ACL reconciliation before all five rollback-only tests passed. Candidate 001 was then amended to remove those grants itself, and the updated broad-grant CI fixture passed on commit `b20157bd97df921fee84045eec6638ba1b2e0de6`. Step 21, `20261222000100_legal_policy_acceptances.sql`, was added later and passed the disposable PostgreSQL compatibility workflow and guarded local-baseline helper, but it was not part of the December 20 native-stack restore. Therefore the complete 23-step sequence has **not** been rehearsed together on a fresh full native-stack restore. Full role/default-privilege parity also remains unproven because role SQL was not imported. Before Production, require a fresh restore/compatibility review of the 23-step sequence (including the legal-acceptance table/ACL and SECURITY DEFINER search-path tests), in addition to the current live-schema preflight, constraints/extension verification, final approval, and an approved rollback/forward-repair plan. This local rehearsal and CI evidence do not authorize Production execution.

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

**New step 21 — legal-policy acceptance ledger:** this additive migration creates `public.legal_policy_acceptances`, keyed by authenticated user and exact Terms/Privacy version pair, with PostgreSQL-generated `accepted_at`. It enables RLS, removes all table privileges from `PUBLIC`, `anon`, `authenticated` and the prior `service_role` ACL, then grants `service_role` SELECT/INSERT only with matching RLS policies. It must be applied and verified **before** deploying application code that requires the server-side acceptance API; otherwise the new acceptance checks fail closed and legitimate account/business/receptionist/booking flows cannot continue. It has been applied and tested in the disposable PostgreSQL compatibility workflow, including the ACL test.

The guarded local-baseline helper was extended to list all **23** migrations in this runbook's exact order, including steps 21–23, and to invoke all **eight** rollback-only tests. The `tests/production-migration-sequence.test.mjs` guard checks the script order against this runbook and verifies every migration/test file exists. This is a static completeness check only: the revised helper has not been executed against a fresh full native-stack restore. The December 20 independent native-stack replay remains the historical 20-migration/five-test rehearsal; it does not prove the full 23-migration/eight-test sequence together. The previously used local baseline is already migrated and the helper is intentionally non-idempotent; do not rerun it there. Any future full helper execution requires a newly restored, isolated local baseline and a separate approved rehearsal. The acceptance and ACL tests, plus the new function-search-path test, are rollback-only and must not be applied as migrations.

The ACL migration deliberately fails closed unless `current_user = 'postgres'`. Production also has separate platform-managed `supabase_admin` default ACLs in `public` that grant broad privileges to browser/server roles. The migration does not alter those reserved platform defaults. The release sequence must therefore be applied using the `postgres` migration role, which is also the owner context for the application objects covered by these default-privilege controls; do not run this application migration sequence as `supabase_admin` or another creator role. The live read-only check on December 23 confirmed the connected Staging and Production SQL sessions both use `postgres`. Verify the execution role again during the fresh release-day preflight.

**New step 22 — exact server-role table ACLs:** Production's live `postgres` default privileges grant future public tables only REFERENCES/TRIGGER/TRUNCATE to `anon`, `authenticated`, and `service_role`; they do not grant ordinary DML. This migration therefore runs after all application tables exist, verifies RLS and the two owner-read policies, revokes inherited/legacy ACLs from PUBLIC and browser roles, and revokes the postgres-owned public default table/sequence/function grants so new app objects do not inherit privileges. It then grants only the direct server-route operations: business SELECT/INSERT/UPDATE; subscription SELECT/UPDATE; Paddle event SELECT/UPDATE (claim/insert remains in its SECURITY DEFINER RPC); Calendar connection SELECT/INSERT/UPDATE/DELETE; OAuth-state SELECT/INSERT/UPDATE; booking-hold SELECT (state changes remain RPC-only); phone mapping SELECT/INSERT/UPDATE; reservation SELECT/UPDATE; legal-acceptance SELECT/INSERT. The Vapi usage ledger has no direct service-role table grants and remains RPC-only. Authenticated retains owner-scoped SELECT on businesses/subscriptions only. The rollback-only test asserts RLS, policy preservation, no PUBLIC/anon access, no direct browser writes, the exact service-role privilege matrix, and that a newly created public table inherits no grants for PUBLIC, anon, authenticated or service_role.

The migration also revokes the global default `EXECUTE` grant to `PUBLIC` for functions created by role `postgres`. This is intentionally global for that creator role: PostgreSQL documents that per-schema default-privilege REVOKEs cannot remove the built-in global `PUBLIC EXECUTE` default. Existing functions are not changed by this default-privilege statement; only future functions created by `postgres` are affected. The regression test creates a future function as the migration owner and confirms that `PUBLIC`, `anon`, `authenticated`, and `service_role` do not inherit execution. Reference: [PostgreSQL 17 — ALTER DEFAULT PRIVILEGES](https://www.postgresql.org/docs/17/sql-alterdefaultprivileges.html).

**New step 23 — legacy SECURITY DEFINER search paths:** after the Vapi provisioning lease migration has created its two provisioning RPCs and the Production compatibility sequence has retained the Paddle claim RPC, pin `claim_paddle_webhook_event`, `claim_vapi_assistant_provisioning`, and `complete_vapi_assistant_provisioning` to `search_path=pg_catalog, public, pg_temp`. The migration changes only each function's configuration; it does not replace function bodies or alter execute grants. The rollback-only test verifies that all three functions exist, remain SECURITY DEFINER, use the expected search path, are executable by `service_role`, and are not executable by `anon` or `authenticated`. This migration is rehearsed by the disposable PostgreSQL workflow; it must follow the migrations that create the functions and remain after the ACL step in the guarded runbook sequence.

The guarded local-baseline helper now lists all **23** migrations in this runbook's exact order and invokes all **eight** rollback-only SQL tests. The static sequence test checks the full order and every migration/test file. The disposable PostgreSQL compatibility workflow applies the exact ACL migration and tests against a fixture mirroring the observed Production default ACLs and legacy business/subscription grants, then pins the three legacy SECURITY DEFINER search paths and verifies service-role-only grants. These CI fixtures validate the relevant contracts; they do not replace the outstanding fresh 23-step full Supabase native-stack restore and rollback/forward-repair rehearsal.

**Important dependencies:** candidate 001 creates the nullable billing-period-start column and both compatible Paddle RPC overloads before usage/reservation RPCs depend on that column. Candidate 002 creates the base usage ledger and usage-seconds RPC before reservation/settlement migrations. Calendar connections must exist before migration 160002 adds its resource-ownership uniqueness key. Candidate 003 must exist before the new webhook reads/writes transaction-event ordering. Candidate 004 follows candidate 003 and the Vapi usage-ledger creation: it replaces the dashboard's direct `vapi_call_usage` table read with a bounded owner-scoped SECURITY DEFINER RPC, while retaining service-role-only execution and no direct usage-ledger grants. Migration 21 is additive and depends on the managed `auth.users` table being available; verify that the target Supabase Auth schema is present and that the `service_role` role and policies match the current managed project.

## 4. Required pre-apply checks

### 4.0 Read-only inventory of the existing Supabase platform SQL backup

The owner ran `scripts/local/inspect-production-backup.sh` against the existing December 18 backup. All three SQL files passed the checksum manifest. The output reports three public application table definitions in `schema.sql`; `data.sql` contains 2 `auth.users`, 2 `auth.identities`, and 6 `auth.sessions` rows, plus zero rows each for `storage.buckets` and `storage.objects`. The owner then ran a read-only query against the already-restored local Supabase `postgres` database (PostgreSQL 17.12). It confirmed 27 `auth` tables and 12 `storage` tables, with exact row-count agreement across all eight inspected tables: `auth.users=2`, `auth.identities=2`, `auth.sessions=6`, `storage.buckets=0`, `storage.objects=0`, `public.businesses=1`, `public.subscriptions=1`, and `public.paddle_webhook_events=0`. The query was wrapped in `BEGIN READ ONLY` and made no changes. This supports that the Auth/Storage data was imported into the managed schemas supplied by the local Supabase stack. The script is read-only; run it again only if a fresh backup replaces these files. It:

- checks the non-empty `roles.sql`, `schema.sql`, and `data.sql` files against `SHA256SUMS.txt`;
- counts table definitions by schema and reports whether important Supabase Auth and Storage tables are present;
- counts COPY data blocks/rows for `auth.users`, `auth.identities`, `auth.sessions`, `storage.objects`, `storage.buckets`, and the three relevant public application tables;
- never prints row contents, connects to a database, executes SQL, or changes files other than temporary process state.

The original `roles.sql` was not imported because it contains the local Supabase-reserved `supabase_admin` role. A CLI-generated role-only export was also inspected but not imported because it still contained an `ALTER ROLE supabase_admin` statement. The second stack's checked statement timeouts match the Production export (anon 3s, authenticated 8s, authenticator 8s), but this does not prove full role/default-privilege parity or other role settings. The independent native-stack restore and 20-migration/five-test replay have been completed; do not repeat them solely to address this separate role-parity limitation.

Run it with the existing backup location:
```bash
bash scripts/local/inspect-production-backup.sh
```

It defaults to the previously used WSL path `/mnt/c/Users/gagan jain/Desktop/Febily-Production-Backup-2026-12-18`. To use another directory, set `BACKUP="/absolute/path/to/backup"` for that command. Share only the resulting inventory counts/presence summary, never the SQL exports or their contents. This inventory establishes what the SQL files contain; it does not prove a restore works. Supabase's supported platform restore workflow provisions a fresh local Supabase stack (which supplies its own managed Auth/Storage schemas), then restores roles, schema and data in the documented order. The Auth records contain password hashes, MFA secrets and active refresh-token material; keep the backup private. Storage bucket/object counts are both zero here; object bodies are not included in SQL dumps in any case. Do not import Auth records into an already-populated local Auth schema or into the existing migrated rehearsal database.


- Obtain a fresh backup, record its exact project/database identity and timestamp, and restore it into a newly provisioned isolated local Supabase stack using the documented platform restore workflow. The managed Auth/Storage definitions come from that stack; restore included Auth/Storage data only after checking local service-version compatibility.
- Verify the fresh local stack's Auth/Storage schemas and data counts, public schema, role definitions/default privileges, extensions, and grants against the supported restore requirements. The second independent native stack restore and 20-migration/five-test replay were completed December 20, 2026. Full role/default-privilege parity remains unverified because neither role SQL export was imported; the original and generated files both included a `supabase_admin` alteration. The inspected anon/authenticated/authenticator statement timeouts match Production, but other role settings and default privileges were not fully reconciled. Do not repeat the completed full restore or migration sequence. Do not restore Supabase-managed schema definitions from `schema.sql`; they are intentionally excluded.
- Reconfirm the newly inventoried missing business provisioning columns/tables and the `btree_gist` extension availability at restore time; verify subscription column types/constraints/indexes and all existing functions/grants/RLS policies.
- Check for data that could prevent unique indexes or exclusion constraints. Do not silently delete or rewrite conflicting business/calendar/phone mappings to force a migration through.
- Run all relevant rollback-only SQL regression tests on the restored database, never on Production. Record the successful commit SHA and test outputs.
- Rehearse rollback/forward-repair steps on the restored database. DDL transactions, extension creation, constraints and function replacements must be tested in the actual proposed order.
- Confirm Production Vercel environment variables, Google OAuth client/redirect, Live Paddle webhook/signing/price/client configuration, cron secrets, legal/privacy approval and phone-launch gates.

### 4.1 Earlier public-schema-only baseline rehearsal — historical; do not repeat

The existing `scripts/local/rehearse-production-baseline.sh` remains a public-schema-only historical helper. Its local-target guard has since been hardened: `scripts/local/validate-local-db-url.mjs` parses the PostgreSQL URI and requires user `postgres`, exact host `127.0.0.1`, port `54322`, and the expected database path; all query-string and fragment overrides are rejected, including attempts to smuggle an alternate host into a URI that otherwise appears local. Before reading SQL, the helper independently verifies `roles.sql`, `schema.sql`, `data.sql`, and `SHA256SUMS.txt` against the checksum manifest. Automated tests cover valid local source/baseline targets, remote-host spoofing, and connection-option overrides. These are code-level safety improvements only: the existing historical execution remains the 19-item sequence and four rollback-only tests. The helper remains public-schema-only and is not a complete Supabase platform restore. The separate full restore and 20-migration/five-test replay were completed on December 20, 2026 in `febily-role-parity` and are documented above. Do not rerun this helper or repeat the completed full-stack replay.

The owner ran this script successfully on December 19, 2026. It applied all 19 migrations in Section 3 and passed all four rollback-only regression tests; each test ended with `ROLLBACK`. The final local row counts remained `businesses=1`, `subscriptions=1`, and `paddle_webhook_events=0`, and the script confirmed Supabase Production was not contacted. It does not re-export the backup, re-install Supabase, re-run the original 22 migrations, or copy Auth/Storage session payloads. It modifies only the disposable local `febily_production_baseline` database. It is not idempotent and must not be rerun against this already-migrated baseline. If another rehearsal becomes necessary, create a fresh isolated baseline from the existing backup and repeat only after reviewing the reason.

## 5. Webhook cutover requirement

The SQL changes do not by themselves prevent the old `main` webhook handler from directly inserting/updating subscription rows with its service-role client. The old handler must not continue processing live Paddle webhook traffic after the new ownership protection is enabled.

Plan a coordinated webhook maintenance/cutover window: stop or safely hold webhook delivery, apply the reviewed database sequence, deploy the release webhook that verifies the checkout-identity HMAC and calls the eight-argument RPC, then restore the Live Paddle delivery endpoint and verify successful event processing. Confirm provider retry/retention behavior and operator monitoring before choosing the maintenance mechanics; do not assume unverified retry guarantees.

## 6. Post-apply verification

Use read-only checks to confirm: all expected tables/columns/functions exist; both Paddle RPC overloads are SECURITY DEFINER with `search_path` pinned and service-role-only execute; legacy seven-argument RPC is update-only for linked subscriptions; `businesses` retains owner-scoped SELECT and service_role SELECT/INSERT/UPDATE; `subscriptions` retains owner-scoped SELECT and service_role SELECT/UPDATE; `paddle_webhook_events` service_role SELECT/UPDATE is paired with its SECURITY DEFINER claim RPC; Calendar connections have service_role CRUD; OAuth states have SELECT/INSERT/UPDATE; booking holds have SELECT only; phone mappings have SELECT/INSERT/UPDATE; Vapi reservations have SELECT/UPDATE; Vapi usage has no direct table grants; legal acceptances have SELECT/INSERT; no server-only table grants PUBLIC/anon/authenticated access; browser roles have no direct business/subscription writes; service_role has no unnecessary TRUNCATE/REFERENCES/TRIGGER grants; postgres-owned public default privileges grant no table/sequence/function access to PUBLIC, anon, authenticated or service_role; billing-period starts remain NULL on legacy rows until authoritative Paddle events supply them; transaction event ordering is nullable and existing transaction references are preserved; booking exclusion and calendar-resource uniqueness constraints are enabled.

Do not run the rollback-only integration SQL tests against Production. A controlled, low-risk Live webhook verification must be separately approved and must not create unapproved purchases, refunds or customer subscriptions.

## 7. Approval state

- Production candidates are GitHub-reviewed and pass the disposable PostgreSQL 16 test fixture.
- The 20-migration Production-specific sequence and all five rollback-only tests passed on the second independent native stack restored from the December 18 backup on December 20, 2026. The first test exposed broad restored browser-role grants; after a local-only ACL reconciliation all five passed and row counts remained unchanged. Candidate migration 001 and the CI fixture were then corrected so the migration itself removes `PUBLIC`, `anon`, and `authenticated` grants. The expanded fixture and 32-assertion Paddle ledger test passed in Production Paddle SQL compatibility #117; Quality checks #466 and Release Chain quality #393 also passed on commit `d679d959afb2a421976cdc16a3197f8ea8b87360`. Full role/default-privilege parity remains unproven because role SQL was not imported. A fresh release-day Production backup, current live-schema preflight, and rollback/forward-repair rehearsal remain outstanding.
- Final Production environment/account verification, legal/privacy approval, provider readiness, and an explicit go-live decision are still outstanding.
- No Production database mutation, PR merge, Vercel Production deployment, Paddle configuration change, phone-number purchase or paid provider action is authorized by this draft.


## 8. Main-branch merge and Production cutover — not approved

PR #1 (`fix/secure-paddle-subscription-linking` → `main`) is the integrated release candidate. It includes the secure Paddle webhook and customer portal, Vapi provisioning/usage/reservation/reconciliation, business-scoped Google Calendar booking, the owner dashboard/setup, landing-page/legal drafts, and the Production-specific migration candidates. The separate feature PRs have already been integrated into this branch. Do not try to merge the component PRs separately or copy selected backend files into `main`: doing so could deploy an incomplete contract between the application code and Production schema.

**Merging PR #1 is the Production code cutover.** The repository's `main` branch is the Vercel Production branch. A merge can start a Production deployment and change the live Paddle webhook handler immediately; it is not merely a staging/integration exercise. Keep PR #1 Draft until the pre-merge gate below is signed off.

### Pre-merge gate

All items below must be evidenced against the exact release candidate commit:

1. **Database proof:** fresh Production backup with project identity/time/checksums; successful isolated restore into a newly provisioned Supabase stack using the supported platform workflow (stack-supplied managed Auth/Storage schemas plus the included Auth data); successful rehearsal of the complete 23-step release sequence (including legal-policy acceptance, ACL reconciliation and SECURITY DEFINER search-path hardening), all required rollback-only tests, and rollback/forward-repair rehearsal on that fresh restore; fresh read-only live schema, privilege, RLS, constraint and data-conflict preflight.
2. **Release proof:** Quality checks, Release Chain quality, and Production Paddle SQL compatibility green; code-bearing Vercel Preview deployment ready; zero new code changes after the final Preview without rerunning the affected checks.
3. **Configuration proof:** privately verify Production Supabase project matching, Live Paddle token/prices/webhook secret, restricted customer-portal API key, Vapi key/org/template/credential pairing, Google OAuth client/project, canonical origin/callback, and the newly generated Production `CRON_SECRET`. Never place secret values in GitHub, screenshots or chat.
4. **Legal and operations proof:** owner/legal/privacy approval of Privacy Policy, Terms and Refund Policy; verified support mailbox and named incident/billing/privacy request owner; documented provider retry behavior, alerting, migration recovery and release rollback/forward-fix plan.
5. **Explicit owner approval:** the operator approves the specific commit and the controlled cutover window. Passing CI or a Vercel Preview is not that approval.

Google OAuth public verification and Vapi number-capacity confirmation must be complete before turning on the affected customer-facing Calendar/phone features. If either is still pending, keep its Production launch flag unset and do not advertise that feature as available.

### Controlled cutover order

1. Freeze the release branch and record the exact approved PR head SHA. Confirm a fresh backup and a recovery point before any database mutation.
2. Coordinate Live Paddle notification delivery. Confirm provider retry/retention behavior and monitoring; only then pause/hold delivery in the agreed maintenance method. Do not assume retries will safely cover an unplanned outage.
3. Apply only the reviewed 22 Production migrations in Section 3, in order. Do not apply the excluded original migrations or rollback-only tests. Capture each result and stop on the first unexpected outcome.
4. Perform the read-only post-apply checks in Section 6, including the 8-argument RPC, retained restricted 7-argument RPC, grants/RLS, period columns, usage/reservation objects and constraints.
5. Merge PR #1 into `main` only after the database checks pass and the operator reconfirms approval. This starts the Vercel Production deployment of the HMAC-verifying Paddle webhook and the other release routes.
6. Confirm the Production deployment is Ready and the canonical domain serves the expected release. Verify a signed Live Paddle webhook/simulator event is acknowledged and processed by the new ledger path. Restore/confirm the Live Paddle notification destination only after the new handler and secret have been verified.
7. Verify the first Production scheduled reconciliation invocation authenticates with the newly saved `CRON_SECRET` and returns HTTP 200 with a completed summary. Do not manufacture a stale call or send a paid Vapi call just to test cron.
8. Keep all Production launch switches unset/false through the deployment smoke tests. Enable calendar provisioning, receptionist sessions and phone routing only in separate, explicitly approved steps after their provider, OAuth, capacity, privacy and support prerequisites are met.

### Stop conditions

Stop the cutover and do not merge if the full restore rehearsal, current live-schema preflight, backup/recovery plan, Live webhook identity, or owner approval is missing. Stop immediately on any migration error, unexpected row count/data change, grant/RLS mismatch, failed webhook signature, unexpected Vercel build/deploy result, or cron 401/5xx. Do not blindly roll back DDL or revert the application to the old webhook after the database change; use the rehearsed forward-repair/cutback plan for that specific failure.

**Current approval state:** Draft only. PR #1 is not approved to merge; no Production SQL, Production deployment, webhook cutover, cron activation, or customer phone launch is authorized by this runbook.
