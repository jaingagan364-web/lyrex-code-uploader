# Febily production release readiness

**Last evidence review:** December 16, 2026  
**Scope:** Backend release train and controlled Preview/Staging readiness.  
**Current decision:** **NO-GO for Production activation.** Preview evidence is strong, but the remaining external, operational, and owner-approval gates below are real launch requirements.

## Verified in Preview / Staging

| Area | Evidence | Result |
|---|---|---|
| Calendar booking | One actual Febily Sandbox QA Salon booking was created and independently visible in its selected Google Calendar. | Verified once; do not repeat the same booking. |
| Paddle Sandbox | Controlled Starter checkout for Febily Sandbox QA Salon; four relevant webhook deliveries returned HTTP 200 and Staging ledger rows were processed. | Verified; does not prove Live Paddle. |
| Browser voice metering | One successful 32-second browser call; one usage row at `$0.034100`; matching 600-second reservation settled as `recorded`. The first pre-call attempt was released. | Verified; do not repeat. |
| Inbound reservation SQL lifecycle | Rollback-only Staging test covers reserve/activate/release/replay/wrong-call-ID/duplicate settlement/role grants. | Passed; this is database logic, not a live Vapi delivery. |
| Phone-number tenant isolation | Rollback-only Staging test returned all five assertions true; Apex's active mapping remained intact and a separate QA mapping was permitted only inside the rolled-back transaction. | Passed. |
| Inbound `assistant-request` handler | 10 mocked automated cases cover valid and rejected request paths, idempotency and ambiguous-reservation cleanup. Quality run #49859124837 passed tests, build, TypeScript and backend ESLint. | Passed automated coverage; not live provider delivery. |
| Phone mapping / assistant sync | Apex Style Studio shows `+15413200014` connected; owner ran **Sync saved business details**; Vapi confirmed webhook settings and all three tool schemas/Preview credentials. | Verified for Apex. |
| CI / Preview | PR #16 head `4937958f1c469950f6039c26727b74a0eb92b32b`; Quality run #49866559955 succeeded (tests, build, TypeScript, backend ESLint). | GitHub CI passed; latest Vercel Preview was blocked by Vercel `build-rate-limit`, so this exact commit is not deployed to Preview yet. |

## Remaining Staging verification

1. **Live inbound PSTN delivery — outstanding.** One controlled call must prove the actual sequence `assistant-request → assistant.started → end-of-call-report` and exactly one settled usage row for the real Vapi call ID. Browser voice and SQL simulations do not prove this.
2. **Apex Google Calendar OAuth — reconnected and selected.** On December 16, 2026, the Apex Style Studio owner completed Google OAuth using the same Gmail account and the Setup page loaded three writable calendars: the Gmail primary calendar (`Asia/Kolkata`), `Apex Style Studio — America/Los_Angeles`, and `Febily QA Salon - Staging — America/Los_Angeles`. The Setup dropdown shows the **Apex Style Studio** calendar selected for Apex; the selection endpoint saves automatically. Do not select the personal primary or QA Salon calendar for Apex. OAuth and calendar-list access are verified; a live Apex availability check remains outstanding.
3. **Calendar booking safety — core protections verified; concurrency boundary documented.** The rollback-only `business_calendar_booking_holds_test.sql` covers first hold, same-key replay, overlapping-hold rejection, wrong-owner rejection, contact-consent persistence, completion replay, confirmed retry, release replay and service-role-only RPC grants. The future-billing-period test independently confirms an ineligible future period is rejected. One actual QA Salon appointment was created and independently observed in its selected calendar. Do not rerun these completed tests. Not separately stress-tested: truly simultaneous independent database sessions racing the same slot. The database exclusion constraint is the final arbiter for Febily-created holds. An event created manually in Google Calendar after Febily's final event-list read remains an external race; for launch, instruct businesses to avoid booking the same slot through a separate system while Febily is processing it.
4. **Reconciliation against a real stale provider call — not yet demonstrated.** The protected Preview dry-run verified only authentication and an empty queue. A real stale-call recovery scenario remains operationally unproven; do not manufacture one using another paid call solely for a test.

- **Calendar resource ownership rule chosen and implemented in PR #16:** one actual Google Calendar resource can be assigned to only one Febily business. The database migration `supabase/migrations/20261216000200_unique_business_calendar_resource_owner.sql` adds a generated canonical resource key (including normalization of the special `primary` alias) and a unique index; callback and selection routes return a clear conflict when the resource is already assigned. Different primary calendars and separate secondary calendars remain allowed. The migration also requires an account email when a business stores the `primary` alias.
5. **Unique calendar ownership — Staging migration and regression passed — December 16, 2026.** The migration `20261216000200_unique_business_calendar_resource_owner.sql` was applied successfully in Febily-Staging. The companion rollback-only test `20261216000200_unique_business_calendar_resource_owner_test.sql` returned `true` for generated-column installation, unique-index installation, different primary calendars allowed, primary alias matching canonical email, shared secondary calendar rejected, and separate secondary calendars allowed. `existing_resource_duplicates = 0`. The test ends with `ROLLBACK` and does not change the existing Apex or QA Salon mappings. Do not repeat this test. Production migration remains a separate release-time action.

## Production release blockers

- **Stacked PR merge train:** merge/review in order **#1 → #3 → #4 → #5 → #12 → #16**. All six were open Draft PRs and GitHub reported `mergeable=true` / `mergeable_state=clean` at the last inspection. Revalidate the next child after every parent merge. Do not merge #16 directly to `main`; do not force-push or retarget branches to hide drift. PR #2 is a separate older Paddle checkout UI change; PRs #13/#14 are separate landing-page work and are not backend dependencies.
- **Live Paddle:** separately configure and verify Production client token, price IDs, webhook destination/signing secret, identity-signing secret, checkout, renewals, cancellations and refunds. Sandbox success is not evidence of Live billing.
- **Google OAuth public readiness:** verify Cloud Console app publishing state, verified domains/branding, exact Calendar scopes and whether brand/sensitive-scope verification is required. Staging Testing-mode refresh-token expiry must not be mistaken for production readiness.
- **Legal / privacy approval:** review actual call audio/transcript, caller number, appointment and retention/deletion flows, disclosures, subprocessors and consent. **Terms §3 currently says usage over the included AI minutes may incur overage or an automatic upgrade; current code instead refuses a new session when the included-minute reservation cannot be made and does not implement overage billing.** Product/legal owner must approve corrected public wording before launch. Do not silently change legal promises.
- **Production environment gate:** inspect Vercel Production values and ensure all Vapi launch/provisioning/calendar flags remain disabled until sign-off. Confirm Production Supabase URL/key, Live Paddle values, Vapi organization/key, Google OAuth credentials and a distinct Production `CRON_SECRET` point only to Production resources. These values cannot be verified from GitHub.
- **Database release:** prepare a migration-by-migration Production review. Preview-only test fixtures and Staging test migrations/data must not be copied into Production. Confirm backups, rollback plan and schema compatibility before production migrations.
- **Operations:** assign support ownership, failed-webhook/reconciliation alerts, customer billing/refund handling, privacy requests, incident escalation and release rollback ownership. Confirm the Production schedule's secret and run budget before enabling it.

## Cost controls and test discipline

- Browser voice metering and SQL lifecycle/tenant tests are complete. Do not spend more Vapi credits repeating them.
- The live inbound call is the only currently identified provider-cost-gated proof. Obtain explicit operator approval immediately before the call and keep it short.
- For the US number `+1 541 320 0014`, Jio's published USA–Canada ISD Pack is listed at ₹38 for 30 minutes over 7 days; Jio's eligible-area-code PDF includes area code 541. The operator has said up to ₹40 may be used **only after the other launch checks are complete**. Confirm the pack is offered for the actual SIM in MyJio; do not recharge in advance or assume carrier routing is guaranteed.
- No Production merge, deployment activation, billing charge, phone-number purchase, or paid provider action is authorized by this checklist.

## Final go-live decision

Production may be considered only after the Staging inbound PSTN proof, Apex OAuth/calendar fix and remaining calendar safety matrix, Live Paddle verification, Google OAuth public-readiness assessment, legal/privacy approval, Production environment review, operational ownership and ordered PR merges are complete. Require a separate explicit go-live approval after presenting the final evidence.
