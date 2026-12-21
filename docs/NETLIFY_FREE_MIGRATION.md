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
- The Paddle webhook handler requires a separate `PADDLE_NETLIFY_CALLBACKS_ENABLED=true` opt-in on Netlify in addition to its signing secrets; keep it absent/false during the private hosting trial. The Paddle webhook signing secret has **not** been entered in Netlify. A December 21, 2026 Vercel environment inventory confirmed that a separate masked `PADDLE_WEBHOOK_SECRET` entry exists in the Vercel **Preview** scope; its value was not decrypted, exposed, or copied. Do not copy it to Netlify until the site's external callback access approach is approved and Paddle Sandbox webhook delivery can be safely tested. No Paddle webhook delivery has been verified against this private trial site.

### Deliberately not enabled

- The Google callback handler also requires a separate `GOOGLE_NETLIFY_CALLBACKS_ENABLED=true` opt-in on Netlify; keep it absent/false during the private hosting trial.
- Google Calendar connection remains disabled because `GOOGLE_CALENDAR_CONNECT_ENABLED` is not set to the exact string `true`. The Netlify trial does not yet have the original `GOOGLE_TOKEN_ENCRYPTION_KEY`. A December 21, 2026 Vercel environment inventory confirmed that a masked `GOOGLE_TOKEN_ENCRYPTION_KEY` entry still exists in the Vercel **Preview** scope; its value was not decrypted, exposed, or copied. Treat the original key as recoverable from that Preview entry. Do not generate a replacement or rotate the existing Vercel Preview key: stored Staging refresh tokens may depend on it. Keep calendar refresh/use and new OAuth connections on the existing Vercel Preview deployment until the same original key can be copied securely into Netlify's Functions runtime and the Netlify OAuth callback reachability plan is approved.
- The Vapi usage, assistant-request, and calendar-tools callback handlers all require the separate `VAPI_NETLIFY_CALLBACKS_ENABLED=true` opt-in on Netlify; keep it absent/false during the private hosting trial. Vapi phone launch, provisioning, calendar tools, and call launch must stay disabled on Netlify. No phone-number import, purchase, or customer call is permitted during the hosting trial.
- Netlify's scheduled reconciliation remains disabled. Do not enable it until Vercel Production's existing schedule is deliberately disabled as part of an approved cutover.

### Private-site integration limitation

A private Netlify site is suitable for owner-only visual/build checks, but external provider callbacks and webhook delivery cannot be assumed to work through its access protection. Netlify's current credit-based Free plan uses project visibility: a private project requires Netlify team login, and on Free/Personal only the Team Owner can view it. Netlify Functions receive the authenticated team-user context only after Netlify verifies the login. The callback gate detects the Netlify Function runtime through its read-only `SITE_ID` variable; `NETLIFY=true` is build-only and is not used by deployed Functions. Netlify's official Project visibility documentation is explicit: a private project is unreachable to unauthenticated requests, third-party webhooks are a known affected pattern, and receiving those webhooks requires the project to be public. This is a project-wide access boundary; there is no documented per-route anonymous webhook exception. Therefore Paddle webhooks and Google OAuth callbacks are blocked from direct delivery while this project remains private. Netlify's documentation says making the project public exposes its production deploy to anyone or any bot with the URL; previews remain private unless their visibility is also changed. Do not make the site public just to clear a setup warning. A callback relay on a separately approved public endpoint may be investigated as an alternative, but it has not been implemented or tested. A read-only Vercel Preview inventory on December 21, 2026 showed that its existing `APP_BASE_URL` and `GOOGLE_OAUTH_REDIRECT_URI` point to `https://calendar-staging.febily.com`. A Vercel deployment lookup resolved that custom alias to deployment commit `cd10072d471abb8ee3accbf9608acbedf1e96d0a` on branch `feat/business-owner-dashboard-v2`, not to the current `deploy/netlify-free-migration` head. The Preview environment inventory did not contain a `VERCEL_AUTOMATION_BYPASS_SECRET` entry. This alias is part of the existing Staging callback setup and is **not an approved generic relay** for the new Netlify trial. Do not retarget the alias, change the Vercel Preview redirect URI/base URL, or point Paddle callbacks there until endpoint parity, data/credential ownership, and rollback have been reviewed. Public visibility or any callback relay is a deliberate release/security decision, not a routine configuration step. References: [Netlify Project visibility and its webhook limitation](https://docs.netlify.com/manage/security/secure-access-to-sites/project-visibility/), [Netlify Password Protection](https://docs.netlify.com/manage/security/secure-access-to-sites/password-protection/), [Netlify Functions API](https://docs.netlify.com/build/functions/api/), and [Netlify Function environment variables](https://docs.netlify.com/build/functions/environment-variables/).

## Optional callback-only Vercel ingress (implemented as dormant code; not activated)

A private Netlify site cannot receive direct third-party callbacks. A narrow alternative for integration testing is to keep the private Netlify site as the application host and route provider callbacks to a separate Vercel hostname. This is a **hybrid arrangement**, not a Vercel-to-Netlify proxy: the Vercel deployment executes the callback handlers itself and writes to the same Supabase environment using that deployment's own credentials.

The migration branch now contains a dormant callback-host guard:

- Set `CALLBACK_ONLY_HOST` to one bare hostname, for example `hooks-staging.febily.com` for the migration branch's Preview environment or `hooks.febily.com` for a future Production deployment.
- On that exact hostname, global TanStack Start middleware permits only `POST /api/paddle/webhook`, `GET /api/calendar/google/callback`, `POST /api/vapi/usage`, `POST /api/vapi/calendar-tools`, and `POST /api/vapi/assistant-request`. Every other path/method on that hostname returns 404. Requests for the normal application hostname are unaffected.
- For Vapi, set `VAPI_PUBLIC_WEBHOOK_BASE_URL` to the HTTPS origin for the same hostname. If `CALLBACK_ONLY_HOST` is set but the Vapi base URL is missing or does not match it exactly, Vapi callback configuration fails closed instead of falling back to the normal application URL.
- The Google OAuth callback URI and Paddle webhook URL must be configured separately in their provider dashboards. The Google callback handler still redirects the browser back to `APP_BASE_URL`, which remains the application origin.

**Environment separation is mandatory.** A Vercel custom domain assigned to `deploy/netlify-free-migration` is a Preview/branch domain and uses Preview environment variables. It must only handle Staging/Sandbox callbacks and the Staging Supabase project. It must not be used for Production callbacks. The currently configured `calendar-staging.febily.com` alias remains on its existing branch and is not changed. A future `hooks.febily.com` Production ingress must point to a Vercel Production deployment containing this guard and use Production environment variables. The current Vercel Production deployment is still on `main`; the migration branch has not been promoted or merged.

A read-only Vercel environment-name inventory confirmed that the existing Production scope has the Supabase, Google OAuth/encryption, Paddle, and Vapi variable entries needed by the corresponding Production handlers. The inventory was read without decrypting values. This is only a presence check; it does not verify that credentials are current, that provider dashboards point to this host, or that the callback handlers have passed live delivery tests.

**What this option does not do:**

- It does not make a private Netlify site accessible to customers. A customer-facing Production site must be public when launched; private access is suitable only for the controlled trial.
- It does not forward requests into Netlify. Callback processing remains on Vercel, so this option retains a Vercel runtime and its plan/usage limits.
- It does not complete Google, Paddle, or Vapi configuration. Staging and Production each need their own callback hostname, environment-specific URL settings, and provider-side callback configuration.
- It does not authorize a DNS change, custom-domain assignment, OAuth redirect change, Paddle endpoint change, Vapi assistant update, Production deployment, merge, or cutover.

For a Staging test, the eventual owner-approved sequence is: release and deploy the guard to the migration Preview branch; set `CALLBACK_ONLY_HOST` and `VAPI_PUBLIC_WEBHOOK_BASE_URL` only for that branch's Preview scope; attach a separate Staging callback subdomain; add its Google OAuth redirect URI and point only Sandbox/Preview provider callbacks to it; then test provider signatures, OAuth state consumption, usage settlement, and booking tools against Staging data. The existing Staging app alias and current Vercel Production deployment remain unchanged.

For Production, the guard must first be isolated into the approved release path and deployed with Vercel Production environment variables. Only after verifying the deployed guard should the Production callback subdomain and provider endpoints be attached. A full release approval is still required. No callback-only environment variables, domain aliases, DNS records, or provider settings have been created or changed.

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

The Vapi Production organization credentials and calendar-tool credentials should be transferred only after the Vapi entitlement/cost response and environment ownership are confirmed. Keep all phone launch, provisioning, and `VAPI_NETLIFY_CALLBACKS_ENABLED` flags off/absent during this private trial. Do not copy Preview-only toggles into Netlify Production. Do not set `APP_NETLIFY_CRON_ENABLED=true` during the hosting trial.

Netlify runtime variables must be added in the site UI with the Functions scope (or the platform's default runtime availability), and the site must be redeployed after changes. Netlify's read-only `URL` value is used by the scheduled function to find the site's primary address.

## OAuth, webhooks and cutover gates

1. Keep this separate Netlify trial site in the `preview` app context and test its deploy URL without changing `www.febily.com`. The Paddle environment must be `sandbox` for this trial; the application code deliberately rejects Sandbox credentials in Production context.
2. Verify SSR, sign-in, dashboard, Supabase calls, Paddle Sandbox UI and non-webhook API routes that can be safely exercised on a private site. Google Calendar connection/callback and Paddle webhook are blocked until their secrets, redirect destination, and private-site access plan are resolved. No live checkout, payment, phone purchase, number import or customer call.
3. Verify canonical Production `APP_BASE_URL` and Google OAuth redirect URI with the owner before changing OAuth console settings.
4. Keep the Netlify reconciliation schedule disabled while Vercel Production still runs the existing schedule.
5. At an approved cutover, first disable the Vercel schedule, then enable Netlify reconciliation, then move the domain. Confirm the scheduled function succeeds before treating reconciliation as live.
6. Do not move DNS/domain, run Production migrations, enable Production phone launch, or merge the release PR without separate explicit owner approval and the legal/operational release gates.

## Remaining non-hosting launch gates

owner-authorized purchase/import and controlled onboarding of a separate Production Twilio number (Vapi confirmed the imported number does not consume the included Vapi-managed-number allowance); recovery of the original Staging Google token encryption key from Vercel Preview and secure transfer to Netlify after callback reachability is approved; Google OAuth redirect/client configuration for any publicly reachable callback; Paddle Sandbox webhook delivery verification and later Paddle Live runtime/catalog/webhook verification; legal/privacy review and current public legal pages; Formspree plan, retention, notification-cap monitoring and enquiry ownership; Production database migration and backup/rollback rehearsal; and final end-to-end testing remain separate from this hosting migration.
