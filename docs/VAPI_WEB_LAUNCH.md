# Febily Vapi receptionist launch and staging operations

> **Current plan limits (January 1, 2027):** Starter 120, Growth 450, Premium 900 minutes per Paddle billing period. Historical test records below may show the former 150/600/1,200 allowances. The 10-minute per-session cap is unchanged. Runtime code and both reservation RPCs must be released together.

## Current owner-approved next step — 2026-12-31

**Staging Calendar and assistant migration checkpoint:** Apex Style Studio's narrow-scope Google Calendar connection has been re-established after PR #55 and verified in Febily-Staging. The selected availability calendar and separate Febily Appointments calendar IDs are saved; the connection is healthy and no error code is recorded.

The existing Apex assistant ID predates the switch to the new Vapi organization. Do not try to overwrite it with ordinary receptionist provisioning. Use the guarded Staging-only migration action added by PR #56 when it is merged and deployed. It creates or recovers a business-specific assistant from the new organization's Riley Copy v2 template, verifies the assistant's organization and `febilyBusinessId` metadata plus the complete prompt/tools/webhook/privacy configuration, and only then conditionally swaps the business mapping. The old Vapi assistant is never deleted; a failed attempt restores the old ID and provisioned status.

Before that button is available on Staging, configure `VAPI_ORG_ID`, `VAPI_TEMPLATE_ASSISTANT_ID`, and `VAPI_ASSISTANT_MIGRATION_ENABLED=true` on **febily-staging-preview** only. Keep `VAPI_PROVISIONING_ENABLED=false`, `VAPI_LAUNCH_ENABLED=false`, phone-launch flags false, and reservation Cron false. Migration can build the assistant's Calendar tools while the runtime Calendar tool-dispatch flag remains false; enable runtime Calendar dispatch only as a separate step before the single approved browser booking test.

The owner approved **one short, controlled Staging browser booking test** after the new Vapi organization and Calendar integration are ready. This is not permission for additional calls, PSTN testing, paid phone-number purchase, or Production activation.

- The selected Vapi organization is **Febily Production**. A private key named **Febily Staging Worker** has been created and installed as the Staging Worker secret `VAPI_PRIVATE_KEY`. Never copy the key into source code, chat, logs, or browser variables.
- Riley Copy v2 was published using Vapi Sapien and the Vapi Elliott v2 voice. The dashboard estimate was approximately **$0.08/minute**; do not change the model/voice or run exploratory calls to reduce cost.
- Six existing Staging business records have assistant IDs created under the previous Vapi organization. Those IDs must not be treated as usable under the new organization. Complete a safe, business-specific assistant migration before enabling provisioning or launch.
- Keep `VAPI_CALENDAR_TOOLS_ENABLED`, `VAPI_LAUNCH_ENABLED`, `VAPI_PHONE_LAUNCH_ENABLED`, `VAPI_PROVISIONING_ENABLED`, and `VAPI_PRODUCTION_PHONE_LAUNCH_ENABLED` false until the Staging migration is complete.
- The only approved acceptance is one short **browser** booking test after the narrow Google Calendar scope branch is deployed and Staging OAuth reconnection succeeds. Stop immediately after one result; no inbound/outbound phone or PSTN call.
- Remaining Vapi credits are low. Do not start the test while code, credentials, mappings, and the new Calendar appointments calendar are not ready.


## Current Staging status — 2026-12-27

**Decision: browser booking acceptance is still incomplete. Do not start another Vapi call or spend more credits without a new, explicit owner approval.** The one approved controlled browser test has been used; the latest attempt ended without creating an appointment.

Verified in Febily-Staging and the Vercel Preview:

- Dedicated verification business: **Febily Sandbox QA Salon** (73812861-66df-4b73-90db-8ce69d1220ad), timezone America/Los_Angeles, configured service “Haircut - $25 - 30 minutes”, Monday–Friday 9 AM–5 PM. Its receptionist is provisioned. The business remains browser-only; no phone number is connected or reassigned.
- **Microphone selection corrected December 26:** the owner selected Built-in Audio Analog Stereo → Rear Microphone (plugged in) in Linux Mint Volume Control. This is the motherboard rear microphone input and its input meter responded to speech. The subsequent browser transcript captured the owner's spoken turns; the earlier greeting-only session had captured no user speech.
- **Browser call attempts and provider cost — December 26:** three browser `webCall` attempts were recorded. The greeting-only attempt lasted 43 seconds ($0.0400); the microphone-corrected booking attempt lasted 130 seconds ($0.1436); and the latest refusal/false-confirmation attempt lasted 117 seconds ($0.1286). The three December 26 attempts total **290 seconds and $0.3122**. Across all five recorded QA-business browser calls, Staging records **384 seconds and $0.4075** in provider usage. All reservations are settled or released; the latest reservation is recorded, with 117 seconds charged. There are zero active reservations. None of these were PSTN calls.
- **December 26 booking attempts — no appointment created:** the initial 130-second attempt first had an incorrect past-date response, then read back the booking and received an affirmative storage response before repeatedly re-requesting number confirmation. The later 117-second attempt used the corrected microphone and server-provided business-local date; the assistant correctly offered Monday, December 28 at 10 AM. However, it split the synthetic number across several speech turns, re-opened number confirmation after receiving “Yes” to the separate staging-only permission question, and continued after further caller replies. The caller then explicitly said “No”. The assistant said it would not save or book, but subsequently uttered a false “confirmed” statement. Read-only Staging checks after this call found **zero booking holds and no Calendar event**; the Vapi reservation was merely settled for 117 seconds. The false spoken confirmation did not represent a Febily booking. No appointment was created.
- **Callback-consent verifier correction — PR #19:** merged into the release branch after the latest failed call. A clear caller reply beginning with “No” is now a terminal refusal even when followed by clarification text; later phrases cannot restore consent during the same call. The staging prompt tells the assistant to stop immediately after refusal and never claim a booking. It also requires the full synthetic number to be read back in one uninterrupted assistant sentence. Regression coverage specifically rejects “No, that's correct” after an earlier yes. The application suite passed with 416 tests and zero failures.
- **Vapi sync prompt-persistence verification — completed December 27:** the owner clicked **Sync saved business details** on the current release Preview and the page returned the verified-synchronization success message. The deployed endpoint performs PATCH followed by a fresh GET and does not report success unless the fetched assistant ID, exact generated system-prompt content, first-message settings, all three calendar tool schemas and Preview webhook credentials, assistant webhook, privacy artifact plan, usage/client/server event settings, timeout, retry policy and metering configuration match the expected values. This is stronger than the older tools-only confirmation. The owner action is complete; do not repeat the sync or start a voice session just to verify it again.
- **Business-local clock correction:** PR #17 was merged into the existing release branch on December 26 (squash merge 69fdee80a1a509f62385fe0dc2b7fabf5ce4e042). The authenticated Vapi token endpoint now calculates the authoritative date/time on the server using the saved business IANA timezone immediately before reserving session minutes, and passes febilyBusinessLocalDate and febilyBusinessLocalDateTime through Vapi variableValues. The system prompt consumes those custom variables instead of relying on the model to infer a year/date from Vapi's Liquid time template. Automated timezone-boundary and daylight-saving tests passed. Vapi documents custom {{variableName}} prompt templates populated through variableValues: https://docs.vapi.ai/assistants/dynamic-variables and https://docs.vapi.ai/assistants/assistant-overrides.
- **Profile sync after deployment — December 27:** the displayed success message is returned only after the deployed route has fetched Vapi's saved assistant and matched the exact newly generated prompt and full configuration listed above. The sync is verified and complete. It did not make a call or create an appointment.
- **Current Staging Preview — December 27:** deployment `dpl_Ax6JChUewbnRx53Di7KWoRc9reaq` is **READY** at stable alias https://calendar-staging.febily.com, built from release-branch commit `54656a20d9683f0080dc7fe0553c3bdbfbb976c1`. The current build contains the natural-language callback-consent verifier and simplified booking tool schema. The persisted Vapi assistant sync was completed on this deployment. It is Staging/Preview only; Production remains untouched.
- **CI after the December 26 merge:** all five PR #1 workflows passed, including Quality, Netlify release candidate, Release chain quality, Mobile landing-page quality, and Production Paddle SQL compatibility; the release-branch push build/typecheck/changed-file lint also passed. The Netlify job reported 415 application tests passing, three scheduled-function safety tests passing, and zero production dependency vulnerabilities. The Production SQL workflow ran only its disposable PostgreSQL rehearsal; no hosted Production SQL was applied.
- **Remaining acceptance gap:** the current prompt and calendar tool schema have now been synchronized and verified in Vapi, but a successful caller-to-Google-Calendar booking has not been demonstrated after the latest consent correction. This is the only remaining Vapi behavior-acceptance gap. It is deliberately not being retested: preserve the remaining Vapi balance and require separate explicit owner approval before any future voice/browser/PSTN call. Do not connect or reassign a phone number or create real customer records.

## Historical staging snapshot — 2026-12-17

This is the current Preview/Staging verification snapshot. Older phase notes below retain the historical setup instructions and earlier test records.

Verified in **Febily-Staging** and the current Vercel Preview:
- Paddle Sandbox destination `Febily Sandbox - PR16 Preview` is Active, configured for Platform + Simulation, and subscribes to the eight subscription and three transaction events handled by the webhook. The old destination is Inactive.
- One actual Paddle Sandbox Starter checkout ($29/month) completed for the isolated test business **Febily Sandbox QA Salon**, using a separate auth owner from Apex Style Studio.
- The checkout produced `transaction.paid`, `subscription.created`, `subscription.activated`, and `transaction.completed`. Each provider notification was delivered once and returned HTTP 200 with `received: true` and `processed: true`.
- The four corresponding `paddle_webhook_events` rows are all `processed` with `last_error IS NULL`.
- The Staging subscription row is `active`, has the configured Starter price, matches `user_id` to the linked business's `owner_id`, links to **Febily Sandbox QA Salon** (not Apex Style Studio), and stores the Paddle transaction ID, transaction event-occurrence cursor, and billing-period start/end (December 16, 2026 to January 16, 2027).
- The owner dashboard for **Febily Sandbox QA Salon** displays Starter, 150 included minutes, 0 used, 0 reserved, 150 remaining, and no connected phone number. This confirms the dashboard reads the isolated business's subscription and usage snapshot.
- **Live inbound PSTN metering end-to-end verified — December 17, 2026:** one operator-approved 32-second inbound call to Apex Style Studio’s connected Staging number proved the actual sequence assistant-request → assistant.started → end-of-call-report. Vapi Webhook Logs showed HTTP 200 for all three events. The assistant.started response was {received: true, reservation: "active"}; the end-of-call-report response was {received: true, recorded: true, duplicate: false, reservationSettled: true, durationSeconds: 32}. The Tool Calls delivery also returned HTTP 200. The Febily owner dashboard subsequently showed 2m08s used, 147.9 / 150 minutes remaining, 0s currently reserved, and the new 32-second inbound call in Call activity. This proves live dynamic assistant selection, pre-call reservation activation, a live calendar availability tool request, and one-time usage settlement for this Staging call. No appointment was created. Do not repeat the call or spend more Vapi credits for this milestone.
- **No-cost reconciliation and calendar concurrency review — December 17, 2026:** `business_calendar_booking_holds_no_overlap` is a PostgreSQL GiST exclusion constraint over business ID and the half-open appointment range, applying to both creating and confirmed holds. This is the database-level guard for simultaneous Febily requests; no parallel-session load test was run. The second Google Calendar read after reserving the DB hold narrows, but cannot eliminate, a manual external booking race before Google accepts Febily's event insert. The Vapi reconciler verifies provider call ID, org and saved assistant, atomically settles authoritative ended-call usage using the original reservation snapshot, and only terminates a still-live verified call after 630 seconds using Vapi's trusted control URL. Unknown/mismatched/error states keep minutes reserved. Pure decision tests cover ended, mismatched, malformed and over-duration calls. `vercel.json` declares the 30-minute GET path schedule; Vercel Schedule `ce-type` events are skipped outside Production, while a manually authenticated Preview dry-run remains available. No additional Vapi call was made.
- **Phone-number ownership verification — 2026-12-16:** a read-only query in Febily-Staging found Vapi phone-number ID `7e3c71ba-2e62-43f5-a923-fd12ac93c1cc` / `+15413200014` with `status='active'`, linked to **Apex Style Studio**, created December 11, 2026. It is not available for Febily Sandbox QA Salon. Do not delete, disable, or reassign this active mapping: doing so could redirect Apex Style Studio's inbound calls. The QA Salon remains intentionally unconnected until it has a separate number in the same configured Vapi organization. The existing rollback-only inbound SQL lifecycle tests use the Apex-linked number as their staging fixture; they do not demonstrate a QA Salon phone mapping or a real inbound delivery.
- **Browser voice metering end-to-end verified — December 16, 2026:** On the Apex Style Studio receptionist, the first Start attempt failed before Vapi created a call; the second attempt connected, completed a short greeting-only conversation, and was ended. A read-only query in Febily-Staging showed exactly one vapi_call_usage row for the resulting Vapi call ID, duration_seconds = 32, and provider_cost_usd = 0.034100; its matching vapi_call_reservations row is recorded with the 600-second reservation settled. A separate reservation with vapi_call_id IS NULL is released, consistent with cleanup of the first failed pre-call attempt. This verifies browser reserve → assistant.started → end-of-call-report → atomic settlement for one successful call and release of the failed attempt. The separate live inbound PSTN flow passed on December 17, 2026, as recorded below. Do not repeat either call; preserve the remaining Vapi balance.
- **Apex Google Calendar OAuth and live availability — verified 2026-12-17:** the owner completed Google OAuth using the same Gmail account already connected to the Apex and QA calendars. Setup loaded the Gmail primary calendar (Asia/Kolkata), Apex Style Studio — America/Los_Angeles, and Febily QA Salon - Staging — America/Los_Angeles. The Apex-specific calendar is selected for Apex; the QA calendar remains separate. During the live inbound test on December 17, the caller requested haircut availability for Friday, December 18, 2026; the calendar Tool Calls webhook returned HTTP 200 and the receptionist offered 9:00 AM, 9:15 AM, and 9:30 AM. No appointment was booked. Do not repeat OAuth or this availability lookup just to repeat the test.
- **Phone mapping tenant-isolation test executed — 2026-12-16:** `supabase/tests/20261216000200_vapi_phone_mapping_tenant_isolation_test.sql` completed in Febily-Staging. All five assertions returned `true`: the existing Apex mapping was preserved; duplicate provider phone-number ID was rejected; duplicate E.164 number was rejected; a second active number for Apex was rejected; and a distinct active QA Salon mapping was permitted. The reported QA active mapping count was `1`. The transaction ended with `ROLLBACK`, so the synthetic QA mapping and pending test row were not retained. No Vapi/Paddle request or credit was used.
- **Vapi phone-number capacity, retention, and import options — rechecked against current official documentation on 2026-12-20:** Usage Only is $0/month for the Success Package and includes one Vapi phone number, four concurrent call lines, two organizations, and 14 days of raw-data retention; the page currently lists a $0.05/min Vapi hosting fee plus model, voice, transcriber, and telephony charges. Core is $29/month and includes five numbers, 10 concurrent lines, two organizations, 30 days of raw-data retention, and ZDR. Pro is 10% of Vapi hosting spend with a $999/month minimum and includes 10 numbers, 30 concurrent lines, 10 organizations, 180 days of raw-data retention, and ZDR/RBAC. Premier is custom. Usage-based charges remain active under every Success Package. A Success Package applies to every organization in its subscription, but Vapi documents that only some entitlements are shared subscription-wide (concurrent call lines are the explicit example); other entitlements may be per-organization. Vapi's current capacity guide does not classify the phone-number allowance, so do not assume that its 1/5/10 included-number limit is either shared or per-organization. These are provider-listed plan terms, not a recommendation to upgrade. **Do not recommend Pro for Febily's current budget. Do not buy Core or any add-on unless a documented customer/phone-capacity and privacy-cost case supports the recurring fee.** Vapi's free managed number is US-only and inbound-only; one is included with Usage Only and more included-number capacity comes with a Success Package. Vapi documents importing numbers from Twilio and other providers; a Twilio import requires a Twilio number plus the account SID and auth token. The current Vapi documentation does not explicitly say whether imported carrier numbers count against the subscription's included Vapi-number entitlement. Do not assume importing bypasses that entitlement. For a US Twilio local number, Twilio currently lists $1.15/month plus $0.0085/min for inbound local calls; Vapi also bills its own hosting and model/voice/transcriber usage. Therefore an imported-number model adds carrier costs and does not eliminate Vapi usage charges. The existing Staging Vapi number remains assigned to Apex Style Studio; do not reassign it. Before choosing a multi-salon model, obtain direct confirmation from Vapi about imported-number entitlement and compare full carrier + Vapi costs. Do not buy a package, add payment details, create a paid/imported number, or move the Apex mapping without separate operator approval. References: https://vapi.ai/pricing, https://docs.vapi.ai/billing/pricing-and-success-packages, https://docs.vapi.ai/billing/manage-organizations-and-capacity, https://docs.vapi.ai/free-telephony, https://docs.vapi.ai/phone-numbers/import-twilio/, and https://www.twilio.com/en-us/voice/pricing/us.
- **Per-business Google Calendar OAuth is now connected** for **Febily Sandbox QA Salon** using `skynetvog@gmail.com`; the business selected its dedicated `Febily QA Salon - Staging` calendar with `America/Los_Angeles` timezone. The setup page confirmed the connection and saved calendar selection.
- The dedicated receptionist profile was synchronized after calendar selection, and later synchronized once more after the Staging-only test fixture change. The Preview receptionist page confirmed: “Your receptionist profile is synchronized. Vapi verified the webhook settings and all three existing calendar tools, including their schemas and Preview credentials.” The current PR #16 sync implementation explicitly persists and verifies `async: false` on all three calendar Function tools.
- The browser receptionist at `https://calendar-staging.febily.com/receptionist` successfully completed a future-date availability lookup for Friday, December 18, 2026, using the saved display label `Test haircut - ₹1 - 30 minutes`, which resolved to canonical service `Test haircut`. The tool returned available slots beginning at 9:00 AM in the business timezone (`America/Los_Angeles`); the assistant offered 9:00 AM, 9:15 AM, and 9:30 AM. No additional availability call is needed.
- The first controlled appointment-creation attempt exposed a conflict between the sandbox profile's prohibition on collecting real customer details and the correct rejection of reserved fictional callback numbers. PR #16 added the single fictional, non-routable fixture `202-555-0143` (`+12025550143`), accepted only for Vercel Preview when the business name is exactly `Febily Sandbox QA Salon` and the saved sandbox safety instructions contain both required markers. The same value remains rejected in Production, Development, and other businesses. Both initial assistant provisioning and later profile sync use the same Staging-only gate for the receptionist prompt and calendar tool schema. The booking handler enforces `Staging Test Customer` server-side even if the model submits another name, and accepts only the designated callback fixture. The server requires an exact service/date/time/name/number recap and a separate staging-specific permission question followed by an affirmative reply.
- **First real browser booking successfully verified — December 16, 2026:** Vapi call `calendar_set_appointment` returned `confirmed: true` for `Test haircut`, 30 minutes, Friday December 18 at 9:00 AM `America/Los_Angeles`, using `Staging Test Customer` and the Preview-only callback fixture. The user independently opened the dedicated `Febily QA Salon - Staging` Google Calendar and supplied a screenshot showing the matching event, 9:00–9:30 AM Los Angeles / 10:30–11:00 PM IST. The matching event details showed the correct staging calendar and synthetic callback number. This closes the first browser-receptionist → booking API → Google Calendar end-to-end milestone. Do not create another appointment to repeat it.
- Provider credit discipline: the Vapi organization billing screen showed $4.44 before the December 16 browser metering test; after the operator-approved December 17 inbound PSTN test the visible balance was $4.35. The inbound call cost was displayed as $0.03; Febily customer-side usage recorded 32 seconds and settled the 600-second reservation. Conserve the remaining provider balance: do not initiate further browser voice calls, outbound calls, simulations that consume credits, or inbound PSTN calls without separate operator approval. Both browser and one live inbound metering path are now verified; neither needs repeating.
- The Staging hardening verification checkpoint `931521209463a2ef317b6f185c6202e20b81b1c9` included the server-enforced synthetic customer identity, parity between initial provisioning and profile sync, and a deterministic Vapi tool-call idempotency helper used by the booking path. Regression tests covered staging-name override, unchanged normal-business names, same-invocation idempotency, separation of different call/tool IDs, and invalid IDs. Quality run #265 passed the full `tests/*.test.mjs` suite, production build, TypeScript, and backend metering/booking ESLint; Vercel Preview deployment succeeded. The first actual Staging booking event remains the independently verified integration evidence; no further voice call was made for these code changes. On December 17, 2026, the validated feature stack was integrated through PR #1: #16→#12 (`c61923a`), #12→#5 (`82d0d8e`), #5→#4 (`46a1ba9`), #4→#3 (`b3e7e12`), and #3→#1 (`3ee4570`). PR #1's feature branch was synchronized with current `main` by merge commit `cab60b9`, retaining the latest dependency update and generated routes. After no-cost review notes and the Production environment/migration checklist were added, the current PR #1 head `0fe5263` passed Quality #50121173215 (including webhook tests, production build, typecheck and backend ESLint), Release Chain #50121173221 (build, typecheck and changed-file ESLint), and Vercel Preview deployment `BzHFZSug9EVoyuY83Eh7Gap2oDbB`. PR #1 remains open Draft and is not merged into `main`; these were feature-branch/Preview operations only. Production settings and data remain untouched.

- **Unique Google Calendar resource ownership — Staging verified — December 17, 2026:** the migration `20261216000200_unique_business_calendar_resource_owner.sql` was successfully applied in Febily-Staging. Its rollback-only regression returned all six assertions `true`, including canonical `primary` alias matching, rejection of a shared secondary calendar, and allowance for separate calendars under the same Gmail. `existing_resource_duplicates = 0`. Existing Apex and QA calendar assignments were preserved. Do not rerun the migration test.
- **Apex privacy-first assistant sync — verified — December 17, 2026:** after a hard refresh of the latest Preview, the owner clicked **Sync saved business details** on `/receptionist`. The endpoint only returns success after PATCH + fresh GET confirms all six Vapi artifact settings are false: `recordingEnabled`, `loggingEnabled`, `pcapEnabled`, `videoRecordingEnabled`, `fullMessageHistoryEnabled`, and `transcriptPlan.enabled`. The live `transcript` client event remains enabled for the active browser session. No voice call or Vapi call minutes were used. Do not repeat this sync unless the policy changes.
- **Production phone routing — code gate added, still disabled:** Preview retains VAPI_PHONE_LAUNCH_ENABLED=true. Both the phone-number connection endpoint and inbound assistant-request dispatcher require that flag plus VAPI_PRODUCTION_PHONE_LAUNCH_ENABLED=true in Production. The Production flag is not set. Production APP_BASE_URL is accepted only for HTTPS febily.com or www.febily.com, never a Vercel Preview/staging host. The live inbound PSTN sequence and settlement passed in Preview on December 17, 2026; this does not authorize Production activation.
Previously verified database/RPC safeguards remain in place: Calendar booking-hold lifecycle, Paddle owner/idempotency handling, atomic billing-period updates, future-period rejection, browser-call metering, inbound reservation/settlement simulations, and Paddle transaction-reference ordering. See the dated execution notes below for their exact scope and rollback behavior.

**Still outstanding for Staging integration:** (1) live Calendar conflict/duplicate/concurrent-booking and cross-business isolation checks beyond the rollback-only database tests; and (2) a real stale-provider-call reconciliation scenario remains operationally unproven. The live inbound PSTN sequence, exact 32-second reservation settlement, and Apex availability lookup passed on December 17, 2026. The first browser booking is already complete and independently visible in Google Calendar. Do not repeat completed calls, bookings, OAuth reconnects, or availability checks. Preserve the remaining Vapi balance.

**Still outstanding for Production:** live Paddle credentials, live notification delivery/checkout, Google OAuth brand/sensitive-scope review as applicable, and the broader privacy, support, reconciliation, billing, and operational release review. Keep Production unchanged.

Paddle Sandbox delivery and its webhook-to-Staging subscription/transaction update are now verified. This is not a live Production Paddle verification: Production credentials, notifications, checkout, and live database remain separate and untested.

Keep Production separate and unchanged. Do not set `VAPI_PRODUCTION_PHONE_LAUNCH_ENABLED` or enable customer phone routing until the live inbound PSTN proof, stale-call recovery review, Production credentials/URL, Vapi number capacity, and final release approval are complete. Preview-only migrations and fixtures must not be copied into Production.

This document describes the cumulative receptionist, Google Calendar booking, Paddle metering, and inbound-phone implementation. Older phase notes below explain setup and migration history; the current controls and outstanding release checks are summarized here.

Verified in **Febily-Staging**:
- Calendar booking-hold lifecycle: duplicate idempotency, overlap rejection, owner isolation, explicit callback-consent storage, completion/release replay, and service-role-only RPC permissions.
- Paddle webhook integrity: verified-owner enforcement, wrong-owner rejection, stale-event protection, duplicate/in-flight/processed delivery handling, failed-event reclaim, and service-role-only ledger/RPC access. The rollback-only `supabase/tests/20261213000400_paddle_webhook_idempotency_owner_test.sql` was run in Febily-Staging on 2026-12-15; all 20 returned assertions were `true`. This verifies the database/RPC behavior, not delivery from Paddle itself.
- Paddle billing-period atomicity: the rollback-only `supabase/tests/20261213000200_paddle_billing_period_atomicity_test.sql` was run in Febily-Staging on 2026-12-15; all seven returned assertions were `true` (renewal accepted, stale replay ignored, both period boundaries preserved, null period start preserved, paused period end cleared). This verifies the subscription RPC behavior, not real provider delivery.
- Future billing-period rejection: browser/inbound minute reservations and Calendar booking holds reject periods whose start is in the future.
- Browser-call metering and the SQL reservation/settlement regression tests described below.

The latest backend branch passed production build, TypeScript, expanded ESLint coverage, and Vercel Preview checks. The latest mobile landing branch passed its production build, typecheck, ESLint, and Vercel Preview checks.

**Historical status as of December 15, 2026 (superseded):** at that point, live inbound delivery was outstanding. The live inbound Vapi sequence and one-time usage settlement were subsequently verified on December 17, 2026, as recorded in the current staging snapshot above. A real Live Paddle webhook delivery and Production checkout have not been verified.

Keep Production separate and unchanged. Do not enable customer phone routing or apply Preview-only migrations to Production until the inbound delivery and release review are complete.


## Business owner dashboard usage snapshot

The owner-only `/dashboard` page reads its data from `GET /api/business/dashboard`. The API verifies the Supabase access token, resolves exactly one business owned by that user, scopes subscriptions/calls/phone mapping/appointments to that business, and obtains used plus reserved Vapi seconds from one SQL statement snapshot.

Before testing this dashboard on the Preview branch, apply the following **Preview/Staging-only** migration in Supabase → **Febily-Staging** → SQL Editor:

`supabase/migrations/20261214000100_atomic_dashboard_usage_snapshot.sql`

Then run the rollback-only regression script:

`supabase/tests/20261214000200_atomic_dashboard_usage_snapshot_test.sql`

The test verifies the usage delta, live reservation inclusion, expired unstarted reservation exclusion, active reservation retention, recorded-reservation exclusion, and service-role-only function permissions. Its synthetic rows are inside a transaction ending in `ROLLBACK`; it makes no Vapi/Paddle requests.

Do not apply this migration to Production as part of Preview testing. The migration is required by the dashboard API's `get_vapi_subscription_usage_snapshot` RPC; deploying the page without applying it will cause the dashboard usage request to fail closed.

**Staging verification — 2026-12-16:** the owner dashboard was opened in the isolated Preview account for **Febily Sandbox QA Salon** after the completed Sandbox checkout. It displayed the Starter plan, 150 included/remaining minutes, 0 used, 0 reserved, no phone number, no upcoming appointments, and no completed calls. This is the owner-dashboard/UI confirmation for the same subscription and business link recorded in the current staging status above; no additional browser call was made.

## Paddle environment configuration

The landing-page checkout, checkout-identity endpoint, and webhook handler use the following Vercel variables. Configure them separately for **Preview** and **Production**; Preview must use Paddle Sandbox values and the Preview Supabase project, while Production must use live Paddle values and the separate live Supabase project.

| Variable | Vercel type | Preview | Production |
|---|---|---|---|
| `VITE_PADDLE_CLIENT_TOKEN` | Config (public Paddle.js client token) | Paddle Sandbox client-side token | Live Paddle client-side token |
| `VITE_PADDLE_ENVIRONMENT` | Config | `sandbox` | `production` |
| `VITE_PADDLE_PRICE_STARTER` | Config (public price ID) | Sandbox Starter price ID | Live Starter price ID |
| `VITE_PADDLE_PRICE_GROWTH` | Config (public price ID) | Sandbox Growth price ID | Live Growth price ID |
| `VITE_PADDLE_PRICE_PREMIUM` | Config (public price ID) | Sandbox Premium price ID | Live Premium price ID |
| `PADDLE_WEBHOOK_SECRET` | Secret | Signing secret from the Preview notification destination | Signing secret from the Production notification destination |
| `PADDLE_IDENTITY_SIGNING_SECRET` | Secret | Strong Preview-only random value (at least 32 characters) | Separate strong Production-only random value (at least 32 characters) |
| `SUPABASE_URL` | Config | Febily-Staging project URL | Febily Production project URL |
| `SUPABASE_SECRET_KEY` | Secret | Febily-Staging server-side secret key | Febily Production server-side secret key |

The three `VITE_PADDLE_PRICE_*` IDs are used by the browser checkout and are also read by the webhook's server-side plan resolver. The resolver also accepts the corresponding non-prefixed `PADDLE_PRICE_STARTER`, `PADDLE_PRICE_GROWTH`, and `PADDLE_PRICE_PREMIUM` variables as a server-only fallback; if you set both forms, their values must match. Do not use a `VITE_*` prefix for either signing secret or any Supabase secret.

`PADDLE_IDENTITY_SIGNING_SECRET` must match between `POST /api/paddle/checkout-identity` and `POST /api/paddle/webhook` within the same environment. Use different values for Preview and Production. The Preview webhook signing secret must match the Sandbox notification destination; the Production webhook signing secret must match the live notification destination. Never point a live Paddle notification destination at the Preview URL or use a Sandbox price ID in Production.

Before Production checkout is enabled, verify that the live token, live price IDs, live webhook signing secret, live identity-signing secret, and live Supabase project URL/key are all scoped to Production and redeploy after changing them. This is a configuration checklist only; it does not authorize a Production deployment or payment test.

## Paddle webhook provider-delivery smoke test (Preview only)

The database/RPC regression tests above do not prove that Paddle can reach the deployed webhook or that Paddle's request signature is accepted. Use Paddle's webhook simulator for a no-payment delivery check before attempting a real subscription lifecycle test.

1. In Paddle, open **Events → Notifications** and confirm there is a notification destination whose URL targets the current Vercel **Preview** deployment at `/api/paddle/webhook`. Its signing secret must match the Preview-only `PADDLE_WEBHOOK_SECRET` value. Do not use or edit the Production destination. The Preview deployment-protection bypass, if present in the destination URL, is sensitive and must not be shared.
2. Confirm that this destination explicitly permits simulation traffic. Paddle's simulator does not deliver to every destination type; use a destination configured for simulation traffic, not a Production-only destination.

For the full subscription lifecycle test (separate from the existing `customer.created` smoke test), verify that this Preview destination subscribes to all event types handled by the current webhook:

- Subscription: `subscription.created`, `subscription.trialing`, `subscription.activated`, `subscription.updated`, `subscription.past_due`, `subscription.paused`, `subscription.resumed`, `subscription.canceled`.
- Transactions: `transaction.paid`, `transaction.completed`, `transaction.payment_failed`.

The `customer.created` smoke test only proves signature and event-ledger delivery. It does not prove any subscription or transaction event is enabled on the destination. Do not start a Sandbox checkout until the Preview destination's event selection is confirmed.
3. Open **Events → Simulations** and send a single `customer.created` event to the Preview destination. This event is intentionally selected because the current handler verifies the signature, claims the event in `paddle_webhook_events`, and marks the unhandled customer-only event processed without calling the subscription or transaction RPCs.
4. Inspect the simulation run's Request and Response. Expected response: HTTP 200 with `received: true` and `processed: true`. Confirm the generated event ID appears once in the Preview `paddle_webhook_events` ledger with `processing_status = 'processed'`. No subscription row should be created or changed by this customer-only event.

**Preview verification — 2026-12-15:** Paddle Sandbox simulation `Febily PR16 customer.created smoke test` was delivered to `Febily Sandbox - PR16 Preview`. The Request contained a top-level `event_id` with the documented `ntfsimevt_` simulator prefix, `event_type = customer.created`, `occurred_at`, `notification_id`, and a customer object in `data`. The first run returned HTTP 400 because the earlier deployed Preview build did not yet include the Preview-only simulator event-ID validator. After updating the PR #16 branch and redeploying, replaying the same simulation returned HTTP 200 with `{"received":true,"processed":true}`. This confirms the Preview deployment bypass, current Paddle Sandbox destination URL, Paddle signature verification, simulator event-envelope validation, and event-ledger claim/finalization path. It exercises the current `customer.created` handler without invoking subscription/transaction RPCs. Keep the Vercel bypass query value private; the URL must remain configured in Paddle, but do not include it in screenshots, logs, or documentation.

**Bypass rotation retest — 2026-12-15:** after adding a second project-level Protection Bypass for Automation secret and updating the existing Sandbox destination to use it, the same `customer.created` simulation was replayed. The new Request used a fresh `ntfsimevt_` event ID and the Response again returned HTTP 200 with `{"received":true,"processed":true}`. This confirms the newly rotated bypass value is accepted by the protected Preview deployment and the new Paddle destination still verifies and processes events. The previous bypass remains in place intentionally: `src/lib/vapi-calendar-tools.ts` reads `VERCEL_AUTOMATION_BYPASS_SECRET` and appends it to the Preview `/api/vapi/calendar-tools` URL configured for Vapi server-to-server tool calls. The new manually created bypass is a separate credential used by the Paddle destination only. Do not revoke the existing system-environment-variable bypass unless the Vapi calendar-tool URL configuration has first been migrated and retested. Never copy either bypass value into docs, tickets, or screenshots.

This proves Paddle's simulator can deliver a signed event to the Preview webhook and that signature verification plus event-ledger processing work. It does **not** prove a real checkout, subscription creation/renewal, or real inbound Vapi phone call. Paddle documents that simulations send test webhooks without triggering real transactions. See https://developer.paddle.com/webhooks/simulator/ and https://developer.paddle.com/webhooks/simulator/test-webhooks/.

**Full Sandbox checkout verification — 2026-12-16:** after the active destination's 11 event types were visually confirmed, one controlled Paddle Sandbox Starter checkout was completed by a separate Preview auth account for **Febily Sandbox QA Salon** (not Apex Style Studio). The destination delivered `transaction.paid`, `subscription.created`, `subscription.activated`, and `transaction.completed`; each row showed one delivery attempt. The `subscription.created` delivery detail showed HTTP 200 and `{"received":true,"processed":true}`. The other three deliveries also returned that same response. A read-only query in **Febily-Staging** confirmed all four matching ledger rows had `processing_status = 'processed'` and `last_error IS NULL`. A second read-only query by Paddle subscription ID confirmed one active Starter subscription linked to **Febily Sandbox QA Salon**, with matching owner/business IDs, the initial Paddle transaction reference and ordering cursor persisted, and billing period boundaries from December 16, 2026 through January 16, 2027. The owner dashboard then showed 150 minutes remaining, zero used/reserved, and no phone number. This proves one actual Sandbox checkout and webhook-to-Staging subscription/transaction lifecycle. It does not prove Production/live Paddle billing, renewal, cancellation, or refunds, and it does not prove inbound Vapi phone delivery. No Production settings or data were changed.

## Stale Vapi reservation recovery

The owner-dashboard backend branch adds a protected recovery endpoint:
`GET /api/cron/reconcile-vapi-reservations`.

- Configure a strong `CRON_SECRET` as a server-only Vercel environment variable. Use a separate value in Preview and Production; never commit or share it.
- The Vercel Schedules path target authenticates with `Authorization: Bearer <CRON_SECRET>`. For a manually invoked, Deployment-Protection-protected Preview request, the endpoint also accepts `x-febily-cron-secret`.
- Add `?dryRun=true` for a read-only Preview check. It inspects up to ten stale active reservations and, when candidates exist, checks the authoritative Vapi call and business/assistant identity. It does not acquire recovery leases, settle usage, or issue call-control commands.
- Omit `dryRun=true` only for an intentionally authorized recovery run. That path may settle verified ended calls or request termination of a verified call that exceeded the hard duration. It does not release minutes when provider identity or status is uncertain.
- `vercel.json` now uses the Vercel Schedules public beta at `*/30 * * * *` for `/api/cron/reconcile-vapi-reservations`. Hobby supports schedules as frequently as every 15 minutes, but always applies a 15-minute jitter window. Febily uses every 30 minutes to keep run usage within the Hobby allowance without requiring a Pro upgrade. A 30-minute schedule uses about 1,440 runs per 30-day month per environment; one active Preview plus one Production schedule uses about 2,880 of the 5,000 Hobby monthly runs. Preview schedule calls are no-ops but still count as runs, so disable unused/stale Preview schedules in the Vercel Schedules dashboard if more environments are active. This is a recovery safety net, not a real-time substitute for `end-of-call-report`.
- Static Schedules are registered in Preview as well as Production. The route detects Vercel's `com.vercel.schedule.v1beta` event header and returns HTTP 204 without touching Supabase or Vapi unless `VERCEL_ENV=production`. Manually authenticated Preview `dryRun=true` requests have no schedule event header and remain available for Staging verification.
- Vercel path schedules send `Authorization: Bearer <CRON_SECRET>`. Configure a separate server-only Production `CRON_SECRET` before the Production schedule is activated; do not copy the Preview secret into Production. Path-target schedules do not retry failed deliveries automatically, so the next 30-minute run provides the next recovery attempt. The reconciliation endpoint uses compare-and-set leases and idempotent settlement so duplicate/delayed runs are safe.


**Preview verification — 2026-12-14:** the protected manual `dryRun=true` request returned HTTP 200 with `scanned=0` and all action/error counters at zero. This confirms Preview authentication and the empty-queue response only; it does not demonstrate settlement or termination against an actual stale call, and it does not activate the Production schedule.

## What this change adds

- Adds the Vapi Web SDK to the website.
- Adds a signed-in `/receptionist` page that requests a short-lived public JWT from `POST /api/vapi/token`.
- Starts only the assistant ID returned by the server. The browser never receives the private Vapi API key.
- Displays a session-only transcript and controls for ending or muting the browser call.
- Creates a dedicated Vapi assistant per paid business and links it to that business record.
- Uses one shared strict prompt for initial assistant provisioning and safe in-place profile synchronization.

## Server-side requirements

The secure token route must be deployed with:

- `VAPI_LAUNCH_ENABLED=true` only for a deliberately enabled environment. Keep it false in Production until the release review is complete. Preview may be enabled for internal browser-call testing. Calendar booking is controlled separately by `VAPI_CALENDAR_TOOLS_ENABLED` and is available only to a verified, synced business assistant with its own connected Google Calendar and configured services/hours.
- `VAPI_PRIVATE_KEY` and `VAPI_ORG_ID` configured as server-side Vercel environment variables.
- The migration `20261106000000_business_vapi_assistant.sql` applied.
- Exactly one business owned by the signed-in user, exactly one active/unexpired Paddle subscription linked to that business, and a non-empty business-specific `vapi_assistant_id` with `vapi_provisioning_status='provisioned'`.

The token route currently allows the production origins `https://febily.com` and `https://www.febily.com`. Preview deployments will not be accepted by Vapi until an exact preview origin is deliberately added to the allow-list.

## Production release gates

The cumulative Preview implementation includes dedicated per-business assistants, Google Calendar connections and tools, booking holds and callback-consent checks, customer minute reservations/settlement, and a Preview-enabled inbound phone-number connection path with a separately gated Production rollout. These features are not thereby approved for customer-facing Production use.

Before Production activation:
- Complete a real inbound Vapi call and verify its complete webhook/usage settlement lifecycle. This still requires an explicitly approved controlled call because Vapi/carrier charges may apply.
- Review and separately configure the live Paddle webhook/checkout path. The Preview Sandbox provider-delivery and Staging database lifecycle have passed once; this does not verify live credentials, live notification destination, live billing, renewals, cancellations, or refunds.
- Complete the per-business Google OAuth connection and Calendar booking test matrix, privacy, support/reconciliation, billing, and operational release review.
- Keep Preview-only migrations and environment flags out of Production until an explicit release decision.

The existing demo assistant must never be stored as every business's assistant ID.

## Test plan

1. Deploy the branch as a Vercel Preview and confirm the route builds.
2. Apply the Vapi provisioning lease migration.
3. Configure Preview-only `VAPI_PROVISIONING_ENABLED`, `VAPI_TEMPLATE_ASSISTANT_ID`, `VAPI_PRIVATE_KEY`, and `VAPI_ORG_ID`.
4. In staging Supabase/Paddle, verify exactly one active/unexpired Sandbox subscription and provision one dedicated assistant.
5. Test the browser call from the exact Preview domain and confirm the token permits only that business's assistant.
6. Sync the business profile and verify the assistant no longer invents contact information, location, timezone, appointment availability, or request submission.
7. Verify signed-out, unlinked, expired, duplicate-subscription, unprovisioned, and assistant-ownership-mismatch states are denied.
8. Verify call-end cleans up the SDK session and the transcript remains client-session-only.

Never expose `VAPI_PRIVATE_KEY` or a full JWT in browser logs, screenshots, or source control.


## Business-specific assistant provisioning

The authenticated endpoint `POST /api/vapi/provision` creates one assistant for the signed-in business.

Apply migration `supabase/migrations/20261111000000_vapi_provisioning_lease.sql` before enabling the endpoint. It adds a 15-minute provisioning lease and service-role-only RPCs that prevent concurrent duplicate creation and recover a Vapi assistant if the first request created it but did not finish saving the database link.

Configure these **Preview-only** Vercel server variables before testing:

- `VAPI_PROVISIONING_ENABLED=true`
- `VAPI_TEMPLATE_ASSISTANT_ID=<the existing demo assistant UUID>`
- `VAPI_PRIVATE_KEY` and `VAPI_ORG_ID` from the same Vapi organization.

Do not put any Vapi private key in a `VITE_*` variable. Use a separate Vapi organization/API key for Preview and Production.

The provisioning endpoint copies only the template's model provider/model, selected non-secret model settings, voice, transcriber, and selected call behavior. It deliberately does **not** copy the demo assistant's tools, server URL/secret, credential IDs, phone number, transport configuration, custom recording storage settings, or demo prompt. The generated prompt uses the saved business profile and explicitly says booking is not live.

The generated assistant metadata contains the Febily business ID and template ID. Retries first search the authenticated Vapi organization for an assistant with matching metadata before creating another one.

## Calendar and phone activation controls

Assistant provisioning is not the same as full receptionist activation. A newly provisioned assistant is not allowed to book until its business has a connected calendar, valid business-local timezone and hours, configured service durations, one eligible subscription, and a successful profile sync that attaches the tenant-specific tools. The server resolves the business from verified Vapi assistant metadata; caller-supplied business or calendar IDs are never trusted.

The Preview phone-number connection path is separately gated by `VERCEL_ENV=preview` and `VAPI_PHONE_LAUNCH_ENABLED=true`. It checks the existing assistant-level usage webhook, Vapi organization, assistant ownership, phone-number ownership, and active business mapping before enabling inbound routing. The pre-call reservation RPC reserves ten minutes before returning the saved assistant ID.

The database and application tests for calendar isolation, booking holds, subscription ownership, billing-period boundaries, and minute reservations have passed in Febily-Staging. The **real inbound Vapi delivery and settlement check passed on December 17, 2026**; see the current staging snapshot above.

**Rollback-only inbound database lifecycle regression (PR #16):** the repository also includes `supabase/tests/20261214000100_vapi_inbound_full_lifecycle_test.sql`. Run it in **Febily-Staging only** after the inbound reservation, atomic settlement, and reservation-release migrations have been applied. It uses synthetic Vapi call IDs and the existing active staging phone mapping to exercise reservation, one-time release, rejection of activation after release, first and repeated activation, wrong-call-ID rejection, atomic usage settlement, duplicate settlement, recorded-reservation protection, and service-role-only RPC permissions. The script wraps its mutations in a transaction and ends with `ROLLBACK`; it makes no Vapi or Paddle API requests.

This is a database/RPC regression only and is not a live provider delivery. Executed successfully in Febily-Staging on December 15, 2026. The one returned result row showed: first release succeeded; repeated release rejected; released reservation could not be activated; first and replay activation succeeded; wrong call ID rejected; active/recorded reservations were not released; first settlement returned recorded; duplicate settlement returned duplicate; exactly one usage row was stored with 30 seconds; final reservation state was recorded; and service-role execution was allowed while authenticated and anon execution were denied. All returned boolean assertions were true. The script ended with ROLLBACK. The live inbound Vapi delivery and settlement gate was subsequently passed on December 17, 2026, as described in the current staging snapshot.

The web token endpoint allows the two canonical production origins and adds exact Vercel Preview runtime hostnames only when `VERCEL_ENV=preview`. Production tokens never trust Preview origins.


## Vercel environment deployment note

Preview variables are only loaded by a new deployment built for the Preview environment from this feature branch. Redeploying a Production deployment from `main` does not update this Preview's runtime variables. Keep `VAPI_PROVISIONING_ENABLED`, `VAPI_TEMPLATE_ASSISTANT_ID`, `VAPI_PRIVATE_KEY`, and `VAPI_ORG_ID` scoped to Preview for this staging test, and keep `VAPI_LAUNCH_ENABLED=false`.

## Preview browser-call origin

The server-side public JWT allows the two canonical Febily production origins. For Vercel Preview deployments only, it additionally includes the exact HTTPS hostnames supplied by Vercel's runtime `VERCEL_BRANCH_URL` and `VERCEL_URL`, and only when they end in `.vercel.app`. It does not trust the incoming request's Origin header as an allowlist source. Production tokens never include Vercel Preview origins.


## Strict receptionist accuracy and profile sync

The shared prompt module `src/lib/vapi-assistant-prompt.ts` is used by both initial provisioning and profile sync. It explicitly:
- forbids invented phone, email, street address, ZIP/postal code, location, timezone, prices, staff, policies, and opening hours;
- treats missing business contact details and timezone as `NOT CONFIGURED`;
- forbids asking a caller for personal details when no secure request-submission workflow exists;
- forbids claiming that a request, callback, message, or appointment was saved, sent, or forwarded; and
- keeps live appointment booking disabled until a tenant-specific calendar integration is actually connected.

The authenticated `POST /api/vapi/sync-profile` endpoint updates the existing business assistant in place. It verifies the active subscription, assistant ID, Vapi organization, and `febilyBusinessId` metadata. It refuses to update if the assistant has any tools, tool IDs, server URL/credentials, or attached credential IDs, so it cannot overwrite a live calendar integration. It fetches the complete existing nested model object before PATCHing because Vapi replaces nested model configuration on update. See the [Vapi Update Assistant API](https://docs.vapi.ai/api-reference/assistants/update) and [Vapi nested model update guidance](https://docs.vapi.ai/knowledge-base/custom-knowledge-base).


## Per-business Google Calendar connection

This phase adds the per-business Google Calendar connection layer used by the tenant-aware tools in the next section. The migration alone does not attach tools or activate booking; the profile-sync/provisioning checks described below control that step.

Apply migration:
`supabase/migrations/20261112000000_business_google_calendar_connections.sql`

It creates:
- `business_calendar_connections`: one row per business, with AES-256-GCM encrypted Google refresh token, connected account email, selected calendar ID, granted scopes, and reconnect state.
- `business_calendar_oauth_states`: hashed, single-use OAuth state challenges bound to the authenticated business owner and expiring after 10 minutes.
- RLS enabled with table access revoked from browser roles; only server-side service-role routes can read or write refresh-token data.

The owner-only `/setup` page now supports Google Calendar connection and selecting a writable calendar. Server endpoints:
- `POST /api/calendar/google/connect`
- `GET /api/calendar/google/callback`
- `GET /api/calendar/google/status`
- `GET /api/calendar/google/calendars`
- `POST /api/calendar/google/select`

The OAuth callback rechecks business ownership and the active subscription after consent, requires the Calendar event read/write, free/busy, and calendar-list read-only scopes, encrypts the refresh token before storage, and does not return any token to the browser. A reconnect to the same Google account preserves the selected calendar. Switching Google accounts defaults to `primary`.

### Google Cloud setup (Preview only)

1. In Google Cloud Console, select/create a dedicated Febily staging project and enable **Google Calendar API**.
2. Configure the OAuth consent screen. While the app is in Testing, add the exact Google account used for the first salon's test calendar as a test user.
3. Create an OAuth client of type **Web application**.
4. In Vercel, the `calendar-staging.febily.com` domain is assigned to the `feat/business-owner-dashboard-v2` Preview branch. Add this exact Authorized redirect URI:
   `https://calendar-staging.febily.com/api/calendar/google/callback`
5. Set `GOOGLE_OAUTH_REDIRECT_URI` to `https://calendar-staging.febily.com/api/calendar/google/callback` and `APP_BASE_URL` to `https://calendar-staging.febily.com`. The Google OAuth client URI and Vercel variable must match byte-for-byte. These values are for Preview only; do not use them in Production.
6. Use the client credentials only in Vercel Preview variables. Do not put a client secret or token in browser code.

Preview-only Vercel variables:
- `GOOGLE_CALENDAR_CONNECT_ENABLED=true` (Config)
- `GOOGLE_OAUTH_CLIENT_ID` (Config)
- `GOOGLE_OAUTH_CLIENT_SECRET` (Secret)
- `GOOGLE_OAUTH_REDIRECT_URI=https://calendar-staging.febily.com/api/calendar/google/callback` (Config)
- `APP_BASE_URL=https://calendar-staging.febily.com` (Config)
- `GOOGLE_TOKEN_ENCRYPTION_KEY` (Secret): Base64 encoding of exactly 32 cryptographically random bytes.

Generate an encryption key locally in PowerShell:
`[Convert]::ToBase64String([Security.Cryptography.RandomNumberGenerator]::GetBytes(32))`
Create it once, store it as a Preview Secret, and keep a separate key for Production. Do not paste the key in chat, GitHub, SQL, or a `VITE_*` variable.

The current narrow-scope Staging branch requests:
- `openid` and `email` for verified Google account identity;
- `calendar.calendarlist.readonly` to show calendars the owner can select;
- `calendar.events.freebusy` to check busy periods on the salon-selected calendar and the Febily Appointments calendar; and
- `calendar.app.created` to create and manage the separate Febily Appointments calendar.

The salon-selected calendar is read only through the free/busy endpoint. Febily writes confirmed appointments only to its own secondary calendar. The Staging branch explicitly disables incremental scope inheritance so previously granted `calendar.events` is not automatically added to the replacement request. This design is not considered released until the Staging migration, OAuth reconnect, and one approved browser booking test pass.

The Google OAuth project was changed to **In production** on December 31, 2026. Do not rely on the old seven-day Testing-mode refresh-token caveat unless the project is later returned to Testing.

Google recommends offline access and a state parameter for server-side authorization-code flows. Febily uses offline access so the server can refresh access tokens without the owner being present, and a hashed, single-use state bound to the business owner to mitigate CSRF. See [Google OAuth web-server flow](https://developers.google.com/identity/protocols/oauth2/web-server) and [Calendar API scopes](https://developers.google.com/workspace/calendar/api/auth).

Google classifies access to calendar event data as a sensitive-data use case for OAuth review. Google recommends a separate project for testing/staging; testing-stage apps can use allow-listed test accounts without completing public production verification. Before opening this connection to arbitrary salon customers, check the consent-screen scope classifications and complete any required Google brand/sensitive-scope verification. See [Google sensitive-scope verification](https://developers.google.com/identity/protocols/oauth2/production-readiness/sensitive-scope-verification).

### Connection-layer boundary

This migration creates and protects the per-business Google Calendar credential/selection records. It does not by itself attach tools to an assistant. The later tenant-aware tool integration attaches tools only after the business has connected and selected its own calendar, and the server has verified the assistant-to-business link. The legacy n8n demo workflow is not reused for customer businesses.


## Tenant-aware Google Calendar function tools (staging)

This development branch adds three Vapi Function tools backed by one authenticated Vercel endpoint:

- `calendar_slots`: returns real open start times for a configured service and business-local date.
- `calendar_availability`: checks one proposed service/time against opening hours and the selected Google Calendar.
- `calendar_set_appointment`: rechecks availability, reserves an overlap lock in Supabase, creates the Google Calendar event, and records the confirmed event.

Each tool request is authenticated using a Vapi Custom Credential. The webhook identifies the active assistant from Vapi's server-generated call context, fetches that assistant from the configured Vapi organization, checks its `febilyBusinessId` metadata against the business row, and then reads only that business's encrypted Google Calendar connection. It never accepts a business ID or calendar ID from the caller.

### Required database migration

Apply this migration to the Preview/staging Supabase project only before enabling booking:

`supabase/migrations/20261116000000_business_calendar_booking_holds.sql`

It creates server-only booking holds and PostgreSQL exclusion constraints to prevent two Febily booking requests for the same business from reserving overlapping time ranges. The RPCs require the verified business owner and exactly one current active/unexpired Paddle subscription.

### Spoken callback-consent enforcement

The `calendar_set_appointment` webhook does not trust the model-generated `customer_contact_consent` boolean by itself. Before any booking hold, contact write, or Google Calendar event is created, the server inspects the live Vapi `message.artifact` included with the `tool-calls` webhook and requires all of the following in order:

1. The assistant has read the complete normalized callback number back to the caller.
2. The assistant has separately asked permission to save that number for appointment-related contact.
3. A later caller transcript message is an explicit affirmative response to that permission question.

If the transcript is missing, the number was not read back, the permission question was not asked, or the caller did not clearly agree afterward, the booking fails closed before any side effect. The transcript is inspected in memory for that webhook request and is not written to Supabase by Febily. Vapi's artifact plan and retention settings still govern Vapi-side artifact handling; review those settings and disclose transcript processing in the applicable privacy notice before Production.
### Cloudflare Staging Vapi assistant migration configuration

The current Staging host is the Cloudflare Worker `febily-staging-preview` with `APP_DEPLOYMENT_ENV=staging` and `APP_BASE_URL=https://febily-staging-preview.hmmshut.workers.dev`. The deployment environment resolver recognizes `staging` as a first-class non-Production environment. Vapi Calendar and usage webhook generation accepts only that exact Staging Worker hostname when in Staging; arbitrary `workers.dev` hosts are rejected.

For the guarded migration only, set these on the **Staging Worker**:
- `VAPI_ORG_ID` and `VAPI_TEMPLATE_ASSISTANT_ID` for the same new Vapi organization.
- `VAPI_ASSISTANT_MIGRATION_ENABLED=true`.
- `VAPI_CALENDAR_TOOL_CREDENTIAL_ID` and secret `VAPI_CALENDAR_TOOL_TOKEN` for the matching Vapi Bearer custom credential.
- Keep `VAPI_CALENDAR_TOOLS_ENABLED=false`, `VAPI_PROVISIONING_ENABLED=false`, `VAPI_LAUNCH_ENABLED=false`, phone-launch flags false, and reservation Cron false during migration. The migration may include Calendar tools in the new assistant payload without enabling live tool dispatch in the Worker.
- After a business is linked to an assistant whose organization and `febilyBusinessId` metadata have been verified, the Cloudflare Staging deployment sets `VAPI_PROFILE_SYNC_ENABLED=true`. This permits the authenticated owner to sync the existing assistant's saved prompt, tool schemas, and webhook configuration. It does **not** enable new assistant provisioning, migration, Calendar tool dispatch, browser voice, or phone routing. The Production deployment explicitly sets this flag to false.
- For the single owner-approved controlled Staging browser booking acceptance, the Staging deployment may set `VAPI_CALENDAR_TOOLS_ENABLED=true` after the assistant sync and the business's own connected availability and appointments calendars are verified. The Staging calendar endpoint separately requires its Bearer credential and verifies the assistant/business mapping, subscription, and booking consent. Production explicitly sets `VAPI_CALENDAR_TOOLS_ENABLED=false`. Keep the acceptance to one browser session; do not use PSTN or start exploratory calls.
- Staging browser token origins are limited to the fixed `https://febily-staging-preview.hmmshut.workers.dev` origin. Staging Paddle portal requests use Paddle Sandbox.

### Required Vapi webhook credential (one-time dashboard action)

In the Vapi staging organization:

1. Open Integrations → Server Configuration → Add Custom Credential.
2. Choose Bearer Token.
3. Set the header name to `Authorization` and leave Include Bearer Prefix enabled.
4. Generate a strong random token locally. Use the same token in the Vapi credential and as the Vercel Preview secret `VAPI_CALENDAR_TOOL_TOKEN`.
5. Save the credential and copy its credential ID into Vercel Preview as `VAPI_CALENDAR_TOOL_CREDENTIAL_ID`.

Do not paste the token into chat, GitHub, SQL, or a `VITE_*` variable. Do not reuse the Febily Paddle webhook token or Google OAuth client secret.

### Required Vercel Preview variables

- `VAPI_CALENDAR_TOOLS_ENABLED=true` (Config; Preview only)
- `VAPI_CALENDAR_TOOL_CREDENTIAL_ID` (Config; the ID of the Vapi Custom Credential)
- `VAPI_CALENDAR_TOOL_TOKEN` (Secret; same token stored in the Vapi Custom Credential)
- `VAPI_PRIVATE_KEY` and `VAPI_ORG_ID` from the same Vapi organization
- Existing `SUPABASE_URL` and `SUPABASE_SECRET_KEY`
- Existing `GOOGLE_OAUTH_CLIENT_ID`, `GOOGLE_OAUTH_CLIENT_SECRET`, `GOOGLE_OAUTH_REDIRECT_URI`, and `GOOGLE_TOKEN_ENCRYPTION_KEY`
- Existing `APP_BASE_URL`; Preview Function tools use Vercel's exact runtime deployment hostname when available.

Keep all new calendar-tool variables scoped to Preview. Do not enable tools in Production while the staging test matrix is incomplete. `VAPI_LAUNCH_ENABLED` must remain false in Production.

### Business profile requirements

Every service that can be booked must have an explicit duration. For example, a profile can list `Haircut - $25 - 30 minutes` and `Beard trim - $15 - 15 minutes`. Those are examples only; use the business's actual prices and service durations. The booking API does not guess a missing duration. Opening hours must also be configured for each operating day, and the business timezone must be a valid IANA timezone.

### Activating the tools for the staging assistant

After the migration and Preview variables are configured, open the signed-in business account's `/receptionist` page and click Sync saved business details. This updates the existing assistant with the current saved profile, then adds the three calendar tools only if the Google Calendar refresh token can be decrypted and refreshed and the Vapi webhook credential configuration is present.

A newly provisioned business assistant receives the same tools automatically when those checks pass. If any check fails, the generated prompt continues to say that booking is disabled.

### Calendar timezone and service parsing regression coverage

The pure helper `src/lib/calendar-time.ts` contains the business-local date/time, opening-hours, and service-duration parsing used by the Calendar tools. The automated `tests/calendar-time.test.mjs` suite runs through `npm run test:webhooks` and covers:
- Los Angeles summer time conversion, a spring DST gap, and a fall DST fold;
- a non-hour UTC offset (`Asia/Kathmandu`);
- business-local day boundaries across 23-hour and 25-hour DST days;
- preserving hyphenated service names while removing a trailing price from service text;
- rejecting missing or out-of-range service durations; and
- enforcing opening hours through the full service duration.

This is pure unit coverage. It does not connect to Google, make an OAuth request, read a live calendar, or replace the live Staging booking tests below.

### Required staging tests before customer activation

1. Query slots for a date with no events and compare the result against the selected Google Calendar.
2. Add an overlapping event directly in Google Calendar and confirm the slot disappears.
3. Check an exact time and confirm the API returns available only when it is inside business opening hours and the calendar is free.
4. Book a test appointment and verify the event appears in the selected calendar with the business timezone.
5. Attempt the same tool call again and confirm no duplicate event is created.
6. Attempt two overlapping bookings at once and confirm only one can reserve the time.
7. Confirm that a different assistant cannot read or write this business's calendar.
8. Test missing service duration, closed days, invalid timezone, daylight-saving gaps/folds, expired subscriptions, revoked Google authorization, and Vapi authentication failures.

Do not enable customer-facing booking or Production launch until these tests pass. The older n8n demo workflow is not a customer tenant calendar and is not used by these new tools.


## Customer AI-minute metering (staging)

Browser voice sessions are metered against the single verified Paddle subscription linked to the signed-in business.

Apply all three migrations to the **Preview/staging Supabase project only**, in filename order:

1. \`supabase/migrations/20261211000000_vapi_call_usage_metering.sql\`
2. \`supabase/migrations/20261211000100_vapi_call_reservations.sql\`
3. `supabase/migrations/20261211000200_vapi_call_reservation_release.sql`

The first migration stores Vapi call durations once per call ID, creates a service-role-only usage ledger, and stores the Paddle billing-period start. Existing monthly subscription rows are backfilled from their stored period end; subsequent Paddle subscription webhooks persist the exact \`current_billing_period.starts_at\` value.

The second migration creates short-lived, atomic voice-minute reservations. The token endpoint reserves up to 10 minutes before issuing a browser token. PostgreSQL locks the subscription row while counting completed usage and unexpired reservations, so two browser tabs cannot reserve the same remaining minutes. The token endpoint returns the reservation ID and its 600-second limit to the browser. The Web SDK call uses only the documented `assistantOverrides.variableValues` field to pass the reservation ID; it does not attempt to override `maxDurationSeconds` on the restricted public JWT. The saved business assistant itself is configured and verified with `maxDurationSeconds=600`. Reservations that never reach `assistant.started` expire automatically. Once a call becomes active, its reservation remains held until the authenticated `end-of-call-report` is settled; a missing report is fail-closed and requires support reconciliation rather than silently returning minutes.

New assistants are configured with the existing authenticated Vapi server credential and receive \`assistant.started\` plus \`end-of-call-report\` messages. Profile sync applies this configuration to an existing dedicated assistant. The usage endpoint validates the Vapi organization and the assistant's \`febilyBusinessId\` metadata, records call start/end/duration and provider cost without storing the transcript, and settles the reservation. The unique Vapi call ID prevents duplicate webhook deliveries from charging minutes twice.

Plan allowances are resolved from the existing Paddle price-ID environment variables:
- Starter: 120 minutes per billing period.
- Growth: 450 minutes per billing period.
- Premium: 900 minutes per billing period.

A missing or unknown plan price, billing period, usage ledger, or reservation RPC fails closed: the browser receives no voice token. No overage billing is introduced; once included minutes are exhausted or reserved by another active browser session, a new session is refused until the next Paddle renewal period.

**Provider-cost distinction:** Vapi still bills the Febily Vapi organization/wallet for the underlying AI call. This feature records and enforces the customer's included Febily minutes; it does not move provider charges to a customer's separate Vapi account or create Paddle usage-based overage charges.

## Inbound phone calls: pre-call customer-minute metering (Preview only)

The inbound phone path now uses the same included-minute ledger and reservation table as the browser voice path, but reserves minutes **before** Vapi starts the assistant:

1. `business_vapi_phone_numbers` maps one Vapi phone-number ID and E.164 number to exactly one Febily business. Only active mappings can route calls; the table is service-role-only. The first release supports one active number per business.
2. During Vapi's `assistant-request`, the server authenticates the existing Vapi Bearer Custom Credential and checks the Vapi organization and call ID.
3. A single PostgreSQL RPC resolves the active number mapping, verifies the business has one active/unexpired Paddle subscription, maps its configured Paddle price ID to 120 / 450 / 900 minutes, locks that subscription row, and reserves a fixed 600 seconds. If at least 600 unreserved seconds are not available, the call is rejected. It is idempotent by Vapi call ID.
4. Febily returns only the verified saved `assistantId`. Every provisioned or synced business assistant has a saved `maxDurationSeconds=600`, which the phone-connection route verifies before enabling the number; the inbound reservation RPC reserves exactly 600 seconds and the handler rejects any other duration. This deliberately relies on the saved assistant setting rather than an undocumented `assistantOverrides.maxDurationSeconds` field. The reservation is keyed by Vapi's server-generated call ID in PostgreSQL, so the `assistant.started` and `end-of-call-report` usage webhook can resolve it without trusting model-controlled arguments. If the number is not linked, the plan/period cannot be verified, or fewer than 600 unreserved seconds remain, Febily returns a spoken error and does not return an assistant ID.
5. The assistant's existing `assistant.started` and `end-of-call-report` webhooks activate and settle that same reservation. Usage is recorded once per call ID. A delayed end-of-call report also attempts to activate the reservation before settlement. Vapi notes that the end-of-call report's embedded `call` object can be incomplete. The usage handler therefore accepts the assistant ID from the companion assistant object when present and retrieves the full call record from Vapi if either the assistant ID or call type is missing. It uses that authoritative record for reservation metadata and missing call metadata. For billing, the end-of-call report's event-level `startedAt`, `endedAt`, and `cost` are preferred, with the retrieved call record used only as a fallback when a field is absent; any reported or retrieved organization mismatch is still rejected.

Vapi requires an `assistant-request` response within 7.5 seconds. The endpoint uses one Supabase RPC with a 5.5-second abort deadline, leaving time for response serialization and network jitter, and does not call Vapi's API in that time-critical path. A timed-out or ambiguous request fails closed. Vapi does not retry `assistant-request` messages, even when a backoff plan is configured. The shared webhook configuration enables exponential retries for eligible server events (three total attempts), so the reservation and settlement handlers remain idempotent by call ID. The phone-number server uses the existing Preview Custom Credential and the existing Preview webhook-protection bypass URL; no new secret or API key is required. The provisioned assistant already uses `/api/vapi/usage` for `assistant.started` and `end-of-call-report`. Vapi can prefer the assistant-level server URL over the phone-number URL, so both resources intentionally point to the same `/api/vapi/usage` dispatcher. That route handles `assistant-request` first, then continues with usage-event processing; do not split these message types across different URLs or the pre-call reservation may be bypassed.

**Routing detail:** the phone-number configuration deliberately stores `assistantId: null` and `squadId: null`. That is what causes Vapi to send the dynamic `assistant-request` to `phoneNumber.server.url`; the request is not added to `assistant.serverMessages` (it is not a selectable value in Vapi's `AssistantServerMessages` enum). After Febily returns the verified saved assistant ID, the assistant-level `server.url` receives the configured lifecycle events `assistant.started` and `end-of-call-report`. Both server configurations use the same dispatcher URL and existing Preview credential, so authentication and event handling remain consistent across the selection and call-lifecycle phases.

### Required Preview migration

Apply this migration to the **Preview/staging Supabase project only**, after all three existing browser metering migrations in filename order:

`supabase/migrations/20261211000300_vapi_inbound_phone_metering.sql`

After migration 003, apply these in order:

- `supabase/migrations/20261211000400_vapi_call_usage_atomic_settlement.sql`
- `supabase/migrations/20261211000500_vapi_duplicate_usage_integrity.sql`
- `supabase/migrations/20261213000100_vapi_inbound_reservation_release.sql`
- `supabase/migrations/20261213000200_atomic_paddle_billing_period.sql`
- `supabase/migrations/20261213000300_require_current_billing_period_start.sql`
- `supabase/migrations/20261213000400_require_current_period_for_booking_holds.sql`

Do not apply these migrations to Production. Migration 003 creates the phone-number mapping table, a one-active-number-per-business constraint, and the service-role-only `reserve_vapi_inbound_call_minutes` RPC. The RPC derives plan minutes from the server-configured Paddle price IDs; it does not accept a customer-supplied business ID, subscription ID, assistant ID, or minute allowance. Migration 004 records the end-of-call usage row and settles the associated reservation in one database transaction, so a failure cannot leave only one of those two changes committed. The settlement uses the billing-period snapshot saved in the reservation, including when a call ends after a subscription renewal. Migration 005 preserves atomic settlement and rejects a duplicate call ID when its timestamps, duration, billing-period boundaries, provider cost, or call type differs from the first stored report. Migration 005 is a follow-up to migration 004, so it must be applied after 004 even if 004 has already been applied to staging. Migration 006 adds a service-role-only cleanup RPC for a reservation that was created but whose inbound assistant-request handler could not return a valid assistant response. It changes only reservations still in `reserved` state; active and recorded calls remain held for normal settlement. After applying migration 006, run the rollback-only verification script `supabase/tests/20261213000100_vapi_inbound_reservation_release_test.sql` in the Febily-Staging SQL Editor. It verifies that a `reserved` inbound call can be released once, a repeat release returns false, and an `active` call cannot be released. Migration 007 moves Paddle subscription status, price, event ordering, and both current billing-period boundaries into the same database RPC. This avoids a partial renewal update where the status/end commits but the separate period-start write fails and a retry is then classified as stale. A null period start preserves the last known start for paused/canceled events. After applying migration 007, run `supabase/tests/20261213000200_paddle_billing_period_atomicity_test.sql` in Febily-Staging. It verifies a renewal start/end commit together and a stale replay cannot overwrite those values. Migration 008 adds the `current_period_start <= now()` requirement to the browser reservation RPC, matching the inbound-phone path, so neither voice path can reserve against a billing period that has not started. After applying migration 008, run `supabase/tests/20261213000300_future_billing_period_reservation_test.sql` in Febily-Staging. It temporarily moves a staging subscription start into the future, verifies both browser and inbound reservations are rejected, confirms no reservation rows are created, and rolls the subscription update back. Migration 009, `20261213000400_require_current_period_for_booking_holds.sql`, adds the same already-started-period requirement to the Calendar booking-hold RPC itself. After applying it, run `supabase/tests/20261213000500_future_booking_period_rejection_test.sql`; it temporarily moves the staging period start into the future and verifies the Calendar RPC returns `subscription_not_eligible` without creating a hold, then rolls back. Migration 010, `supabase/migrations/20261216000100_paddle_transaction_event_ordering.sql`, adds `subscriptions.paddle_transaction_event_occurred_at`. The Paddle webhook now compares this timestamp atomically before replacing `paddle_transaction_id`, preventing late or replayed older transaction events from overwriting a newer transaction reference. After applying migration 010 in Febily-Staging, run `supabase/tests/20261216000100_paddle_transaction_event_ordering_test.sql`; it verifies initial transaction-reference capture, a newer reference replacing an older one, late older and equal-timestamp events being rejected, and a delayed `subscription.created` event not overwriting a later payment reference. The test uses synthetic IDs and ends with `ROLLBACK`; it does not call Paddle. **Staging execution confirmed on December 16, 2026:** the migration completed with `Success. No rows returned`. The regression query returned one row with all six assertions `true` (`first_reference_applied`, `newer_reference_applied`, `older_event_rejected`, `equal_timestamp_rejected`, `delayed_creation_event_cannot_overwrite_newer_reference`, and `final_reference_is_newest`). The test ends with `ROLLBACK`; no permanent test-row mutation was retained. The duplicate-usage verification remains separate: `supabase/tests/20261211000500_vapi_duplicate_usage_integrity_test.sql` verifies the first report is recorded, an identical retry is classified as duplicate, a conflicting report is rejected, only one usage row remains, and settlement privileges are limited to `service_role`. The inbound reservation replay test is `supabase/tests/20261211000300_vapi_inbound_reservation_replay_test.sql`; it verifies the same call ID reuses one reservation and mismatched phone identity is rejected. The Calendar booking-hold lifecycle test is `supabase/tests/20261116000000_business_calendar_booking_holds_test.sql`; it verifies idempotency, overlap/owner rejection, consent-gated contact storage, completion/release replay, and RPC grants. The Paddle ownership/webhook test is `supabase/tests/20261213000400_paddle_webhook_idempotency_owner_test.sql`; it verifies verified-owner enforcement, stale and wrong-owner event handling, duplicate/retry claims, and ledger/RPC grants. All scripts roll back their temporary data.

### Required Preview flag

Add the following Vercel environment variable in **Preview only**:

- `VAPI_PHONE_LAUNCH_ENABLED=true` (Config)

Keep it unset or false in Production. Preview connection requires the existing `VAPI_PRIVATE_KEY` / `VAPI_ORG_ID`, the calendar webhook credential settings, and a provisioned business assistant. Production connection additionally requires both `VAPI_PHONE_LAUNCH_ENABLED=true` and `VAPI_PRODUCTION_PHONE_LAUNCH_ENABLED=true`; keep both Production switches unset/false until final sign-off. `VAPI_PROVISIONING_ENABLED` controls creation of new assistants; it is not a separate prerequisite for connecting an already-provisioned assistant. Redeploy the Preview branch after adding the flag.


**Rollback-only phone mapping tenant-isolation test:** `supabase/tests/20261216000200_vapi_phone_mapping_tenant_isolation_test.sql` verifies that the existing Apex mapping cannot be claimed by the QA business using either the same Vapi phone ID or the same E.164 number; Apex cannot activate a second number; and the separate QA business can have its own active mapping at the same time. The test uses one synthetic QA mapping, does not call Vapi/Paddle, preserves the existing Apex mapping, and ends with `ROLLBACK`. Run in Febily-Staging only after migration 003; never run it in Production.

### Phone-number allocation and tenant ownership

The current Staging phone ID `7e3c71ba-2e62-43f5-a923-fd12ac93c1cc` (`+15413200014`) is actively mapped to **Apex Style Studio**, not **Febily Sandbox QA Salon**. Keep that mapping intact. The connection API intentionally rejects reassignment to another business; do not bypass this with SQL updates or manual Vapi routing edits.

Vapi's current Usage Only package lists one included Vapi phone number; Core lists five and Pro lists ten. The existing Vapi-managed Staging number is already assigned to Apex Style Studio. The free-number guide describes this one included number as a Vapi-managed number, while a separate guide documents importing Twilio numbers. However, neither the pricing table nor the subscription-capacity guide explicitly says whether an imported Twilio number consumes the package's included Vapi-phone-number allowance, or whether that allowance is measured across the subscription or per organization. Keep both points unresolved until Vapi confirms them. These packages do not remove usage-based call billing. Vapi also documents that creating an additional free Vapi-managed number may require a payment method. Do not create/import a number or upgrade a package until the entitlement and total cost are established and the operator separately approves it.

### Connect an existing Vapi phone number

After the migration has succeeded and the Preview deployment is Ready:

1. Open the signed-in business's `/setup` page.
2. In **Vapi phone number**, paste the ID of an existing active number from Vapi → Phone Numbers. Do not paste its public phone number, API key, or credential token.
3. Click **Connect Vapi phone number**.

The authenticated endpoint checks that the phone number belongs to the configured Vapi organization, verifies the saved assistant belongs to this Febily business, and refuses numbers assigned to a different assistant, any squad/workflow, a different webhook URL/credential, or another business. An existing webhook is reused only when its HTTPS address, exact `/api/vapi/usage` path, allowed query string, and Febily credential match exactly; a different branch Preview URL is not automatically rewritten and requires explicit review in Vapi. Because Vapi prefers the assistant-level Server URL over the phone-number Server URL, the endpoint also verifies the existing assistant-level URL, credential ID, and `assistant.started` / `end-of-call-report` subscriptions before marking the number connected. The profile-sync endpoint verifies the same settings after its PATCH succeeds. The Vapi phone-number PATCH request includes the provider discriminator required by the provider-specific update schema. If the number is already assigned to this same business assistant, the endpoint clears that fixed assignment so pre-call metering runs. It then installs the server URL and existing credential ID only when no conflicting server URL is already configured, verifies Vapi's response, and only then activates the database mapping. A failed setup leaves the mapping disabled (fail-closed).

The first release permits one active Vapi phone number per business. Connecting another requires disabling the previous mapping through a controlled management flow; do not manually attach a second number to the assistant.

### Limits and provider billing

Phone calls are admitted only when at least 10 unreserved minutes remain and are capped by the assistant's saved 10-minute maximum. After the call, only the actual duration is recorded against the customer's current Paddle billing period; the unused part of the reservation is released back to the customer's available allowance. Unstarted reservations expire; active reservations remain held if the usage report is missing, so support must reconcile them before releasing minutes. There is no overage billing.

**Provider-cost distinction:** this meters the customer's included Febily minutes; it does **not** move Vapi or telephony provider charges to a customer's own Vapi wallet. Vapi still bills the Febily Vapi organization/wallet for the underlying AI and phone usage. A rejected `assistant-request` prevents the AI assistant from starting, but the phone provider may still charge for call routing/telephony.

Do not enable Production phone-number routing until the Preview migration, connection flow, live inbound PSTN delivery and call-start reservation and usage settlement (now verified once in Preview), exhausted-balance rejection, duplicate webhook handling, stale-call recovery, and cross-business isolation have all been verified. Production additionally needs both launch flags and the canonical Production webhook URL. Do not connect a real customer number for this staging test.

### First controlled inbound verification (Preview only)

This is the final integration check; database simulations and a Ready deployment do not replace it. Do not perform it until the operator explicitly accepts the carrier and Vapi call charges.

1. In Vapi Dashboard, open **Logs → Webhooks** before the test so the delivery log is ready.
2. Call the connected staging number from a phone controlled by the operator. Keep the first call brief and do not use a customer number.
3. Confirm the `assistant-request` delivery is accepted and completes comfortably inside the fixed 7.5-second deadline. Its response must select the saved assistant for the mapped business; a denied call should return a spoken `error` and must not start the assistant.
4. Confirm an `assistant.started` delivery returns 2xx and binds the call ID to the pre-call reservation.
5. End the call, then confirm `end-of-call-report` returns 2xx. Vapi sends this report after post-call processing; retry deliveries must be harmless. An identical duplicate report must return an idempotent duplicate result; a conflicting report that reuses the call ID with a different duration or timestamps must be rejected without altering the first usage row or releasing the reservation differently.
6. In the Preview/staging Supabase project, look up that exact Vapi call ID in `vapi_call_usage` and `vapi_call_reservations`. There must be exactly one usage row and one reservation in `recorded` state, with business, subscription, and billing-period identifiers matching the reservation snapshot.
7. Verify the Vapi Webhook Logs show no authentication, Vercel protection, or timeout errors. Inspect Vercel Preview function logs for any `[vapi-assistant-request]` or `[vapi-usage]` errors.

Do not use the Vapi Dashboard **Test** button for this free Vapi number: that panel is for placing outbound calls, while free Vapi numbers support inbound calls only. Do not enable Production phone routing after a successful staging call; Production requires a separate release review.

The existing Apex Staging assistant has already been synced after the final privacy artifact policy and webhook settings were deployed. Do not repeat that sync. For a future assistant provisioned before a material profile/webhook/privacy change, use **Sync saved business details** once and confirm the success message. Do not place a phone test call as part of this setup; keep Production phone routing disabled until the release gates are complete.


Webhook retry policy: transient 5xx/network failures use exponential backoff; 400, 401, 403, 404 and 409 are excluded because they indicate invalid payloads or terminal identity/billing conflicts.

## December 31, 2026 — callback consent, international callback numbers, and browser startup diagnostics

- The callback consent verifier accepts a natural affirmative plus a short booking instruction (for example, “Yes, book it”) only when it is the immediate answer to the standalone callback-storage permission question or the booking-detail read-back. A booking instruction without a leading affirmative is not consent. A refusal, condition, or broader-purpose request still fails closed.
- A caller may use a US/NANP number (10 digits, optional `+1`) or a complete international E.164 number with an explicit `+` country calling code. Unprefixed 10-digit numbers remain US/NANP by default for US-serving businesses; the assistant must never infer an international country from accent, location, or other context. International numbers are syntax/length checked but not proven active or assigned.
- Browser receptionist startup now refuses to begin when its tab is already hidden, displays a foreground-tab reminder, and records whether the tab was backgrounded before Vapi confirmed connection. Vapi error events are surfaced as sanitized diagnostics; credentials and authorization values are redacted.
- These changes are code-only. They do not enable or alter Production voice, phone routing, provisioning, Calendar dispatch, or Cron. Do not perform another paid browser session solely to repeat the same flow; use the next owner-approved Staging attempt only after the PR is merged and deployed.


## December 31, 2026 — contextual natural-language callback permission

- The assistant now asks one clear standalone question: “Is it okay if we keep this number only to contact you about this appointment?”
- The server interprets the customer's next reply in that question context, accepting everyday affirmative constructions such as “that's fine,” “sounds good,” “go for it,” “no issue,” “by all means,” and equivalent direct agreement. Customers do not need to say “consent”, “save”, or “store”.
- Hesitation, ambiguity, questions, conditional permission, or refusal still fail closed. A yes followed by a limitation or refusal is not permission. The exact booking-detail confirmation and full callback-number read-back remain separate requirements.


## December 31, 2026 — expanded contextual spoken affirmative coverage

- Callback permission is evaluated as the caller's answer to a preceding standalone appointment-only permission question (or a required booking-detail recap), not as an isolated keyword.
- The recognition matrix covers casual US English, filler-prefixed answers, contractions, indirect agreement, common ASR spellings, negative-looking affirmative idioms such as “no problem” and “I don't mind”, and common short Spanish, French, German, Portuguese and Hindi affirmative forms.
- The examples are regression fixtures, not a required script and not an exhaustive dictionary. Refusals, uncertainty, unrelated answers, questions, sarcasm/dismissive “whatever”, broad-purpose requests, and affirmative-plus-condition/refusal combinations remain rejected. Common multilingual contrast/refusal words are checked after affirmative idioms so “no problem, but don't keep it” cannot pass.
- No new model provider or per-call classification API was added. The existing server-side transcript gate remains deterministic and does not send customer transcripts to another AI provider or add inference charges. This is broader natural-language pattern coverage, not a claim that a finite rule set understands every sentence or language.

## December 31, 2026 — affirmative reply with a short follow-up question

- A caller can give clear appointment-only permission and immediately ask a harmless next-step question (for example, “Yeah, I approve. Now what?”). The verifier recognizes only a short allowlisted follow-up at the end and evaluates the affirmative part itself.
- A second question, an affirmative followed by a condition/refusal, or an unrelated/ambiguous question continues to fail closed. The assistant prompt tells Riley to preserve the clear affirmative and answer the short follow-up naturally.
