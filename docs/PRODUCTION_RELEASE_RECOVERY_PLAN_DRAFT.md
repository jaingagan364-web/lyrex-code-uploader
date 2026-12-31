# Production Release Recovery and Forward-Repair Plan — Draft Only

**Status:** Draft for review; not an execution authorization.  
**Applies to:** the merged Febily release source on `main` and the current Production-preparation candidate.  
**Companion:** `docs/PRODUCTION_MIGRATION_RUNBOOK_DRAFT.md` and `docs/RELEASE_READINESS.md`.

## Current checkpoint — December 31, 2026 (supersedes older dated status snapshots)

- Repository `jaingagan364-web/lyrex-code-uploader` has current `main` SHA `7fb122320214e03f58087dbe91df9087213eb684`; PRs #55–#65 are merged and there are zero open PRs. Staging deployment #13 and Production Worker deployment #11 succeeded on that SHA. Production Worker #11 version: `24c063ce-dfb8-4487-888c-6d162871b2c6`; homepage smoke returned HTTP 200 and demo-video byte-range smoke returned HTTP 206.
- `www.febily.com` is attached to the `febily-production` Worker. The owner verified the website in-browser. The existing `febily-apex-to-www` redirect is saved as enabled with 308 Permanent Redirect and query-string preservation. Preserve the old apex A record and Vercel rollback values; do not repeat domain work.
- Google Auth Platform in `Febily Calendar Production` now shows Branding verified and Data Access verification not required. The old broad `calendar.events` scope has been removed; the three Calendar scopes plus `openid` and `userinfo.email` remain non-sensitive. Do not submit a sensitive-scope verification request.
- Paddle's existing Live destination is Active at `https://www.febily.com/api/paddle/webhook` with 13 subscribed event types. Two Live pre-payment events (`customer.created` and `transaction.ready`) appear Delivered in Paddle and are processed in the Production durable ledger. The owner confirms these came from controlled test-user checkout attempts stopped before payment; no new subscription/payment resulted. Keep Live checkout disabled and do not recreate or toggle destinations.
- Production launch flags for Google Calendar, Vapi tools/provisioning/calling/phone, Paddle checkout, and the Worker reservation Cron remain disabled. The Production database has no connected Google Calendar, Vapi assistant, or eligible linked subscription. Do not activate these features.
- The former 35-migration Production candidate was separately reviewed and its resulting schema postconditions were audited read-only on December 30. The current `main` contains a **36th migration**: `20261231170000_google_calendar_app_created_appointments_calendar.sql`. Staging has the new `appointments_calendar_id` column/RPC and one connected narrow-scope fixture with a Febily-created Appointments calendar; Production does not. Migration 36 is not covered by the prior approval of the exact 35 migrations. It must be added to the disposable rehearsal, regression-tested, reviewed, and separately approved before Production execution. The 36/20 PostgreSQL 17 rehearsal is required on the exact code/test head before migration approval. Never replay the 35 migrations or use `supabase db push`.
- The homepage demo video remains a deferred issue: it starts after a manual Play click with a few seconds' delay; it does not autoplay/load by itself. Do not block the current domain milestone or consume credits repeating prior tests. Track the media-loading fix separately after core launch readiness.

Full Production activation remains **NO-GO** until the separately gated Calendar/voice/payment configuration, legal and operational readiness, and exact go-live approval are complete. No Production database write, provider activation, Vapi call, payment or DNS record deletion is authorized by this status note.

## Pre-merge host and credit checkpoint — December 29, 2026 (historical)

The owner has selected **Netlify** as Febily's intended customer-facing Production host and authorized continued release preparation on that basis. The pre-merge checkpoint below records the hosting/credit facts at that time; it is superseded by the December 31 current checkpoint at the top of this document.

- The dedicated Netlify target is \`febily-production\`, site ID \`69fc6330-779c-43c4-ae70-dc3aaad2aafd\`. It is an empty site with no deployments, custom domains or Production environment variables and requires team SSO for all deploys. The separate \`febily-release-preview-dec26\` site remains private Staging/Sandbox Preview. Neither site is public Production.
- Netlify's December 28 account email says the monthly credit allowance has been exhausted. The extra 30 operational credits can keep existing published sites serving but cannot be used for Production deploys or Agent Runners. Production deploys and Agent Runners remain paused until an upgrade or the January 20, 2027 billing-cycle reset; Preview/branch deploys remain active. Do not upgrade, purchase credits, or use another Agent Runner without a new owner decision.
- Vercel remained the existing live host temporarily and its READY Production deployment continued serving \`www.febily.com\` and \`febily.com\`. It is not the selected commercial host. At this checkpoint the release branch included \`git.deploymentEnabled.main=false\` plus a regression test intended to prevent a Git push/merge to \`main\` from generating a new Vercel Production deploy while keeping release Preview branches enabled. PR #1 subsequently merged on December 29; verify the current provider deployment state separately before any cutover.
- The Vercel Staging alias \`calendar-staging.febily.com\` remains excluded from the project's \`all_except_custom_domains\` SSO scope (Password Protection and Trusted IPs are disabled). Treat it as publicly reachable. The generated \`*.vercel.app\` URL is the SSO-protected Preview path. Do not alter the alias or project-wide SSO without a specific owner action.
- A read-only Vercel environment inventory was taken with decryption disabled. Only variable names and scopes were recorded; no secret values were retrieved or copied. The new Netlify Production site has no variables yet. Use the companion runbook's Production manifest to resolve each value from its correct Production provider account and approved public host at cutover; never copy Staging/Sandbox secrets.
- **The approval boundary remains unchanged:** the owner has selected Netlify and approved preparation. Before actual activation, a fresh release-day Production backup/live-schema preflight, exact 36-migration/20-test candidate cutover checks, including the Calendar connection-generation fence and live booking-write lease protection, Live Paddle destination identity and backfill readiness, exact Netlify Production environment, callback/public-ingress split, single-scheduler ownership, rollback plan and controlled domain/traffic change must all be evidenced. The owner has stated required approvals are in hand; no qualified-counsel written opinion is present in this repository, so do not mark that external opinion as independently evidenced until it is recorded. This does not block engineering, CI and preparation work.


This document defines how to stop, preserve evidence, and recover if the controlled Production cutover fails. It does not authorize a Production backup export, migration, Paddle webhook change, Vercel or Cloudflare Production deployment, conversion of the private Preview to public Production, visitor-access change, DNS/domain move, launch-flag change, provider action, or customer traffic. Each of those remains subject to a separate explicit approval for the exact commit, host, target project, and maintenance window.

## 1. Non-negotiable safety rules

1. **Do not treat a deployment rollback as a database rollback.** Vercel and Cloudflare deployments are separate from Supabase schema/data state. A rollback on either host can put old application code back against the new schema and ACLs; it does not reverse migrations, restore webhook delivery, or repair durable queues/bookings.
2. **Do not blindly revert PR #1 to the old `main` implementation after the database cutover.** The old Paddle webhook path writes subscription state directly and does not enforce the release's checkout-identity HMAC/ownership contract. It is not a safe fallback after the new ownership controls are applied.
3. **Prefer a tested forward fix over destructive schema rollback.** The sequence creates durable billing, reservation, Calendar, and legal-acceptance structures and changes ACLs. Once the new application or providers have written data, dropping objects or restoring an earlier snapshot can destroy valid state.
4. **Stop at the first unexpected result.** Do not skip a migration, continue to the next file, rerun the complete sequence, or improvise grants/constraints to get past an error.
5. **Preserve durable records.** Never clear the Paddle event ledger, silently requeue failed events, delete Vapi reservations, remove Calendar holds, guess the owner of the legacy orphaned subscription, or revoke a shared Google grant as a recovery shortcut.
6. **Production is not a test database.** Never run rollback-only SQL regression files, synthetic fixtures, injected scheduler failures, local clone scripts, or disposable-only cleanup against Production.
7. **Do not run `supabase db push` or mass-mark migration versions as applied.** The existing Production schema is not empty and its migration history was not established by the read-only preflight. Use only the exact reviewed Production migration sequence and maintain an external execution record.

## 2. Evidence and release freeze before the window

The release coordinator must record all of the following before any Production write:

- Exact PR #1 head SHA, branch name, PR URL, base SHA, and the time the branch was frozen. Do not use a short SHA as the only record.
- Green required GitHub checks on the exact frozen release SHA. The owner-accepted Cloudflare Staging Worker homepage/pricing/auth/dashboard evidence is preserved. The current `main` SHA has been deployed to the Staging Worker and its Worker version/smoke result are recorded in `docs/RELEASE_READINESS.md`; do not redeploy or repeat the existing Staging journeys unless a relevant runtime change invalidates this evidence. That Staging Worker uses Staging/Sandbox services and is not Production. No code change after the frozen build without rerunning only the affected checks/build.
- Fresh Production backup identity, project reference, database/region identity, export timestamp, checksum manifest and verification result. Keep backup files private; never upload SQL dumps, Auth records, session material, encryption material, or secret values to GitHub or chat.
- A fresh read-only Production baseline: PostgreSQL version, current user, table/column/index/constraint definitions, RLS and policies, effective grants/default privileges, extension availability, relevant row counts, and the single legacy unlinked subscription's preserved state. Confirm the session is `postgres` before migrations.
- A release-day review of the four FK-index targets and the exact index definitions. Recheck table sizes, actual row counts, existing indexes, and expected lock/maintenance impact. Migration 29 uses ordinary transactional `CREATE INDEX`; do not convert it to `CREATE INDEX CONCURRENTLY` inside the transaction-based sequence.
- Availability and supported installation of `btree_gist` and `pg_cron`, including the expected `pg_cron` version/schema and the `postgres` job-owner permissions. Do not assume Staging's existing extension state proves Production's state.
- Written confirmation of the Live Paddle seller/account, API credential, webhook destination/signing identity, plan price IDs and customer-portal key. Presence of environment-variable names is not proof that the credentials belong to the intended Live account.
- Confirmation of Vapi account/org/assistant/credential pairing and Google OAuth project, redirect URI, consent configuration and provider readiness. Do not expose secret values in the change record.
- The Live Paddle delivery maintenance method and provider retry/retention behaviour. Confirm these from the provider before pausing delivery; do not assume an outage will be retried safely.
- The maintenance posture must also cover application writes during the migration-to-deploy interval. Migration 22 removes direct authenticated INSERT/UPDATE policies on `businesses`; the release adds server-side setup/profile APIs. Do not assume the currently served `main` application remains compatible with that ACL transition. Before the window, either prove the live routes remain compatible or define an approved way to pause the affected setup/profile mutations until the release deployment is READY. Do not invent or enable an unverified maintenance flag.
- Approved support/incident owner, monitoring owner, customer communication plan if needed, exact maintenance window, recovery decision-maker and explicit approval of the exact candidate SHA.

**No-go:** if any item is absent, inconsistent, or cannot be verified, do not start the Production sequence. PR #1 is already merged; keep Production unchanged and do not deploy or cut over.

## 3. Controlled execution and checkpoints

### 3.1 Freeze and establish the recovery point

1. Freeze the release branch and record the full SHA and checksums for all 36 ordered Production SQL migration files.
2. Confirm the latest Preview is READY for that exact SHA and the required GitHub checks are green.
3. Take and verify the fresh Production backup. Record the backup's project identity and time separately from the earlier December 25 rehearsal backup.
4. Capture the read-only live baseline and preserve query output in the restricted change record.
5. Before the database window, record the exact existing Live Paddle notification destination (ID, URL, subscribed event types, API version, active state and endpoint-secret identity), outstanding notification IDs/statuses and logs. Retrieve the existing endpoint secret without rotating it: Paddle Dashboard → Events → Notifications → Edit destination → copy icon beside the secret key, or `GET /notification-settings/{id}` using an API key with `notification_setting.read`. Do not create a replacement destination just to retrieve the key. Then deactivate that same destination during the approved maintenance window. Do not delete it or change its URL/event subscriptions: deactivation stops delivery but preserves logs and can be reversed. Events created while it is inactive must be recovered from Paddle's Events API, not assumed to become webhook notifications on reactivation. The release branch includes `scripts/local/backfill-paddle-events.mjs`; it reads only the 11 subscription/transaction event types handled by the Febily worker, uses `GET /events` pagination, and sends them to the canonical Production webhook signed with the existing destination secret. The script is dry-run by default; apply requires `--apply`, `PADDLE_EVENTS_READ_API_KEY` with `notification.read`, and `PADDLE_WEBHOOK_SECRET`. Paddle's Events API retains events for 90 days. Keep the Events API read key and webhook signing secret in an access-controlled temporary shell environment; never put them in GitHub, screenshots or chat. See `docs/PRODUCTION_MIGRATION_RUNBOOK_DRAFT.md` Section 8, [Paddle deactivate/reactivate guidance](https://developer.paddle.com/webhooks/about/notification-destinations/), and [List events](https://developer.paddle.com/api-reference/events/list-events/).

### 3.2 Apply the reviewed database sequence

- Execute only the 36 files in the exact order listed in Section 3 of `PRODUCTION_MIGRATION_RUNBOOK_DRAFT.md`. Do not substitute the older Preview/Staging migrations, apply both a source migration and its Production replacement, or add rollback-only tests to the sequence.
- Use the `postgres` migration role; migration 22 explicitly refuses another creator role. Verify `current_user = 'postgres'` in the actual session immediately before starting.
- Apply one migration file at a time, each in its own transaction with errors treated as fatal. Capture the filename, file checksum, start/end time, transaction result and output. The local CI rehearsal's per-file `--single-transaction` behaviour is evidence for this atomic boundary; it is not a command to point the local helper at Production.
- The Paddle compatibility SQL test's special ordering after migration 7 is a **CI/disposable-rehearsal requirement only**. Never run the rollback-only test on Production.
- After every file, confirm the expected postcondition from the runbook before continuing. If a statement, extension install, preflight or postcondition is unexpected, stop immediately.
- Record the completed migration filenames in the external change record. Do not create a guessed Supabase migration-ledger row or mark unrelated historical versions applied.

**Transaction boundary:** a failed migration transaction should roll back that file's transactional DDL/DML. Earlier successful files are already committed and are not automatically undone. Verify the live catalogue before any retry; never assume the file either fully applied or fully rolled back without checking.

### 3.3 Verify before application cutover

Complete the read-only post-apply checklist in Section 6 of `PRODUCTION_MIGRATION_RUNBOOK_DRAFT.md`. At minimum verify:

- Expected application tables, columns, indexes, constraints, extensions, and all required RPC signatures exist.
- The eight-argument HMAC/owner-gated Paddle RPC and retained restricted seven-argument update-only RPC have the intended definitions, pinned search paths and execution grants.
- The ACL matrix is exact: no unintended PUBLIC/anon/authenticated access; authenticated retains owner-scoped business/subscription SELECT only; service_role has only the direct operations required by routes; Vapi usage remains RPC-only; Postgres-owned defaults do not reintroduce broad table/sequence/function grants.
- RLS and intended policies remain enabled, and security-definer functions use the reviewed search paths and execution roles.
- Billing-period fields and historical transaction ordering metadata are valid without estimated backfills. Preserve the unresolved Production subscription with NULL owner/business links; do not infer or repair its owner without independently verified provider evidence and a separately approved data-repair decision.
- Booking exclusion/resource-ownership constraints are enabled; uncertain holds cannot be treated as ordinary expired leases.
- All four migration-29 indexes are valid, ready, non-unique, non-partial single-column B-trees on the intended FK columns.
- The Paddle processor and cleanup schedules exist under `postgres`, have the exact names/schedules/commands, and are active. Verify scheduler ownership and extension state.
- No unexpected queue backlog, duplicate ownership, invalid data, missing object, privilege drift, or migration-created constraint conflict exists.

If these checks do not match the reviewed contract, do not begin the Production deployment or Paddle cutover. PR #1 is already merged; keep the maintenance state controlled and move to the relevant forward-repair path below.

### 3.4 Application and Paddle cutover

1. Keep customer-facing Production launch switches unset/false. Database readiness is not feature approval.
2. **Reconfirm the selected Production host and cutover configuration.** Cloudflare Workers is the owner's selected intended Production host. Do not treat the completed PR #1 merge as a Production deployment trigger. The existing Worker febily-staging-preview at https://febily-staging-preview.hmmshut.workers.dev is Staging only and was previously owner-verified. A manual Staging deployment workflow is being added; it requires the CLOUDFLARE_API_TOKEN and CLOUDFLARE_ACCOUNT_ID repository secrets and must deploy only the selected main commit to the Staging Worker. Cloudflare Production Worker configuration, account bindings/secrets, custom-domain routes and Live callback endpoints still need to be confirmed from the actual account. Do not use Netlify's old reserved project or its January 20 credit reset as the launch path. Before the controlled Cloudflare cutover, independently verify that the Vercel Production auto-deploy path and its reservation schedule are disabled. If the Vercel Production auto-deploy cannot be proven inactive, do not start the Cloudflare cutover. Treat `calendar-staging.febily.com` as publicly reachable: the Vercel custom alias is excluded from the project's `all_except_custom_domains` SSO scope, and Password Protection and Trusted IPs are disabled. The generated `*.vercel.app` deployment URL is the SSO-protected path; changing protection to `all` on this shared project could also block `www.febily.com`. Do not alter the alias assignment or project protection as a shortcut. Vercel remains the current public host until a controlled Cloudflare cutover; do not move DNS, enable Live callbacks or activate the scheduler during preparation.
3. The selected customer-facing Production deployment must be built from the exact approved, frozen release SHA using the Cloudflare Workers Production configuration and a verified Production environment manifest. Record the Worker name, account, deployment ID, full source SHA/build evidence, environment context and rollback target. The Staging Worker and its workers.dev hostname are not the Production target.
4. Prepare the Cloudflare Production Worker environment from the authoritative Production provider accounts. Verify browser-visible Supabase/Paddle configuration, server-side Supabase/Paddle/Google/Vapi secrets, exact public APP_BASE_URL and Google OAuth redirect URI. Use encrypted Worker secrets for credentials; do not commit or paste secret values. Preserve Staging variables and secrets separately. Keep every callback and launch flag off until its own acceptance gate.
5. **Controlled domain/DNS cutover — separate owner approval required.** Only after the Cloudflare Production Worker is READY, its Production environment is verified and the public callback ingress is reachable, record the current apex and `www` DNS records, TTLs, and rollback values. Apply the approved DNS/Worker custom-domain changes for febily.com and www.febily.com within the authorized window. Verify TLS/HTTPS, apex-to-canonical redirect, canonical host response, health checks and public callback reachability. Keep Live Paddle delivery inactive until the canonical webhook URL reaches the verified Cloudflare Worker. If any domain, TLS or ingress check fails, restore the recorded DNS values and stop.
6. Verify the Paddle webhook handler on the selected public Production ingress using signature verification, checkout-identity HMAC and durable enqueue RPC before restoring Live delivery. Do not reactivate Live Paddle delivery to an unverified endpoint.
7. While the same Live Paddle notification destination is inactive, run scripts/local/backfill-paddle-events.mjs first in dry-run mode for a padded event window covering deactivation through the verified Production deployment. Review only the returned time window and per-event-type counts. Then, under the approved cutover, rerun with --apply; it stops on the first event that is not confirmed as queued or duplicate. Verify Production queue/worker outcomes without exposing payloads or buyer data. Reactivate the same Paddle destination only after the first backfill pass is accepted. Run a second overlapping catch-up sweep through the activation boundary; duplicate event IDs make this idempotent. Inspect Paddle notification status/logs and the Febily worker's queue/processed/failed counts. Failed notifications with an original origin=event ID may be replayed only after root-cause review; replaying a replay is not supported. Never use a fake 200 as a hold or rely on retries to cover events created while the destination is deactivated.
8. Select exactly one active reservation-reconciliation scheduler. The Cloudflare Worker Cron is generated every 30 minutes but remains inert until CLOUDFLARE_RESERVATION_CRON_ENABLED=true and APP_DEPLOYMENT_ENV=production. Before enabling it, verify the existing Vercel Production schedule is disabled; then set the Cloudflare flag only in the approved Production Worker with CRON_SECRET. Verify the first authenticated invocation returns HTTP 200 with failed=0 and googleGrantCleanupFailed=false. A partial failure returns 503; do not leave both Vercel and Cloudflare schedules active concurrently.

## 4. Failure and recovery decision table

| Failure point | Immediate response | Recovery rule |
|---|---|---|
| Before any Production migration | Stop; keep Production unchanged. | Correct the evidence, candidate, or plan; repeat only the affected Preview/CI verification. |
| A migration fails | Stop the sequence at that file. Preserve the exact SQL error and session context. | Verify the transaction boundary and catalogue state. Earlier successful files remain applied. Repair the cause in a reviewed forward migration or a corrected not-yet-applied file, rehearse it on disposable PostgreSQL 17, and resume from the verified state—not from migration 1. |
| A preflight fails | Stop; do not bypass the preflight or manually grant privileges. | Reconcile the actual schema/ownership/policy difference with a reviewed forward repair. Re-run only the affected read-only preflight and its targeted disposable regression. |
| A post-migration check fails before Production deployment | Do not deploy or switch Paddle delivery. Keep launch flags off. | Preserve the applied schema and correct it with a tested forward fix. Do not drop objects simply to make the baseline resemble an earlier snapshot. |
| Selected Production-host deployment fails after migrations | Keep feature flags off; do not assume a Vercel or Cloudflare rollback repairs the database. | Prefer a compatible forward deployment/hotfix. Any prior-code deployment must be reviewed against the new schema/ACLs and webhook security contract; do not blindly redeploy old `main` or promote the private Preview. |
| DNS/domain/TLS/ingress cutover fails | Keep Live Paddle delivery inactive and do not enable customer-facing launch flags. | Restore the captured pre-cutover apex/`www` records and prior TTL/redirect configuration; verify that Vercel's existing Production site again serves the canonical domains, then stop and repair the Cloudflare ingress before retrying. |
| Live webhook ingress is failing | Use the pre-agreed provider maintenance method; preserve event IDs, responses and queue rows. | Confirm provider retry/retention behaviour, endpoint identity and signing configuration. Restore delivery only to the verified HMAC-checking handler. Never route back to the legacy direct-write webhook as a shortcut. |
| Paddle worker/scheduler is failing | Preserve all event rows and payloads; inspect job ownership, enabled state, recent run result and redacted status counts. | Repair the worker/job with a reviewed forward fix. Failed events remain quarantined. Never bulk requeue, delete, or mark events processed. A single failed event may be requeued only after root-cause and side-effect review under the exact one-row procedure in Section 6.1 of the companion runbook. |
| Production reservation reconciliation returns 503 | Treat the run as partially failed, not successful. Do not send a manual request that can mutate Preview/Staging. | Inspect the selected host's execution summary/logs and next scheduled attempt. The scheduled path-target delivery does not immediately retry a failed invocation. Fix the cause; verify a later clean 200 summary. Do not manufacture stale calls or spend Vapi credits. |
| Calendar booking reconciliation is uncertain | Preserve the hold; do not delete it or create a replacement booking. | Use the owner review flow and exact deterministic event lookup. Release only under the migration-28 contract: same connected Google account/calendar, current captured generation, exact provider 404, exact owner/key/hold and elapsed settling window. A mismatch or provider error leaves the hold in place. |
| Google OAuth/grant cleanup is failing | Do not revoke a shared Google grant or manually delete connection/grant rows. | Preserve the generation and pending-revocation state. Reconcile through the existing fenced OAuth cleanup flow after verifying that no other Febily business uses that grant. |
| Migration 29 index creation fails | Stop; do not continue to application cutover. | Check transaction rollback and inspect the same-named index, if any, for exact definition and validity. `IF NOT EXISTS` does not fix a same-named index with the wrong shape. Rehearse the corrected index operation; do not use `CONCURRENTLY` in the transactional runner. |
| A billing/ownership discrepancy appears | Preserve the row and event evidence. Do not assign an owner based on a Paddle ID, email guess, or business proximity. | Require independently verified checkout identity and provider evidence, then a separately reviewed one-record repair. The existing orphan remains untouched otherwise. |

## 5. Specific forward-repair constraints

### 5.1 Paddle webhook outbox and ownership

- The new ingress must verify the raw Paddle signature and checkout-identity HMAC before enqueue. It stores only the allowlisted minimized payload and acknowledges after durable enqueue.
- The event ledger is both the idempotency record and queue. Preserve `queued`, `processing`, `processed`, and `failed` state. Do not delete queue rows to clear a backlog.
- Worker functions and transaction-reference helpers are Postgres-owned and intentionally not callable by service_role/API roles; the enqueue RPC is service-role-only. Repair grants/functions without broadening the execution boundary.
- The legacy unlinked/expired Production subscription must remain unlinked unless authenticated provider evidence and a separately approved data repair establish the correct owner. Do not backfill a period start from `current_period_end`.

### 5.2 Google Calendar and booking holds

- A successful OAuth credential save and a calendar selection change advance the persistent per-business generation. Token-refresh results and uncertain-hold release are fenced against the generation captured before provider lookup.
- Keep the lock-order and owner/account/calendar checks intact. Never release a hold on a generic timeout, ambiguous Google write, missing token, or mismatched event.
- A shared Google account grant must not be revoked while another Febily business remains connected. Pending revocation state is not disposable cleanup.

### 5.3 Cron and reservation reconciliation

- The Paddle processor/cleanup schedules are separate from the application's Vapi reservation-reconciliation schedule. Verify each independently.
- The route may settle usage or send a call-control command only in a Production runtime. Automatic schedule deliveries outside Production are skipped; manual non-Production requests require `dryRun=true`.
- Cloudflare is selected for Production: its Cron Trigger remains disabled until the existing Vercel Production schedule is confirmed disabled; only one provider may own automatic reservation reconciliation at a time.
- Preserve reservation leases and usage evidence. A `termination_requested` outcome is not a settled reservation; a later run must observe the authoritative ended call and settle actual usage.
- A 503 response exposes partial reconciliation/Google cleanup failure in schedule history; it is not an immediate retry mechanism.

### 5.4 ACLs and FK indexes

- Migration 22 must execute as `postgres` and must verify table ownership, RLS and exact pre-existing policy shape before changing ACLs. Never bypass the policy/owner preflight by granting access manually.
- New tables created after migration 22 must define their own explicit ACLs and RLS in their creating migrations.
- Migration 29 is additive. If an application code deployment needs to be backed out, normally retain valid FK indexes; do not drop them as an application rollback step.
- Do not remove a constraint, unique index, exclusion index, or security-definer guard to make a failing request pass. Repair the conflicting data only through a separately reviewed, evidence-based process.

## 6. Rollback policy

The default recovery strategy after the first Production migration commits is **forward repair**, not schema rollback.

A schema rollback may be considered only if all of the following are true: no new application/provider traffic has used the affected objects; the exact migration has a reviewed reverse operation; the operation preserves all pre-existing and newly written data; the resulting schema remains compatible with the currently served application; the operation has passed a separate disposable rehearsal; and the owner explicitly approves the exact statements and window. The current 35-migration candidate sequence does not have a complete set of tested down migrations, so this document does not authorize reversing it.

If an application deployment needs to be withdrawn after the database cutover, keep the database schema and durable data. Prefer a reviewed compatible hotfix/forward deployment on the approved host. A Vercel or Cloudflare rollback only changes the served deployment and does not reverse Supabase SQL, restore Paddle delivery, or repair queue/booking state. Do not re-enable old webhook code that bypasses the new ownership/HMAC contract.

A full Production backup restore is a disaster-recovery decision, not a routine rollback. It requires a separate impact assessment, a verified recovery point, an explicit owner approval, and a Supabase-supported restore procedure. It can lose writes made after the backup and must not be improvised by importing the old SQL dump into the live database.

## 7. Operator change record

Maintain a restricted external record for the actual Production window. Do not put secrets, raw webhook payloads, customer PII, refresh tokens, or SQL backup data in GitHub.

| Field | Record |
|---|---|
| PR URL and exact approved head SHA | |
| Main/base SHA before cutover | |
| Production Supabase project reference and region | |
| Backup identifier, timestamp and checksum result | |
| Private Preview URL, provider deployment ID, exact source SHA and build transcript | |
| Maintenance window and provider retry/retention confirmation | |
| Migration filename, SHA-256, start/end UTC, session role and result (one row per file) | |
| Post-migration verification result and operator | |
| Approved Production host/project, deployment ID, exact source SHA and release commit | |
| Paddle endpoint restored/verified and first event outcome | |
| First Production reservation-reconciliation result, scheduler owner and schedule/deployment ID | |
| Incidents, forward fixes, decisions and explicit approvals | |

Redact credentials and customer data from all captured command output. Store backup files and operator evidence in access-controlled storage.

## 8. Current decision

**NO-GO for Production activation.** This plan is a draft to make recovery behaviour explicit; it does not close the remaining release-day gates. The completed local full-native-clone rehearsal remains historical evidence for 28 migrations/14 tests. The previously validated guarded rehearsal and runbook defined 33 ordered Production migrations and 18 rollback-only SQL tests; exact-head PostgreSQL 17 CI passed that predecessor on disposable baseline at commit `c5b62546097a621a11c79304f156c9d61a2422e3`. The prior 34-migration/19-test candidate added `20261229160000_calendar_booking_connection_generation_fencing.sql`, generation-fenced booking reserve/complete RPCs, and passed the full PostgreSQL 17 rehearsal on code/test head `944e544b037f68f174e848e24cf489a0d4ba42f6`. PR #35 has since merged that source integration to `main` at `621107fd223faac50ffc21139bcc068a622b072f`. The previous approved candidate ended at migration 35; the current candidate adds migration 36, `20261229170000_calendar_booking_live_write_lease_fencing.sql`, which prevents Calendar switch, disconnect, same-account reauthorization and reconnect-required refresh mutation while an unexpired booking-create lease is active. Test 19 now verifies the owner mutations are refused without changing the selected Calendar, credential, connection status or generation, then verifies normal connection changes proceed after booking completion. The expanded 35/19 PostgreSQL 17 rehearsal passed on exact code/test head `ce43894a0993e782bcefe5f3d9bddd0dffb620bf`, and all six required PR workflows passed on that head. PR #36 merged the validated source integration to `main` at `57ff1320198e8074daaf7eb0f87027a3838e3e39`. The 34/19 rehearsal remains predecessor evidence only. Migration 35 remains unapplied to hosted Staging and Production. The completed native-clone replay remains evidence for the first 28 migrations/14 tests only. None of these synthetic rehearsals is Production application or proves managed-service parity. The hosted Production-versus-Staging role/default-ACL comparison and READY private Netlify Preview are further separate evidence items. The READY private Netlify Preview is Staging/Sandbox-only and SSO-protected; it is not a Production deployment. Netlify is the selected intended host and the Production target project is reserved, but the target remains empty; the Production environment, current usable deployment-credit budget, public customer-facing ingress, private Preview access-control split, domain/DNS and rollback plan remain unprepared. Vercel Hobby is not the approved commercial-host path. None substitutes for the fresh release-day Production backup, current live preflight, provider identity verification, controlled Paddle maintenance/cutover, explicit acceptance of documented local-versus-managed service differences, exact commit approval, and complete release-specific recovery/authorization.

PR #1 was merged on December 29, 2026; do not treat that source integration as approval to deploy. Do not apply Production SQL, change Production provider settings, activate launch flags, buy phone capacity, or start customer traffic without a new explicit approval for the exact release candidate.
