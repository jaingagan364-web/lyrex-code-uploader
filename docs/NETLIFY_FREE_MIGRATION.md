# Netlify Free hosting migration — controlled trial

**Status:** controlled Netlify trial site created and deployed privately. The trial is at `https://lyrex-code-uploader.netlify.app` and is connected to `deploy/netlify-free-migration`. No Febily primary/production domain has been moved, and no Vercel Production setting has been changed.

## What this branch changes

- Uses Netlify's official `@netlify/vite-plugin-tanstack-start` adapter only when Netlify sets `NETLIFY=true`. Other builds keep the existing Lovable/Vercel configuration.
- Publishes the TanStack client output from `dist/client`, following Netlify's current TanStack Start deployment guide.
- Adds a Netlify Scheduled Function that calls the existing, authenticated Febily reservation-reconciliation API every 30 minutes.
- Keeps the Netlify schedule **disabled by default** with `APP_NETLIFY_CRON_ENABLED`. The handler also requires `APP_DEPLOYMENT_ENV=production`, so even an accidental Preview enable switch cannot reconcile Staging reservations. It must only be enabled after cutover and after the old Vercel schedule is disabled.
- Adds a provider-neutral deployment-context helper. Existing Vercel Preview/Production behavior remains supported.
- Keeps Netlify Deploy Preview Vapi callback registration disabled until URL protection and callback routing have been tested.
- Allows only the configured canonical Netlify `.netlify.app` origin in the Vapi browser-token allowlist when the app deployment context is explicitly `preview`; existing Vercel Preview origins and production allowlists remain unchanged.

## Current controlled-trial state (21 December 2026)

The trial site exists and is deployed, but its Netlify site access is currently **Private**. Its public-facing Netlify hostname is not the Febily production domain. Do not change DNS, make the site public, publish a production version, or move traffic without the owner's explicit approval.

### Confirmed entered in Netlify

The owner has entered the following values through the Netlify site UI; secret values are masked and must not be copied into GitHub or chat:

- `APP_DEPLOYMENT_ENV` set to the safe `preview` application context for this trial.
- `APP_BASE_URL` set to the Netlify trial origin, `https://lyrex-code-uploader.netlify.app`.
- `APP_NETLIFY_CRON_ENABLED` set to `false`; the Netlify scheduled function must remain dormant while Vercel Production owns the existing schedule.
- `CRON_SECRET` set as a protected runtime secret.
- Supabase project URL, publishable key, and server secret key entered for the existing Staging project. The Netlify trial intentionally shares that Staging database; never substitute the Production project.
- Paddle Sandbox client token, Sandbox environment, Starter/Growth/Premium Sandbox price IDs, a dedicated Sandbox API key, and a separate `PADDLE_IDENTITY_SIGNING_SECRET` entered. The Sandbox API key was limited to Customer Portal Sessions: Write.
- The Paddle webhook handler on the private Netlify trial still requires a separate `PADDLE_NETLIFY_CALLBACKS_ENABLED=true` opt-in and a Functions-scoped signing secret; keep the opt-in absent/false and do not copy the Preview secret into Netlify during this trial. A masked `PADDLE_WEBHOOK_SECRET` remains in the Vercel **Preview** scope and was not decrypted or copied. **Staging Sandbox delivery has since been verified through the separate Vercel callback-only hostname `hooks-staging.febily.com`**, not through Netlify: the active Sandbox destination returned HTTP 200 with `received: true` and `processed: true`. Direct delivery to the private Netlify site remains unverified and blocked by its visibility setting.

### Deliberately not enabled

- The Google callback handler also requires a separate `GOOGLE_NETLIFY_CALLBACKS_ENABLED=true` opt-in on Netlify; keep it absent/false during the private hosting trial.
- Google Calendar connection on Netlify remains disabled because `GOOGLE_CALENDAR_CONNECT_ENABLED` is not set to the exact string `true` and the original `GOOGLE_TOKEN_ENCRYPTION_KEY` has not been transferred to Netlify. A masked copy of that original key remains in Vercel **Preview**; it was not decrypted, exposed, or rotated. Do not generate a replacement because existing Staging refresh tokens may depend on the original. The Staging Google OAuth client now includes `https://hooks-staging.febily.com/api/calendar/google/callback` alongside its existing `calendar-staging.febily.com` callback. This is redirect configuration evidence only; no new OAuth consent flow or calendar mutation was performed during callback-host activation. Keep Google Calendar on the existing Vercel Preview path until any Netlify key transfer and direct callback plan are separately approved.
- The Vapi usage, assistant-request, and calendar-tools callback handlers all require the separate `VAPI_NETLIFY_CALLBACKS_ENABLED=true` opt-in on Netlify; keep it absent/false during the private hosting trial. Vapi phone launch, provisioning, calendar tools, and call launch must stay disabled on Netlify. No phone-number import, purchase, or customer call is permitted during the hosting trial.
- Netlify's scheduled reconciliation remains disabled. Do not enable it until Vercel Production's existing schedule is deliberately disabled as part of an approved cutover.

### Private-site integration limitation

A private Netlify site is suitable for owner-only visual/build checks, but external provider callbacks and webhook delivery cannot be assumed to work through its access protection. Netlify's current credit-based Free plan uses project visibility: a private project requires Netlify team login, and on Free/Personal only the Team Owner can view it. Netlify Functions receive the authenticated team-user context only after Netlify verifies the login. The callback gate detects the Netlify Function runtime through its read-only `SITE_ID` variable; `NETLIFY=true` is build-only and is not used by deployed Functions. Netlify's official Project visibility documentation is explicit: a private project is unreachable to unauthenticated requests, third-party webhooks are a known affected pattern, and receiving those webhooks requires the project to be public. This is a project-wide access boundary; there is no documented per-route anonymous webhook exception. Therefore Paddle webhooks and Google OAuth callbacks are blocked from direct delivery while this project remains private. Netlify's documentation says making the project public exposes its production deploy to anyone or any bot with the URL; previews remain private unless their visibility is also changed. Do not make the site public just to clear a setup warning. A narrow callback-only Vercel Preview ingress has since been implemented and verified for Staging as documented below. It runs the callback handlers on Vercel Preview itself; it does not proxy requests into the private Netlify site. A read-only Vercel Preview inventory on December 21, 2026 showed that its existing `APP_BASE_URL` and `GOOGLE_OAUTH_REDIRECT_URI` point to `https://calendar-staging.febily.com`. A Vercel deployment lookup resolved that custom alias to deployment commit `cd10072d471abb8ee3accbf9608acbedf1e96d0a` on branch `feat/business-owner-dashboard-v2`, not to the current `deploy/netlify-free-migration` head. The Preview environment inventory did not contain a `VERCEL_AUTOMATION_BYPASS_SECRET` entry. This alias is part of the existing Staging callback setup and is **not an approved generic relay** for the new Netlify trial. Do not retarget the alias, change the Vercel Preview redirect URI/base URL, or point Paddle callbacks there until endpoint parity, data/credential ownership, and rollback have been reviewed. Public visibility or any callback relay is a deliberate release/security decision, not a routine configuration step. References: [Netlify Project visibility and its webhook limitation](https://docs.netlify.com/manage/security/secure-access-to-sites/project-visibility/), [Netlify Password Protection](https://docs.netlify.com/manage/security/secure-access-to-sites/password-protection/), [Netlify Functions API](https://docs.netlify.com/build/functions/api/), and [Netlify Function environment variables](https://docs.netlify.com/build/functions/environment-variables/).

## Staging callback-only Vercel ingress (activated and verified December 21, 2026)

This is a **hybrid Staging arrangement**, not a Netlify callback bypass or a proxy into Netlify. The Netlify trial remains private and is suitable for owner-only visual/build checks. External Staging provider callbacks execute on a separate Vercel Preview deployment attached to the migration branch, using that Preview deployment's own Staging credentials and the shared Febily-Staging Supabase project.

### Verified activation

- **Hostname and DNS:** `hooks-staging.febily.com` is attached to the `deploy/netlify-free-migration` Vercel Preview. The owner added the Namecheap CNAME and Vercel confirmed the hostname. The existing `www.febily.com` and `calendar-staging.febily.com` assignments remain unchanged.
- **Access boundary:** a Vercel Authentication override applies to this exact callback hostname only. The application's callback-only middleware permits only the five documented provider method/path pairs: Paddle `POST /api/paddle/webhook`, Google OAuth `GET /api/calendar/google/callback`, and Vapi `POST /api/vapi/usage`, `POST /api/vapi/calendar-tools`, and `POST /api/vapi/assistant-request`. Other paths/methods on the callback hostname return 404. The ordinary app hostname and Production remain protected/unchanged.
- **Google Staging:** the existing **Febily Calendar Staging Web** OAuth client has both its original `calendar-staging.febily.com` callback and `https://hooks-staging.febily.com/api/calendar/google/callback`. The mistakenly added extra URI was removed from the separate Production OAuth client; its original Production callback remains. This is redirect configuration evidence only, not a completed new OAuth consent flow or calendar booking test.
- **Paddle Sandbox:** the active **Febily Sandbox - PR16 Preview** notification destination now points to `https://hooks-staging.febily.com/api/paddle/webhook`. Its existing signing secret, Platform + Simulation usage type, and 11 existing event selections were preserved; `customer.created` was added, for 12 selected events. The inactive Sandbox destination and Live Paddle destinations were not changed.
- **Paddle delivery:** a Sandbox `customer.created` simulation reached the new callback URL and returned **HTTP 200** with `{"received":true,"processed":true}`. This verifies Staging Sandbox callback delivery and processing only; it is not a real checkout, subscription/transaction event, or Live Paddle verification.
- **Vapi profile sync:** the authenticated **Sync saved business details** action completed on the migration Preview receptionist page. Vapi re-read and verified the existing assistant-level usage webhook and all three calendar Function tools, including schemas and Preview credentials. No voice call, number change, import, or purchase was made for this step. **Do not repeat this sync.**
- **CI / deployment:** migration-branch commit `9587f1843a401485ed80c31728a06b3f963dd8e1` records this activation and passed Netlify Free migration checks run #37, including locked dependency installation, scheduled-function safety tests, application regression tests, Netlify build, TypeScript, lint, and production-dependency audit. The Vercel status check for that commit is successful.
- **Runtime callback-host smoke checks — December 21, 2026, 15:57 UTC:** the branch-specific Vercel Preview environment inventory (read with decryption disabled) shows `CALLBACK_ONLY_HOST=hooks-staging.febily.com`, `VAPI_PUBLIC_WEBHOOK_BASE_URL=https://hooks-staging.febily.com`, and `GOOGLE_OAUTH_REDIRECT_URI=https://hooks-staging.febily.com/api/calendar/google/callback`, all scoped to `deploy/netlify-free-migration`. Vercel's branch-domain inventory reports `hooks-staging.febily.com` verified and assigned to the same branch. Read-only GET probes to the callback host returned: `/` → 404; GET `/api/paddle/webhook` → 404 (POST-only route); GET `/api/vapi/assistant-request` → 404 (POST-only route); and GET `/api/calendar/google/callback` with no OAuth state → 303 to the existing Staging app with `calendar_reason=missing_state`. These results confirm the exact-host guard and expected GET callback handling. They do **not** constitute Google consent/token exchange, a Vapi provider delivery, or an OAuth state mutation; no secrets were decrypted and no business data was changed.


- **Owner-visible Google Calendar read check — December 21, 2026:** on the migration Preview `/setup` page, the owner observed the existing connection as **Connected** and the selected Apex Style Studio calendar populated in the calendar selector. The page's `loadCalendarConnection()` first reads `GET /api/calendar/google/status`, then calls `GET /api/calendar/google/calendars`. That calendars handler uses the stored encrypted refresh token, refreshes it with Google's OAuth token endpoint, and reads `/users/me/calendarList` before populating the selector. The visible calendar therefore confirms the saved Preview token decrypted and refreshed successfully and Google Calendar's read-only calendar-list API responded. This was read-only: no events were created, modified, or deleted. It does **not** prove the new OAuth consent/callback round-trip, reading event availability, or booking safeguards. Leave the existing connection and calendar selection unchanged; do not reconnect merely to repeat this check.


### Owner-run read-only calendar availability check (Preview only — December 21, 2026)

- The migration Preview `/setup` page now exposes **Test availability (read-only)** after the existing Google Calendar connection and writable calendar list have loaded. The owner supplies a business-local date and an exact configured service name.
- The UI calls `POST /api/calendar/google/availability` with the signed-in Supabase access token. The route is hard-gated to Vercel `preview`, authenticates the user, requires exactly one owned business and exactly one eligible active subscription, then dispatches only the existing `calendar_slots` operation. It does not accept a tool name or arbitrary operation from the browser.
- This reuses the exact `dispatchCalendarTool(..., name: "calendar_slots")` implementation used by the Vapi receptionist: saved opening hours/service durations, business timezone, 120-day horizon, Google Calendar event listing, and overlap filtering. It is a Google Calendar read, not a Vapi request.
- **No appointment/event is created, edited, or deleted, and no phone call is placed.** On a successful token refresh, the existing helper may update only the connection's `last_verified_at` metadata. The owner-triggered availability result remains pending; the feature is built and deployed but has not yet been run against Apex's saved services/events.
- This is not an appointment-creation test, OAuth consent/callback round-trip, proof of external-calendar concurrency protection, or Vapi call verification. Keep booking disabled and the Vapi phone call charge-gated until separate approval.


### What remains separate

- Direct provider callbacks to the private Netlify hostname are still blocked by Netlify project visibility. Keep `PADDLE_NETLIFY_CALLBACKS_ENABLED`, `GOOGLE_NETLIFY_CALLBACKS_ENABLED`, and `VAPI_NETLIFY_CALLBACKS_ENABLED` absent/false in Netlify.
- The Netlify trial still lacks the original Google token-encryption key. The masked original remains in Vercel Preview; do not rotate it or generate a replacement. Do not enable Google Calendar connection in Netlify until the original is transferred securely and a direct callback/reachability plan is approved.
- A controlled inbound Vapi phone test against the newly synced callback URLs has **not** been performed. The existing Apex Staging number and earlier call evidence are preserved. Do not initiate another call until the owner explicitly accepts the applicable Vapi and Twilio per-minute charges.
- This Staging-only arrangement does not authorize a Production hostname, Production provider callback, Production deployment, or domain cutover. Production still requires the separate release gates and explicit approval.

The Staging callback-host activation sequence above has been completed and documented; do not repeat the DNS, OAuth redirect, Paddle destination, Vapi profile-sync, or already-successful saved-token/calendar-list check. The owner-run read-only availability control is now deployed on migration Preview; its actual result is pending owner execution. The new OAuth consent/callback round-trip, appointment creation, and transcript/consent/concurrency safeguards remain unverified. A controlled inbound Vapi phone test remains charge-gated and must not be run until the owner explicitly accepts the provider charges. The existing Staging app alias and current Vercel Production deployment remain unchanged.

For Production, first isolate the callback guard into the approved release path and deploy it with Vercel Production environment variables. Only after verifying the Production guard should a separate Production callback hostname and provider endpoints be attached. A full release approval is still required. No Production callback hostname or provider destination has been configured.

## Free-plan cost guard

Netlify Free currently includes 300 credits per month with a hard stop. Production deploys, function compute, bandwidth and requests consume credits. When the monthly balance reaches zero, Netlify pauses the team's sites until the next billing cycle. Free has no automatic recharge; this prevents surprise charges but can cause downtime. See the current [credit rules](https://docs.netlify.com/manage/billing/billing-for-credit-based-plans/how-credits-work/) and [usage table](https://docs.netlify.com/manage/billing/billing-for-credit-based-plans/credit-based-pricing-plans/).

Use one Netlify project initially, avoid unnecessary Production deploys, and check Usage & billing regularly. The 300-credit allowance is a low-traffic starting point, not an unlimited production guarantee.

## Dependency security scope

The Netlify TanStack Start adapter is a build-only development dependency. Its current transitive tooling tree reports a high-severity `tar` advisory and moderate `glob`/`minimatch` advisories. The available `tar` 8.x fix changes the package API and cannot safely be forced into older transitive consumers. We are not applying a breaking override or downgrading the official adapter. CI therefore separately requires the production application dependency tree to pass `npm audit --omit=dev --audit-level=high`; it does not claim the complete development toolchain is vulnerability-free. Keep this build-tool finding as a release review item and re-check it before a public Production cutover.

## Environment variables to configure in the Netlify UI

Do not put values or secrets in `netlify.toml`, GitHub, this document, or commit history. Copy values directly from the owning provider dashboards. Do not change or delete the existing Vercel variables.

**Netlify controlled-trial build/runtime values to configure in the site UI:**

- App context for this controlled Netlify trial: `APP_DEPLOYMENT_ENV=preview`. Change it to `production` only during the separately approved Production cutover.
- Public Supabase client: `VITE_SUPABASE_URL`, `VITE_SUPABASE_PUBLISHABLE_KEY`
- Server Supabase: `SUPABASE_URL`, `SUPABASE_SECRET_KEY`
- Paddle: `PADDLE_API_KEY`, `PADDLE_WEBHOOK_SECRET`, `PADDLE_IDENTITY_SIGNING_SECRET`, `VITE_PADDLE_CLIENT_TOKEN`, `VITE_PADDLE_ENVIRONMENT`, `VITE_PADDLE_PRICE_STARTER`, `VITE_PADDLE_PRICE_GROWTH`, `VITE_PADDLE_PRICE_PREMIUM`
- Google Calendar: `GOOGLE_TOKEN_ENCRYPTION_KEY`, `GOOGLE_OAUTH_CLIENT_ID`, `GOOGLE_OAUTH_CLIENT_SECRET`, `GOOGLE_OAUTH_REDIRECT_URI`
- App and scheduled job: `APP_BASE_URL`, `CRON_SECRET`, `APP_NETLIFY_CRON_ENABLED=false`

Vapi Support has now confirmed in writing that a Twilio number imported into a separate Vapi organization does not consume the included Vapi-managed-number allowance; this does not authorize a number purchase/import or paid test. The existing Apex Staging assistant was synced on the migration Vercel Preview after callback-host activation, and its assistant usage webhook plus all three calendar Function tools were re-read and verified. Keep Netlify's `VAPI_NETLIFY_CALLBACKS_ENABLED` absent/false, and keep Netlify phone launch, provisioning, calendar tools, and call launch disabled during this private trial. Do not copy Production credentials or Preview-only toggles into Netlify Production. Do not set `APP_NETLIFY_CRON_ENABLED=true` during the hosting trial.

Netlify runtime variables must be added in the site UI with the Functions scope (or the platform's default runtime availability), and the site must be redeployed after changes. Netlify's read-only `URL` value is used by the scheduled function to find the site's primary address.

## OAuth, webhooks and cutover gates

1. Keep this separate Netlify trial site in the `preview` app context and test its deploy URL without changing `www.febily.com`. The Paddle environment must be `sandbox` for this trial; the application code deliberately rejects Sandbox credentials in Production context.
2. Verify SSR, sign-in, dashboard, Supabase calls, Paddle Sandbox UI and non-webhook API routes that can be safely exercised on the private Netlify site. Direct Google/Paddle/Vapi callbacks to the Netlify hostname remain disabled; the separate Vercel Preview Staging callback ingress has its own verification record above. No live checkout, payment, phone purchase, number import or customer call.
3. Verify canonical Production `APP_BASE_URL` and Google OAuth redirect URI with the owner before changing OAuth console settings.
4. Keep the Netlify reconciliation schedule disabled while Vercel Production still runs the existing schedule.
5. At an approved cutover, first disable the Vercel schedule, then enable Netlify reconciliation, then move the domain. Confirm the scheduled function succeeds before treating reconciliation as live.
6. Do not move DNS/domain, run Production migrations, enable Production phone launch, or merge the release PR without separate explicit owner approval and the legal/operational release gates.

## Remaining non-hosting launch gates

controlled inbound Vapi call verification against the newly synced Staging callbacks (only after the owner accepts Vapi/Twilio usage charges); any future purchase/import and controlled onboarding of a separate Production Twilio number (Vapi import entitlement is confirmed, but no number has been purchased or imported); secure transfer of the original Staging Google token-encryption key to Netlify only if direct Netlify calendar callbacks are approved; an actual Staging Google OAuth/calendar flow test; Paddle Live runtime/catalog/checkout/webhook verification; legal/privacy review and current public legal pages; Formspree plan, retention, notification-cap monitoring and enquiry ownership; Production database migration and fresh backup/rollback rehearsal; operational ownership; and final Production release approval.
