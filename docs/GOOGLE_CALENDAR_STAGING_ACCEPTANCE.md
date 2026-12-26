# Google Calendar Staging provider acceptance

**Status:** **completed in Staging on December 24, 2026** — fresh OAuth connect, Google grant revocation on disconnect, Google account Linked apps absence, and fresh OAuth reconnect all passed for the dedicated test identity. The separate Production OAuth app was not used.
**Staging migration:** 20261224063143_google_calendar_connection_generation_fencing.sql (the SQL originally requested as 20261224000100).  
**Current PR:** [#1 — Secure Paddle subscription ownership and receptionist access](https://github.com/jaingagan364-web/lyrex-code-uploader/pull/1).

## Why this test must be isolated

Staging currently contains three real business Calendar connections and 31 OAuth state records. Do not disconnect, reconnect, replace, or use any of those connections as test fixtures. The destructive SQL behavior test is restricted to the named disposable PostgreSQL databases and is not a Staging test.

Google's OAuth revocation documentation states that revoking a token removes all OAuth scopes previously granted to the Google Cloud project and invalidates issued access and refresh tokens for clients registered under that project. Revocation may take time to become fully effective. See the [official Google OAuth web-server documentation](https://developers.google.com/identity/protocols/oauth2/web-server?hl=en#token-revocation).

**Staging and Production OAuth projects are separate:** read-only Vercel environment inspection found the Preview Google OAuth client ID uses project-number prefix `143071881926`, while the Production client ID uses `220719061400`. The client IDs and project-number prefixes differ; the provider test must use only the Preview/Staging client. No Production OAuth client or environment variable should be changed. This avoids invoking the Production project during the Staging revocation test, but the Staging project must still be checked for unrelated apps/clients before revocation.

The owner created `jaxrale@gmail.com` as the dedicated Google test account and added it to the Staging OAuth Test users list. It is also the confirmed Febily Staging login identity. The Paddle checkout's billing/receipt email was `zenitofficial04@gmail.com`; this separate receipt address does not affect the Febily login, subscription ownership, or Google OAuth identity. No account password or OAuth credential belongs in the test record.

Therefore:
- Use a newly created, dedicated Google test account with no personal, work, or customer data.
- Before testing revocation, verify the Google Cloud project used by the Staging OAuth client is dedicated to Febily and is not shared by unrelated applications or clients. If that cannot be verified, do not invoke programmatic revocation.
- Do not use the owner's everyday Google account or any account whose access to other applications must remain intact.
- Never copy refresh tokens, authorization codes, client secrets, or the downloaded account export into chat, GitHub, screenshots, or test reports.

## Preconditions

**Disposable Febily Staging owner/business and Sandbox subscription created — December 24, 2026:** the dedicated Google test email `jaxrale@gmail.com` is a confirmed Febily Staging user who accepted Terms `2026-12-24-v4` and Privacy `2026-12-24-v3`. The user owns exactly one synthetic business: `Febily Sandbox QA Salon` (business ID `73812861-66df-4b73-90db-8ce69d1220ad`), timezone `America/Los_Angeles`, with service `Haircut - $25 - 30 minutes`. A Paddle Sandbox Starter checkout completed with billing/receipt email `zenitofficial04@gmail.com`; this email differs from the Febily login and does not affect subscription ownership. Read-only Staging verification shows one `active` subscription with a Paddle subscription ID, linked to this exact business, with current period December 24, 2026 through January 24, 2027. The `customer.created`, `transaction.paid`, `subscription.created`, `subscription.activated`, and `transaction.completed` webhook events all reached `processed` with zero attempts and no recorded errors. The complete Google Calendar connect → disconnect/revocation → Linked apps absence → fresh reconnect lifecycle passed; final state is one connected `primary` calendar row for this test business, with four scopes, a fresh verification timestamp, and no error. No Live payment occurred.

**Designated non-call Staging verification business:** the synthetic business name and receptionist instructions now match the release branch's Staging-only verification guard. The exact instructions include `This is a test business for Febily sandbox billing verification.` and `Do not initiate or receive real customer phone calls.` This enables only the fictional callback fixture `202-555-0143` for Staging booking verification; it does not enable or permit real phone calls, customer traffic, or Production behavior.

**Paddle Sandbox is configured and checkout verified:** Vercel Preview uses `VITE_PADDLE_ENVIRONMENT=sandbox`, a Sandbox `test_` client token, and distinct configured recurring price identifiers for all three plans. The owner confirmed the Paddle checkout visibly displayed **Test Mode**, and the Starter Sandbox transaction and subscription events were processed successfully. The subscription is active and linked to the synthetic business; no Production payment or Production environment change occurred.

**Callback routing fixed — December 24, 2026:** the owner reassigned `calendar-staging.febily.com` in Vercel to Preview branch `fix/secure-paddle-subscription-linking`. A read-only Vercel check confirms the alias now resolves to READY deployment `dpl_2ANyWjqdkrkGes2mWkqbUKqa1eHD`, built from commit `8144df6f4605ceabdd070e8da12c17593461ef1e`. That deployment contains the current callback, including the business-generation checks and `save_business_google_calendar_connection` RPC. It is application-code-equivalent to validated implementation/test head `bf91c434ceb10f979f5d8362f4aaa518fdf1aaf3`; the commit difference is documentation-only. The Vercel Preview environment is Staging-only: `SUPABASE_URL` and `VITE_SUPABASE_URL` point to project `qrffqubafezdiabydaep`, `VITE_PADDLE_ENVIRONMENT=sandbox`, `APP_BASE_URL=https://calendar-staging.febily.com`, and `GOOGLE_OAUTH_REDIRECT_URI=https://calendar-staging.febily.com/api/calendar/google/callback`. The domain returns HTTP 200. The old branch-assignment blocker is resolved. The complete Staging connect → disconnect/revocation → fresh reconnect sequence has now passed.
**Google Calendar disconnect and Google grant revocation succeeded — December 24, 2026:** the owner clicked Disconnect once and confirmed the prompt. Febily displayed “Google Calendar disconnected. Existing Google Calendar events were not deleted.” A read-only Staging database query then confirmed: zero connection rows for the test business; zero connection rows anywhere for `jaxrale@gmail.com`; account grant state `revocation_status=ready`; `revocation_generation=1`; `last_revocation_completed_at=2026-12-24 10:56:05.232456 UTC`; and no pending revocation lease. This proves the application received Google's successful revocation response and finalized its local lease. The owner then checked Google's Linked apps page; only OpenAI was listed and Febily was absent. No other business connection, Google account, or Production project was touched.
The owner then opened Google's Linked apps page while signed in as `jaxrale@gmail.com`; the December 24 screenshot shows only **OpenAI** listed and no **Febily** entry. This independently confirms that Febily is no longer listed among the account's linked apps after the successful revocation.





1. The Ready Vercel Preview must use the Staging Supabase project and have the Staging Google OAuth configuration. Confirm the exact callback URI registered in the Google Cloud Console; do not change Production OAuth settings.
2. A separate Febily Staging test owner with exactly one synthetic business and one active Paddle Sandbox subscription is already created and linked. Do not create another subscription, and do not use the Apex Style Studio owner, which already has a connected Calendar.
3. `jaxrale@gmail.com` is already listed as a test user in the Staging OAuth consent screen.
4. Confirm the test account is not already present in any business_calendar_connections row and that no other Febily business uses that test Google email.
5. Record only the synthetic business name and a test-run timestamp. Do not retain provider tokens or personal calendar event details.

## Test sequence

### A. Connect — passed

- The owner signed into the Ready Preview as the dedicated Staging test owner, reviewed the in-context disclosure and consent checkbox, and completed Google OAuth with `jaxrale@gmail.com`.
- Staging showed the Google Calendar connected message. Read-only Staging verification showed exactly one row for the test business and Google email, selected calendar `primary`, four granted scopes, a populated `last_verified_at`, and no error code.

### B. Disconnect and verify revocation — passed

- The owner clicked **Disconnect Google Calendar** once and confirmed the prompt. Febily displayed its successful disconnect message; existing Google Calendar events were not deleted.
- Read-only Staging verification showed zero remaining connection rows for the test business and zero rows for `jaxrale@gmail.com`. The account grant state was `ready`, revocation generation `1`, completion timestamp `2026-12-24 10:56:05.232456 UTC`, and no pending lease.
- The owner checked Google's Linked apps page as `jaxrale@gmail.com`; only OpenAI appeared and Febily was absent.
- No other Staging business, Google account, or Production OAuth project was touched.

### C. Reconnect with a fresh grant — passed

- After successful revocation and the Google Linked apps check, the owner completed a new OAuth flow with `jaxrale@gmail.com`.
- Staging now shows exactly one connected row for the test business, selected calendar `primary`, no error code, and a new connection/verification timestamp after the revocation completion.
- The account-wide grant state remains `ready` at generation `1`; one fresh connection row exists for this identity. No Production OAuth or billing settings changed.


### D. Same-account reauthorization with owner-resolution generation fencing — passed December 24

- As a supplemental, non-destructive Staging check after migration `20261224172604`, the owner opened Setup for the existing **Apex Style Studio** Staging business and used **Reconnect Google Calendar** with the same already-connected Google identity, `skynetvog@gmail.com`.
- The browser returned to `/setup?calendar=connected`. The page showed Google Calendar **Connected**, the same Google identity, and the selected business calendar **Apex Style Studio — America/Los_Angeles**.
- A read-only Febily-Staging query confirmed the corresponding connection row remained `connected`, with business ID `b8ffd6d4-0f48-4c64-ba66-b7152c96b09a`, the same Google identity, the saved calendar ID, and `updated_at=2026-12-24 17:43:20.282388 UTC` (23:13:20 IST). The business connection generation advanced to `1`.
- The two other Staging connection rows using the same Google identity remained `connected` and at generation `0`; their connection timestamps were unchanged. The reauthorization advanced only the target business generation and did not disconnect or revoke the shared Google grant.
- No calendar switch, booking, voice/PSTN call, Production OAuth action, or Production database change was performed. No Vapi credits were spent.
- This supplements—but does not replace—the isolated dedicated-account lifecycle in sections A–C. Appointment-booking behavior remains a separate acceptance item. Do not repeat this OAuth reauthorization absent a regression.


### F. Expired-hold first-request reconciliation ordering — fixed in release branch

- Source review found that the owner reconciliation route queried only `status='uncertain'` rows before calling the RPC that promotes expired `creating` rows. An owner opening an expired hold for the first time could therefore receive a stale 409 response until a second refresh.
- The route now calls `list_business_uncertain_calendar_bookings` first, then reads the requested uncertain hold. This preserves the same owner-scoped promotion semantics while making the first review request work correctly.
- A regression guard in `tests/google-calendar-data-use.test.mjs` asserts that the promotion RPC occurs before the uncertain-only lookup. The latest changed-TypeScript, Quality, Netlify and release-chain checks passed for the fix; the remaining SQL/mobile workflow results are tracked separately. This new route ordering is in the release branch; it is not claimed as deployed to the READY Preview until a matching deployment is confirmed.

### E. Calendar uncertain-holds schema prerequisite — applied December 25

- After separate owner approval, `20261224130000_calendar_booking_uncertain_holds.sql` was applied to Febily-Staging only. Supabase recorded server-assigned ledger version `20261225135017`.
- Read-only verification confirms the Calendar identity columns and validated constraints now exist, the eight-argument reservation RPC is present (old six-argument version absent), and the `mark_business_calendar_booking_uncertain` and `complete_business_calendar_booking` RPCs are installed with service-role-only execution.
- All 18 existing confirmed booking holds and their Google event IDs were preserved. Their new identity fields remain NULL as legacy data; no Calendar identity was inferred and no booking rows were changed.
- Rollback-only synthetic Staging database smoke tests exercised the hold lifecycle, including one full flow under `SET LOCAL ROLE service_role` (the same database role used by application RPC calls): wrong Calendar identity rejected, current identity accepted, hold claimed, uncertain status retained the overlap lock, exact-event completion was idempotent, and an expired creating lease was promoted to uncertain while keeping its overlap lock. Both transactions rolled back. A follow-up count confirmed only the original 18 confirmed rows remain, with zero creating/uncertain rows and no synthetic fixtures leaked. A separate service-role release test confirmed a stale expected Calendar generation is rejected and the exact current generation can release the old synthetic uncertain hold after the two-minute settling window. That transaction also rolled back. These tests did not contact Google or create an external event. A real appointment booking and ambiguous external-write/reconciliation acceptance have **not** been performed after this migration. Do not treat Calendar appointment booking as functionally accepted until a controlled Staging provider test is completed. No Production change was made.

## Failure handling

- If disconnect returns a retry/cleanup-pending message, stop. Do not reconnect, delete the database row manually, or revoke tokens from the Google Account UI while the Febily grant-state record is pending. Preserve the pending state for the supported retry path.
- If Google does not confirm revocation, retain the pending lease and report only the HTTP status/error code, never token contents. Do not mark revocation complete manually.
- If another active Febily business is found using the same Google test account, stop; do not revoke that account-wide grant.
- Do not simulate network failure or lease expiry against a real account. Those branches are already covered by synthetic unit/SQL tests.

## Cleanup

The connect/disconnect/reconnect acceptance is complete. Keep the final Staging test connection in place for now; do not delete the Staging test user/business or the active Sandbox subscription while the broader release review is in progress. Any later test cleanup must use an approved Staging-only method and must not issue a broad delete or cascade from Production. Keep the test evidence to timestamps, status codes, generation numbers, and booleans only.

## Current automated evidence

- Provider revoke helper tests use an injected fetch implementation and synthetic tokens. They cover HTTP success, explicit 400 invalid_token idempotency, other provider errors, network failure, and form-encoded POST body handling without contacting Google.
- Disposable PostgreSQL tests cover per-business generation fencing, stale callback rejection, shared-grant preservation, pending/completed revocation, expired lease takeover, old lease-owner rejection, and grant-state retention cleanup. The test refuses to run outside febily_full_sequence or febily_production_baseline as postgres, and also refuses populated Calendar connection tables.
- These tests do not replace the real provider acceptance above.
