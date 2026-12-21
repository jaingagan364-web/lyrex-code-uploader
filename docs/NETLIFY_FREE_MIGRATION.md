# Netlify Free hosting migration — controlled trial

**Status:** preparation only. No Netlify site has been created, no Production domain has been moved, and no Vercel Production setting has been changed.

## What this branch changes

- Uses Netlify's official `@netlify/vite-plugin-tanstack-start` adapter only when Netlify sets `NETLIFY=true`. Other builds keep the existing Lovable/Vercel configuration.
- Publishes the TanStack client output from `dist/client`, following Netlify's current TanStack Start deployment guide.
- Adds a Netlify Scheduled Function that calls the existing, authenticated Febily reservation-reconciliation API every 30 minutes.
- Keeps the Netlify schedule **disabled by default** with `APP_NETLIFY_CRON_ENABLED`. It must only be enabled after cutover and after the old Vercel schedule is disabled.
- Adds a provider-neutral deployment-context helper. Existing Vercel Preview/Production behavior remains supported.
- Keeps Netlify Deploy Preview Vapi callback registration disabled until URL protection and callback routing have been tested.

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

The Vapi Production organization credentials and calendar-tool credentials should be transferred only after the Vapi entitlement/cost response and environment ownership are confirmed. Keep all phone launch and provisioning flags off. Do not copy Preview-only toggles into Netlify Production. Do not set `APP_NETLIFY_CRON_ENABLED=true` during the hosting trial.

Netlify runtime variables must be added in the site UI with the Functions scope (or the platform's default runtime availability), and the site must be redeployed after changes. Netlify's read-only `URL` value is used by the scheduled function to find the site's primary address.

## OAuth, webhooks and cutover gates

1. Keep this separate Netlify trial site in the `preview` app context and test its deploy URL without changing `www.febily.com`. The Paddle environment must be `sandbox` for this trial; the application code deliberately rejects Sandbox credentials in Production context.
2. Verify SSR, sign-in, dashboard, Supabase calls, Paddle Sandbox, calendar connection/callback, and the existing API routes. No live checkout, payment, phone purchase, number import or customer call.
3. Verify canonical Production `APP_BASE_URL` and Google OAuth redirect URI with the owner before changing OAuth console settings.
4. Keep the Netlify reconciliation schedule disabled while Vercel Production still runs the existing schedule.
5. At an approved cutover, first disable the Vercel schedule, then enable Netlify reconciliation, then move the domain. Confirm the scheduled function succeeds before treating reconciliation as live.
6. Do not move DNS/domain, run Production migrations, enable Production phone launch, or merge the release PR without separate explicit owner approval and the legal/operational release gates.

## Remaining non-hosting launch gates

Vapi's written Twilio imported-number entitlement and cost answer; Google OAuth public verification; legal/privacy review and current public legal pages; Formspree plan, retention, notification-cap monitoring and enquiry ownership; Paddle Live runtime/catalog/webhook verification; Production database migration and backup/rollback rehearsal; and final end-to-end testing remain separate from this hosting migration.
