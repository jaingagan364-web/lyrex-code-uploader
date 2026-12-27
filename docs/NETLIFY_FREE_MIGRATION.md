# Netlify Free hosting migration — controlled trial

**Status:** two separate private Netlify sites must be distinguished. The older trial site `https://lyrex-code-uploader.netlify.app` remains connected to the historical `deploy/netlify-free-migration` branch; do not treat it as the latest release. A separate release-candidate site, `febily-release-preview-dec26` (site ID `176c0216-a4e1-40ce-8665-07e1f6056f54`), is privately deployed from the current release-candidate branch. Its latest owner-tested deployment is `6b30b1bab51771f9083ade06` at `https://6b30b1bab51771f9083ade06--febily-release-preview-dec26.netlify.app`, built from application commit `6b649429a8dc792fbb9299d8b6f270db744f6eeb`. The owner verified Get Started / Pricing positioning, Setup → Dashboard navigation, and successful Paddle Sandbox Manage billing on the dedicated QA Salon owner account. Neither site is the commercial Production deployment. No Febily primary/production domain has been moved, and no Vercel Production setting has been changed.

**Current PR Preview — December 24, 2026:** the validated application/test head `38caabb363ba9468472ee0609be5d2aeb380c471` has a separate READY Vercel Preview (`dpl_29UxiY62Wmep5DUtqJvgrLXD6Zp1`) with alias `calendar-staging.febily.com`. This is not a Netlify deployment and does not replace or publish the private Netlify trial. See [`RELEASE_READINESS.md`](./RELEASE_READINESS.md) for the current release snapshot; older Preview IDs and branch snapshots below are historical.

## Current release-forward-port status — December 26, 2026

The private Netlify trial remains connected to `deploy/netlify-free-migration` at commit `9b0b118e4f2857d1d4f71e0e27b6d16283bd8a2e`. It is **not** a current release deployment. A direct file-blob comparison against release code head `2ee73ee9be1fa7ba07fa2554660a32c688a95f31` confirms material booking-safety drift:

- The trial's `src/routes/api/vapi/calendar-tools.ts` is 7,738 bytes and its blob differs from the release version (11,024 bytes). The trial route lacks the full-batch malformed/duplicate-call validation and mixed/repeated-booking rejection.
- The trial's `src/lib/vapi-calendar-tools.ts` (42,325 bytes) lacks the current first-response callback-consent refusal helper and fixed terminal messages for uncertain/unverified booking outcomes.
- The trial's `src/lib/callback-consent.ts` (10,929 bytes) differs from the release version (18,767 bytes) and does not include the current first-affirmative-response guard.
- The trial does not contain `src/lib/vapi-tool-response.ts`, the release's typed Vapi response serializer and batch validator.
- The shared `package.json`, `package-lock.json`, and `netlify/functions/reconcile-vapi-reservations.mjs` blobs are byte-identical at the compared refs. The existing Netlify scheduled wrapper is therefore present, but these identical files do not make the application runtime equivalent.

The current release source is covered by code-head `2ee73ee`: 446/446 webhook/booking tests passed, and Release Chain push #2609 plus all five PR checks passed (Release Chain #2610, Quality #1439, Mobile #672, SQL detector #1112, and Netlify release-candidate #471). The SQL detector correctly skipped the database rehearsal because no SQL input changed. Netlify release-candidate #471 passed the official TanStack Start adapter build, scheduled-function safety checks, the 446-test suite, and production dependency audit. Those are **build/CI checks against the release PR**, not a deployment to the private Netlify site.

**Do not switch the private Netlify site's deploy branch to the release branch, merge/force-push the divergent histories, or enable callbacks/scheduled mutations as a shortcut.** The trial is private, shares Staging services, and has its own deliberately disabled callback and schedule switches. A safe forward-port requires an owner-approved deployment-branch/site operation, reviewed provider-specific environment/secret scopes, and direct Netlify runtime checks. No Netlify site setting, deployment, DNS, callback, secret, schedule or visibility setting was changed by this review.

### Owner-observed Netlify deployment log — December 26, 2026

The owner opened the existing Netlify site's deployment log in the signed-in `lyrex-code-uploader` project. The log explicitly records:

- Git reference: `refs/heads/deploy/netlify-free-migration`.
- Netlify context: `production` (the site's primary Netlify deploy context; this does not mean Febily's commercial Production rollout is approved or active).
- Build and deploy IDs: `6b29353e7a622031ce0ec08c` and `6b29353e7a622031ce0ec08e`.
- The TanStack Start Vite build completed, the Netlify framework and scheduled functions were packaged, the secret scan checked 246 files and found no secrets, and Netlify reported the site deploy completed successfully.
- The deployment uploaded zero new static files and zero new functions because the deployed contents already existed.

This is direct owner-observed evidence that the existing Netlify site is building from a Git reference named `deploy/netlify-free-migration`, consistent with the same-named branch in this repository. The supplied excerpt does not itself print the remote repository URL or commit SHA, so those two values are not independently asserted from the log. The personal Netlify User settings page showed GitHub as "Not connected"; that account-level connected-account indicator is distinct from this project's observed Git-based deployment and is not a reason to reconnect or create a duplicate integration.

The existing site is therefore still deploying the old migration branch, not the clean `deploy/netlify-free-release-candidate` branch. The clean candidate branch was created from the exact release PR head `e8c8bd946dca7ccb6acd159862bc31c2fc5c5490` and initially compared identical to `fix/secure-paddle-subscription-linking`. Do not change the site's production branch, enable a branch deploy, expose the site, move DNS, or alter credentials until the owner has a verified, working settings path and approves the isolated Preview operation. No Netlify setting was changed by this inspection.

### Candidate Vercel Preview environment-scope review — December 26, 2026

A read-only Vercel environment inventory was compared for the new `deploy/netlify-free-release-candidate` Preview branch and the existing `deploy/netlify-free-migration` Preview branch. No environment variables were changed and no secret values were retrieved.

- The new release-candidate branch currently has **zero branch-scoped Preview variables**.
- The existing migration branch has four branch-scoped Preview overrides: `APP_BASE_URL=https://calendar-staging.febily.com`, `GOOGLE_OAUTH_REDIRECT_URI=https://hooks-staging.febily.com/api/calendar/google/callback`, `CALLBACK_ONLY_HOST=hooks-staging.febily.com`, and `VAPI_PUBLIC_WEBHOOK_BASE_URL=https://hooks-staging.febily.com`.
- Shared Preview `APP_BASE_URL` is `https://calendar-staging.febily.com`, but the shared Preview `GOOGLE_OAUTH_REDIRECT_URI` is `https://calendar-staging.febily.com/api/calendar/google/callback`. The candidate therefore does not inherit the existing migration branch's callback-only Google redirect or callback-host overrides.
- The shared Preview configuration currently has these feature switches set to `true`: `GOOGLE_CALENDAR_CONNECT_ENABLED`, `VAPI_CALENDAR_TOOLS_ENABLED`, `VAPI_LAUNCH_ENABLED`, `VAPI_PHONE_LAUNCH_ENABLED`, and `VAPI_PROVISIONING_ENABLED`. These are existing shared Preview settings, not candidate-specific approvals.

**Safety consequence:** the READY Vercel branch Preview is a build/deployment success only. Do not connect/disconnect Google, test OAuth, sync Vapi assistants/tools, launch/provision a phone, run a voice call, modify Paddle settings, or use customer data from this candidate until its Preview callback-routing and feature-enable scopes are deliberately reconciled. The old migration branch's callback-only routing must not be assumed to carry over to the candidate. Any candidate-scoped flag changes or callback-routing changes require explicit owner approval; production values, existing shared Preview values, and the old migration branch overrides must remain unchanged.


## Current release-candidate Preview and commercial-plan assessment — December 27, 2026

- The dedicated `febily-release-preview-dec26` site is a private owner-review Preview, not the older `lyrex-code-uploader.netlify.app` trial. Its exact deployment, application SHA and completed browser acceptance checks are recorded above and in `RELEASE_READINESS.md`.
- Netlify's current official documentation explicitly says the Free plan has **no restriction on commercial use**, so Febily may sell its own SaaS from a Free-plan site; this is distinct from reselling Netlify hosting itself. Source: [Netlify platform FAQ](https://www.netlify.com/platform/).
- Current Free-plan allowance is **300 credits per billing cycle with a hard limit**. When the team's balance is exhausted, **all sites/apps in the workspace are paused** until the next cycle; the Free plan has no credit-pack purchase or auto-recharge. A successful Production deploy consumes 15 credits; Deploy Previews and branch deploys consume zero deploy credits. Functions/SSR compute, bandwidth and web requests are separately metered and consume credits. Sources: [Netlify credit usage](https://docs.netlify.com/manage/billing/billing-for-credit-based-plans/how-credits-work/) and [credit-based plans](https://docs.netlify.com/manage/billing/billing-for-credit-based-plans/credit-based-pricing-plans/).
- The Free plan is therefore legally usable for a commercial Febily deployment but carries a real availability risk if the 300-credit pool is exhausted. Keep auto-recharge/paid upgrades out of scope unless the owner explicitly approves them. Monitor actual credit consumption before any public cutover; do not promise production uptime on the basis of a Preview build alone.
- Vercel's Hobby terms say it may only be used for personal or non-commercial use, so it remains unsuitable as Febily's customer-facing commercial host unless the team moves to a permitted plan. Source: [Vercel Terms of Service, section 4](https://vercel.com/legal/terms).
- This assessment does **not** approve public visibility, a custom domain/DNS move, Production environment variables, Production Supabase, Paddle Live, Google OAuth Production, Vapi callbacks/phone launch, or the scheduled reconciliation cutover. The new release-candidate site remains private and configured for Preview/Staging only.

## Dedicated release-candidate Netlify site — integration and callback boundary, December 27, 2026

This is the second, separate site `febily-release-preview-dec26` (site ID `176c0216-a4e1-40ce-8665-07e1f6056f54`), not the older `lyrex-code-uploader.netlify.app` migration trial described in the historical environment section below. Its owner-reviewed deployment is `6b30b1bab51771f9083ade06`; the UI/navigation and Paddle Sandbox portal acceptance are recorded in `RELEASE_READINESS.md`.

### What is proved on this site

- The owner successfully signed in to the Preview, opened Setup and Dashboard, navigated the Get Started CTA to the correctly positioned Pricing section, and opened Dashboard from the Setup footer.
- The owner successfully used Dashboard → Manage billing with the dedicated `Febily Sandbox QA Salon` account and inspected the Paddle Sandbox Subscription, Payments and Account pages. No payment method, plan or subscription was changed.
- The Setup card displayed a Google Calendar connection error. This is expected for the private Netlify trial: Google Calendar was deliberately not enabled/transferred to this site. It is not evidence of a regression in the separately verified Vercel Staging OAuth connection.
- No Vapi assistant sync, phone activation, provisioning, callback delivery, appointment booking, or scheduled reservation mutation has been accepted on this Netlify site. Do not repeat a Vapi call to test hosting.

### Provider ingress matrix — keep every Netlify callback disabled while the site is private

| Ingress | Exact release-branch endpoint(s) | Netlify opt-in required | Additional acceptance boundary |
|---|---|---|---|
| Paddle | `POST /api/paddle/webhook` | `PADDLE_NETLIFY_CALLBACKS_ENABLED=true` | Configure the exact environment's `PADDLE_WEBHOOK_SECRET` and `PADDLE_IDENTITY_SIGNING_SECRET`; handler verifies Paddle signature, checkout-identity HMAC, plan price and queues a minimized event. Never copy the Vercel Preview secret to Netlify. |
| Google OAuth | `GET /api/calendar/google/callback` | `GOOGLE_NETLIFY_CALLBACKS_ENABLED=true` | Also requires valid `GOOGLE_OAUTH_CLIENT_ID`, `GOOGLE_OAUTH_CLIENT_SECRET`, `GOOGLE_OAUTH_REDIRECT_URI`, and the original compatible `GOOGLE_TOKEN_ENCRYPTION_KEY`. Initiation is separately gated by `GOOGLE_CALENDAR_CONNECT_ENABLED=true`; register the exact HTTPS callback URI with Google only during an approved host cutover. |
| Vapi assistant/usage/calendar callbacks | `POST /api/vapi/usage`, `POST /api/vapi/assistant-request`, `POST /api/vapi/calendar-tools` | `VAPI_NETLIFY_CALLBACKS_ENABLED=true` | Existing Vapi webhook/tool authentication still applies. The Vapi assistant server URLs must point to the approved public host. Separate launch, phone-launch, provisioning and Calendar-tool switches are not implied by enabling callback ingress. |
| Vapi browser session / provisioning | `POST /api/vapi/token`, `POST /api/vapi/provision` | No external-callback opt-in; separate app gates | `VAPI_LAUNCH_ENABLED` gates browser voice access; provisioning has its own `VAPI_PROVISIONING_ENABLED` gate. Phone routing additionally requires `VAPI_PHONE_LAUNCH_ENABLED` and `VAPI_PRODUCTION_PHONE_LAUNCH_ENABLED` in Production. Keep all absent/false until separate production-readiness and call-cost approval. |
| Reservation reconciliation | Scheduled Function `netlify/functions/reconcile-vapi-reservations.mjs` every 30 minutes, calls `GET /api/cron/reconcile-vapi-reservations` | `APP_NETLIFY_CRON_ENABLED=true` | Also requires `APP_DEPLOYMENT_ENV=production`, `CRON_SECRET`, and Netlify's read-only `URL`. Enable only after the Vercel Production schedule has been deliberately disabled and the owner approves the cutover; never run both schedules concurrently. |

**Visibility is an ingress boundary, not just a presentation setting.** Netlify's current Project Visibility documentation says a private project rejects unauthenticated requests and explicitly lists third-party webhooks as a known limitation; receiving them requires the project to be public. On Free, only the Team Owner can view private projects. Making the Production project public exposes its Production deploy to anyone with the URL; deploy previews can remain private through the separate visibility control. Do not make this review site public to test a callback. The required design is: keep Deploy Previews private, and only at an approved Production cutover make the customer-facing Production deployment public, then enable only the specifically configured and authenticated provider callbacks above. Application customer pages still require Supabase authentication; public project visibility is not a substitute for application authorization. Source: [Netlify Project visibility](https://docs.netlify.com/manage/security/secure-access-to-sites/project-visibility/).

### Free-plan environment-variable security constraint

Netlify's current environment-variable documentation states that deploy-context values can differ, but restricting a variable to specific scopes (Builds, Functions, Runtime or Post-processing) is available only on Pro and Enterprise. On Free, do not assume a secret can be made Functions-only: UI/API variables use the platform's default scopes, so build code in that deploy context can access variables also used at function runtime. This is why the release process must use only trusted, reviewed commits and a controlled deploy branch; do not run untrusted/fork pull-request builds with Production secrets. Set distinct Preview and Production contextual values; do not place server secrets in `netlify.toml` or any `VITE_*` variable. UI/API variables are the correct mechanism for runtime secrets; Netlify documents that `netlify.toml` variables are not available to Functions. Netlify's read-only runtime variables are `URL`, `SITE_NAME`, and `SITE_ID`; do not set or override them. Sources: [Netlify environment variable overview and scope availability](https://docs.netlify.com/build/environment-variables/overview/), [Function environment variables](https://docs.netlify.com/build/functions/environment-variables/).

**Current decision:** the dedicated Netlify release site remains a private Preview on Staging/Sandbox context. The successful owner portal test proves an outbound Sandbox portal session only. It does not verify any external callback or authorize Production secrets, callback opt-ins, public visibility, domain/DNS, Live Paddle, Google production OAuth, Vapi phone, or scheduled mutation. Obtain a fresh site-specific variable inventory and confirm context values at the approved cutover; do not rely on the historical old-site environment list as proof of current candidate settings.


## What this branch changes

- Uses Netlify's official `@netlify/vite-plugin-tanstack-start` adapter only when Netlify sets `NETLIFY=true`. Other builds keep the existing Lovable/Vercel configuration.
- Publishes the TanStack client output from `dist/client`, following Netlify's current TanStack Start deployment guide.
- Adds a Netlify Scheduled Function that calls the existing, authenticated Febily reservation-reconciliation API every 30 minutes.
- Keeps the Netlify schedule **disabled by default** with `APP_NETLIFY_CRON_ENABLED`. The handler also requires `APP_DEPLOYMENT_ENV=production`, so even an accidental Preview enable switch cannot reconcile Staging reservations. It must only be enabled after cutover and after the old Vercel schedule is disabled.
- Adds a provider-neutral deployment-context helper. Existing Vercel Preview/Production behavior remains supported.
- Keeps Netlify Deploy Preview Vapi callback registration disabled until URL protection and callback routing have been tested.
- Allows only the configured canonical Netlify `.netlify.app` origin in the Vapi browser-token allowlist when the app deployment context is explicitly `preview`; existing Vercel Preview origins and production allowlists remain unchanged.

## Historical Vercel Preview build availability — December 21, 2026

The Febily Vercel team is on the **Hobby** plan. On December 21, older migration/release Preview commits hit the `upgradeToPro=build-rate-limit` response. This is historical evidence, not the current state of the latest release candidate.

Do not purchase an upgrade or repeatedly trigger duplicate deployments to work around an old rate-limit response. The current exact-head Preview status is recorded in `RELEASE_READINESS.md`; the December 23 entry below is historical.

## Historical PR Preview availability — December 23, 2026

The December 23 Draft release head `581127e9c49ec6f71c6eb262dc41e7acf92bbbd8` had a Vercel Preview deployment in **READY** state: `dpl_8JxTQ9Y9uthdToeD7xe57WKyK81k` at `https://febily-code-uploader-8pjwfd5mr-febily.vercel.app`. It was built from the exact current branch head. The latest commit changes release documentation only; application runtime code is unchanged from the December 23 owner smoke review. Do not treat this as Production or a Netlify deployment. No plan upgrade was purchased.



## Netlify trial branch reconciliation — December 23, 2026 (historical snapshot)

The private site remains connected to `deploy/netlify-free-migration` at `9b0b118e4f2857d1d4f71e0e27b6d16283bd8a2e`. This is not the current release candidate. The release branch already contains the Netlify Vite adapter, `netlify.toml`, scheduled-function implementation, Netlify callback safety gates, and Netlify migration workflow, but a recursive Git tree comparison shows **61 differing paths** between the private trial branch and the current release branch. The release-only side includes the newer server-role table ACL migration and rollback-only test, SECURITY DEFINER search-path migration and test, Twilio-import flow, checkout guard, and additional account/security tests. The raw Git compare reports 1,315 commits ahead and one behind because this trial retained the pre-compaction history; do not use that commit count as a rebase/merge plan. **Do not merge or force-push these two histories.**

**December 24 comparison update:** the seven changed parser/Calendar source and test files on `deploy/netlify-release-candidate` were fetched and compared with validated code head `38caabb363ba9468472ee0609be5d2aeb380c471`; all seven file contents are byte-for-byte identical. This does not make the entire branch an exact mirror: the branch histories remain divergent (seven commits ahead and 62 behind in the recorded comparison). The private Netlify trial remains on `deploy/netlify-free-migration`; no site branch setting, visibility, DNS, callback, schedule, or deployment was changed. Do not merge or force-push the divergent histories.

The read-only GitHub Actions workflow `.github/workflows/netlify-release-candidate.yml` was added to the release PR. Run `51368787538` passed on December 23, 2026 against the release candidate: locked dependency install, Netlify scheduled-function syntax/safety checks, full application regression suite, official Netlify adapter build with `dist/client`, and production dependency audit. It performs no deployment and uses no provider or Netlify-account secrets. It intentionally runs on every pull request targeting `main`, including documentation-only PRs, so the required status is never skipped by a path filter. Future `main` protection should require its successful job check, `Verify Netlify release candidate build`.

The safe later cutover is to keep the site private and have its deploy-branch setting point to a clean, reviewed release candidate based on the current release tree, then run the Netlify build/runtime checks on that branch. This is an owner-visible Netlify site setting and can trigger a build; do not change it automatically. Do not make the site public, move DNS, move provider callbacks, or enable its scheduled function as part of this branch reconciliation. The existing callback-only Vercel Preview arrangement remains the tested Staging path. The Netlify trial's current secrets/settings remain its own Staging configuration and must be re-verified before any branch switch.

## Browser security response headers

The custom TanStack Start server entry (`src/server.ts`) applies these headers to dynamic application responses and its HTML error fallback:

- `X-Content-Type-Options: nosniff`
- `X-Frame-Options: DENY`
- `Referrer-Policy: strict-origin-when-cross-origin`
- `Permissions-Policy: camera=(), geolocation=(), microphone=(self)`

The same values are configured for static responses in both `netlify.toml` and `vercel.json`. The microphone permission is intentionally limited to the site's own origin because the signed-in browser receptionist uses the microphone; camera and geolocation are not required. Existing host-managed HSTS is left unchanged. A broad Content Security Policy has **not** been added: its script, frame, and connect-source allowlist needs a separate review of Vapi, Paddle, Google OAuth/Calendar, video, and other external resources before it can be tightened without breaking a real integration.

The response helper has dedicated tests for body/status preservation, explicit application-header overrides, and no-body 204 callback responses. Migration CI #95, #96, #104, #106, and #107 passed dependency installation, the targeted readdir-glob / minimatch compatibility checks, scheduled-function safety tests, the full application regression suite, the official Netlify TanStack Start build, TypeScript/lint, and the production dependency audit (0 production-dependency vulnerabilities). **Live Vercel Preview verification — December 22, 2026:** on the latest migration-branch READY deployment `dpl_6ZV3HfccWnK813FBHg3CYm28s7yw`, read-only GET requests returned `/` 200, `/privacy` 200, unauthenticated `/api/vapi/phone-number` 401, a missing route 404, and `/favicon-32x32.png` 200. Every response included all four configured security headers; host-managed HSTS and Preview `x-robots-tag: noindex` were also present. No sign-in, appointment, call, billing, database mutation, or Production route was used. This verifies Vercel Preview runtime behavior for the migration branch. Netlify's own hosted deployment remains a separate private trial and has not had these five externally observed response checks run directly against its private hostname.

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
- Google Calendar connection on Netlify remains disabled because `GOOGLE_CALENDAR_CONNECT_ENABLED` is not set to the exact string `true` and the original `GOOGLE_TOKEN_ENCRYPTION_KEY` has not been transferred to Netlify. A masked copy of that original key remains in Vercel **Preview**; it was not decrypted, exposed, or rotated. Do not generate a replacement because existing Staging refresh tokens may depend on the original. The Staging Google OAuth client includes `https://hooks-staging.febily.com/api/calendar/google/callback` alongside its original `calendar-staging.febily.com` callback. The owner subsequently completed a fresh OAuth consent/callback round-trip on December 21, 2026; the callback success and retained Apex calendar are documented below. No calendar event mutation was performed. Keep Google Calendar on the existing Vercel Preview path until any Netlify key transfer and direct callback plan are separately approved.
- The Vapi usage, assistant-request, and calendar-tools callback handlers all require the separate `VAPI_NETLIFY_CALLBACKS_ENABLED=true` opt-in on Netlify; keep it absent/false during the private hosting trial. Vapi phone launch, provisioning, calendar tools, and call launch must stay disabled on Netlify. No phone-number import, purchase, or customer call is permitted during the hosting trial.
- Netlify's scheduled reconciliation remains disabled. Do not enable it until Vercel Production's existing schedule is deliberately disabled as part of an approved cutover.

### Private-site integration limitation

A private Netlify site is suitable for owner-only visual/build checks, but external provider callbacks and webhook delivery cannot be assumed to work through its access protection. Netlify's current credit-based Free plan uses project visibility: a private project requires Netlify team login, and on Free/Personal only the Team Owner can view it. Netlify Functions receive the authenticated team-user context only after Netlify verifies the login. The callback gate detects the Netlify Function runtime through its read-only `SITE_ID` variable; `NETLIFY=true` is build-only and is not used by deployed Functions. Netlify's official Project visibility documentation is explicit: a private project is unreachable to unauthenticated requests, third-party webhooks are a known affected pattern, and receiving those webhooks requires the project to be public. This is a project-wide access boundary; there is no documented per-route anonymous webhook exception. Therefore Paddle webhooks and Google OAuth callbacks are blocked from direct delivery while this project remains private. Netlify's documentation says making the project public exposes its production deploy to anyone or any bot with the URL; previews remain private unless their visibility is also changed. Do not make the site public just to clear a setup warning. A narrow callback-only Vercel Preview ingress has since been implemented and verified for Staging as documented below. It runs the callback handlers on Vercel Preview itself; it does not proxy requests into the private Netlify site. The shared Vercel Preview defaults for `APP_BASE_URL` and `GOOGLE_OAUTH_REDIRECT_URI` were observed pointing to `https://calendar-staging.febily.com`. The migration branch now has a branch-scoped `GOOGLE_OAUTH_REDIRECT_URI` override to `https://hooks-staging.febily.com/api/calendar/google/callback`; its branch-scoped `APP_BASE_URL` intentionally remains `https://calendar-staging.febily.com`. A Vercel deployment lookup resolved that custom alias to deployment commit `cd10072d471abb8ee3accbf9608acbedf1e96d0a` on branch `feat/business-owner-dashboard-v2`, not to the current `deploy/netlify-free-migration` head. The Preview environment inventory did not contain a `VERCEL_AUTOMATION_BYPASS_SECRET` entry. This alias is part of the existing Staging callback setup and is **not an approved generic relay** for the new Netlify trial. Do not retarget the alias, change the Vercel Preview redirect URI/base URL, or point Paddle callbacks there until endpoint parity, data/credential ownership, and rollback have been reviewed. For the migration branch, the branch-scoped `APP_BASE_URL` was verified to remain exactly `https://calendar-staging.febily.com` (matching the shared Preview value); no effective return-host change was made. The existing alias branch's `/setup` UI calls its own Google Calendar status and calendar-list routes, and source review confirms those routes use the shared Preview database/credential helpers. This is the established Staging return UI for the migration branch's callback; it is intentionally left in place and is not a new Netlify relay. Public visibility or any callback relay is a deliberate release/security decision, not a routine configuration step. References: [Netlify Project visibility and its webhook limitation](https://docs.netlify.com/manage/security/secure-access-to-sites/project-visibility/), [Netlify Password Protection](https://docs.netlify.com/manage/security/secure-access-to-sites/password-protection/), [Netlify Functions API](https://docs.netlify.com/build/functions/api/), and [Netlify Function environment variables](https://docs.netlify.com/build/functions/environment-variables/).

## Staging callback-only Vercel ingress (activated and verified December 21, 2026)

This is a **hybrid Staging arrangement**, not a Netlify callback bypass or a proxy into Netlify. The Netlify trial remains private and is suitable for owner-only visual/build checks. External Staging provider callbacks execute on a separate Vercel Preview deployment attached to the migration branch, using that Preview deployment's own Staging credentials and the shared Febily-Staging Supabase project.

### Verified activation

- **Hostname and DNS:** `hooks-staging.febily.com` is attached to the `deploy/netlify-free-migration` Vercel Preview. The owner added the Namecheap CNAME and Vercel confirmed the hostname. The existing `www.febily.com` and `calendar-staging.febily.com` assignments remain unchanged.
- **Access boundary:** a Vercel Authentication override applies to this exact callback hostname only. The application's callback-only middleware permits only the five documented provider method/path pairs: Paddle `POST /api/paddle/webhook`, Google OAuth `GET /api/calendar/google/callback`, and Vapi `POST /api/vapi/usage`, `POST /api/vapi/calendar-tools`, and `POST /api/vapi/assistant-request`. Other paths/methods on the callback hostname return 404. The ordinary app hostname and Production remain protected/unchanged.
- **Google Staging:** the existing **Febily Calendar Staging Web** OAuth client has both its original `calendar-staging.febily.com` callback and `https://hooks-staging.febily.com/api/calendar/google/callback`. The mistakenly added extra URI was removed from the separate Production OAuth client; its original Production callback remains. The owner completed a fresh consent/callback round-trip on December 21, 2026 and returned to the existing Staging setup page with `calendar=connected`; this is end-to-end Staging OAuth evidence, not a calendar booking test.
- **Paddle Sandbox:** the active **Febily Sandbox - PR16 Preview** notification destination now points to `https://hooks-staging.febily.com/api/paddle/webhook`. Its existing signing secret, Platform + Simulation usage type, and 11 existing event selections were preserved; `customer.created` was added, for 12 selected events. The inactive Sandbox destination and Live Paddle destinations were not changed.
- **Paddle delivery:** a Sandbox `customer.created` simulation reached the new callback URL and returned **HTTP 200** with `{"received":true,"processed":true}`. This verifies Staging Sandbox callback delivery and processing only; it is not a real checkout, subscription/transaction event, or Live Paddle verification.
- **Vapi profile sync:** the authenticated **Sync saved business details** action completed on the migration Preview receptionist page. Vapi re-read and verified the existing assistant-level usage webhook and all three calendar Function tools, including schemas and Preview credentials. No voice call, number change, import, or purchase was made for this step. **Do not repeat this sync.**
- **CI / deployment:** migration-branch commit `9587f1843a401485ed80c31728a06b3f963dd8e1` records this activation and passed Netlify Free migration checks run #37, including locked dependency installation, scheduled-function safety tests, application regression tests, Netlify build, TypeScript, lint, and production-dependency audit. The Vercel status check for that commit is successful.
- **Runtime callback-host smoke checks — December 21, 2026, 15:57 UTC:** the branch-specific Vercel Preview environment inventory (read with decryption disabled) shows `CALLBACK_ONLY_HOST=hooks-staging.febily.com`, `VAPI_PUBLIC_WEBHOOK_BASE_URL=https://hooks-staging.febily.com`, and `GOOGLE_OAUTH_REDIRECT_URI=https://hooks-staging.febily.com/api/calendar/google/callback`, all scoped to `deploy/netlify-free-migration`. Vercel's branch-domain inventory reports `hooks-staging.febily.com` verified and assigned to the same branch. Read-only GET probes to the callback host returned: `/` → 404; GET `/api/paddle/webhook` → 404 (POST-only route); GET `/api/vapi/assistant-request` → 404 (POST-only route); and GET `/api/calendar/google/callback` with no OAuth state → 303 to the existing Staging app with `calendar_reason=missing_state`. These results confirm the exact-host guard and expected GET callback handling. They do **not** constitute Google consent/token exchange, a Vapi provider delivery, or an OAuth state mutation; no secrets were decrypted and no business data was changed.


- **Owner-visible Google Calendar read check — December 21, 2026:** on the migration Preview `/setup` page, the owner observed the existing connection as **Connected** and the selected Apex Style Studio calendar populated in the calendar selector. The page's `loadCalendarConnection()` first reads `GET /api/calendar/google/status`, then calls `GET /api/calendar/google/calendars`. That calendars handler uses the stored encrypted refresh token, refreshes it with Google's OAuth token endpoint, and reads `/users/me/calendarList` before populating the selector. The visible calendar therefore confirms the saved Preview token decrypted and refreshed successfully and Google Calendar's read-only calendar-list API responded. This was read-only: no events were created, modified, or deleted. It does **not** prove event availability or appointment booking safeguards; the owner subsequently verified availability and the fresh OAuth callback as separately recorded below. Leave the existing connection and calendar selection unchanged; do not reconnect merely to repeat this check.


### Owner-run read-only calendar availability check (Preview only — December 21, 2026)

- The migration Preview `/setup` page now exposes **Test availability (read-only)** after the existing Google Calendar connection and writable calendar list have loaded. The owner supplies a business-local date and an exact configured service name.
- The UI calls `POST /api/calendar/google/availability` with the signed-in Supabase access token. The route is hard-gated to Vercel `preview`, authenticates the user, requires exactly one owned business and exactly one eligible active subscription, then dispatches only the existing `calendar_slots` operation. It does not accept a tool name or arbitrary operation from the browser.
- This reuses the exact `dispatchCalendarTool(..., name: "calendar_slots")` implementation used by the Vapi receptionist: saved opening hours/service durations, business timezone, 120-day horizon, Google Calendar event listing, and overlap filtering. It is a Google Calendar read, not a Vapi request.
- **No appointment/event is created, edited, or deleted, and no phone call is placed.** On a successful token refresh, the existing helper may update only the connection's `last_verified_at` metadata. The owner-run availability result has now passed against Apex's saved service and events, as recorded below.
- **Owner-run read-only check — successful December 21, 2026:** the owner used the new Preview setup control against the existing Apex Style Studio Staging connection, requesting the configured `haircut` service for **December 23, 2026** in `America/Los_Angeles`. The shared `calendar_slots` implementation returned **31 available start times**, from 9:00 AM through 4:30 PM at 15-minute intervals. The request completed successfully, and the UI displayed the returned times. This is direct Staging evidence that the saved token can read the selected calendar's events and that Febily calculates business-local slots. The action was read-only: no event or appointment was created, changed, or deleted, and no Vapi call was placed.
- **Time-chip display fix — owner screenshot verified December 21, 2026:** the first successful result listed all 31 times in text but rendered blank pill containers because the UI treated the API's `string[]` slot labels as objects. Commit `0a6b0786f4ac8270f12662d54f63e448de86384c` changed the UI to render each returned string directly; the owner refreshed Staging and confirmed every pill now shows its correct time. GitHub migration CI run #48 passed all 207 regression tests with 0 failures, and the Vercel Preview is READY. This is presentation-only; it does not change availability calculations or calendar state.
- This read-only check is not an appointment-creation test or proof of external-calendar concurrency protection. The fresh Google OAuth consent/callback round-trip has now passed as recorded above. The separate release-readiness record documents one actual booking in the isolated Febily Sandbox QA Salon calendar, independently visible in Google Calendar, plus rollback-only booking-hold SQL coverage and code review. **Do not repeat that booking test or create a new appointment in Apex merely for verification.** The external manual-calendar race remains governed by the documented operating rule: do not book the same slot through another channel while a Febily booking is processing. A new inbound Vapi call remains charge-gated.


### What remains separate

- Direct provider callbacks to the private Netlify hostname are still blocked by Netlify project visibility. Keep `PADDLE_NETLIFY_CALLBACKS_ENABLED`, `GOOGLE_NETLIFY_CALLBACKS_ENABLED`, and `VAPI_NETLIFY_CALLBACKS_ENABLED` absent/false in Netlify.
- The Netlify trial still lacks the original Google token-encryption key. The masked original remains in Vercel Preview; do not rotate it or generate a replacement. Do not enable Google Calendar connection in Netlify until the original is transferred securely and a direct callback/reachability plan is approved.
- A controlled inbound Vapi phone test against the newly synced callback URLs has **not** been performed. The existing Apex Staging number and earlier call evidence are preserved. Do not initiate another call until the owner explicitly accepts the applicable Vapi and Twilio per-minute charges.
- This Staging-only arrangement does not authorize a Production hostname, Production provider callback, Production deployment, or domain cutover. Production still requires the separate release gates and explicit approval.

The Staging callback-host activation sequence above has been completed and documented; do not repeat the DNS, OAuth redirect, Paddle destination, Vapi profile-sync, saved-token/calendar-list check, or the already-verified Febily Sandbox QA Salon booking. The owner-run read-only availability lookup on Apex Staging passed December 21, 2026. Existing rollback-only booking-hold SQL tests and code review cover hold idempotency, overlap arbitration, owner isolation, consent persistence, replay, release, completion, and role grants; one isolated QA Salon booking was independently visible in Google Calendar. Do not create another booking solely for testing. The remaining calendar limitation is the documented external race with an owner/manual calendar booking made between Febily's last read and event insert. Febily's database prevents overlapping Febily bookings, but it cannot lock Google Calendar against an owner booking from another channel during that brief interval; avoid booking the same slot elsewhere while a Febily booking is processing. A controlled inbound Vapi call against the new callbacks remains charge-gated; the prior live Staging call and the subsequent callback configuration/sync evidence are already recorded. No user action is required for the read-only check just completed. The existing Staging app alias and current Vercel Production deployment remain unchanged.

For Production, first isolate the callback guard into the approved release path and deploy it with Vercel Production environment variables. Only after verifying the Production guard should a separate Production callback hostname and provider endpoints be attached. A full release approval is still required. No Production callback hostname or provider destination has been configured.

## Free-plan cost guard

Netlify Free currently includes 300 credits per month with a hard stop. Production deploys, function compute, bandwidth and requests consume credits. When the monthly balance reaches zero, Netlify pauses the team's sites until the next billing cycle. Free has no automatic recharge; this prevents surprise charges but can cause downtime. See the current [credit rules](https://docs.netlify.com/manage/billing/billing-for-credit-based-plans/how-credits-work/) and [usage table](https://docs.netlify.com/manage/billing/billing-for-credit-based-plans/credit-based-pricing-plans/).

Use one Netlify project initially, avoid unnecessary Production deploys, and check Usage & billing regularly. The 300-credit allowance is a low-traffic starting point, not an unlimited production guarantee.

## Dependency security scope — private Netlify build toolchain

The migration branch's December 22, 2026 full `npm audit` (CI run #93) reports **10 package-level findings: 1 high and 9 moderate, 0 critical**. All affected packages are in the Netlify/Vite build and deployment toolchain and are development dependencies in the lockfile; they are not in the deployed application dependency tree. The blocking `npm audit --omit=dev --audit-level=high` passed with **0 production-dependency vulnerabilities**. This does not mean the build toolchain itself is clean.

### Compatible upstream updates applied

Two Netlify packages were pinned through root `overrides` to newer releases **within their existing parent-declared semver ranges**:

- `@netlify/edge-bundler@16.2.2` replaces its direct `tar` dependency with `modern-tar@~0.8.5`. The lock now contains `modern-tar@0.8.7`; Edge Bundler itself no longer pulls in `tar`.
- `@netlify/zip-it-and-ship-it@16.9.2` incorporates the current dependency cleanup and updates its Netlify serverless-functions API dependency.

The updated lockfile was generated by npm in CI (not hand-edited). Migration CI #93 passed dependency installation, scheduled-function safety tests, the full application regression suite, the official Netlify TanStack Start build, TypeScript/lint, and the production dependency audit. The application regression suite and build passed with these new toolchain versions.

### Compatible Netlify build-toolchain security updates — CI #95–#106

The Netlify-only build toolchain has been tightened using targeted overrides and compatibility checks:

- `@netlify/edge-bundler@16.2.2` replaces its direct `tar` use with `modern-tar@0.8.7`.
- `@netlify/zip-it-and-ship-it@16.9.2` is pinned at the current compatible Netlify toolchain release.
- `@vercel/nft@1.11.23` is selected as a same-major update for the Netlify consumer's existing `@vercel/nft@1.3.1` pin. It resolves `glob@14.0.9` and `minimatch@11.0.21`, removing the previous glob advisory path.
- `readdir-glob@4.0.0` is selected for the `archiver@8` dependency path. Although archiver declares `^3.0.0`, the v4 default function, event emitter, and `ReaddirGlob` class API are verified by the dedicated CI smoke test.
- `minimatch@11.0.21` is scoped to `@netlify/zip-it-and-ship-it`, whose source consumes the named `minimatch`, `Minimatch`, and `escape` exports. The compatibility smoke test exercises those APIs from that package's own dependency tree.

Migration CI #106 passed both targeted compatibility smoke tests, scheduled-function safety tests, the full application regression suite, the official Netlify TanStack Start build, TypeScript/lint, and the production-only audit. The generated lockfile is committed. The full dependency audit now reports **1 package-level finding: 1 high, 0 moderate, 0 critical**. The production-only audit reports **0 production-dependency vulnerabilities**.

### Remaining build-only high finding: tar

The only remaining finding is `tar@7.5.24`, nested under `@mapbox/node-pre-gyp@2.0.3` → `@vercel/nft@1.11.23`. The parent declares `tar ^7.4.0`; current patched tar releases are on the 8.x line.

A targeted trial of `tar@8.1.2` removed the audit finding, but its extraction API is not compatible with `@mapbox/node-pre-gyp@2.0.3`: node-pre-gyp pipes a readable download stream into `tar.extract(...)`, while tar 8 exposes an asynchronous extraction API accepting an input/file option rather than the writable stream expected by that consumer. The isolated CI compatibility test failed, so the tar 8 override was removed. Do not force tar 8 into node-pre-gyp 2.x, or force the unpublished/major-version Mapbox node-pre-gyp line into NFT's declared `^2.0.0` range. Retain the current dependency until the upstream consumer publishes a compatible fix, and keep the finding visible.

The remaining high advisory is confined to the build/development dependency graph; the separate production dependency audit is clean. This does **not** make the full development toolchain audit clean or provide Production security clearance. Do not enable public access, change provider callback settings, publish Production, or begin a customer rollout on the basis of these CI results.

Advisories: [tar sync extraction](https://github.com/advisories/GHSA-25mm-r35j-6hgm), [tar chained symlink containment](https://github.com/advisories/GHSA-mhqm-9wj8-w7r4), [tar symlink extraction escape](https://github.com/advisories/GHSA-hqgx-p3r3-2cfg), and [additional tar 7.x advisories](https://github.com/advisories/GHSA-7c32-79xj-j3jp).

## Netlify environment-variable scope — private controlled trial

Do not put values or secrets in `netlify.toml`, GitHub, this document, or commit history. Do not copy Vercel credentials into Netlify merely because a variable name appears in source code. The lists below distinguish values used for the private trial from provider integrations that are deliberately disabled.

**Private-trial values already entered/configured in the Netlify site UI:**

- Deployment context: `APP_DEPLOYMENT_ENV=preview`. Keep it in Preview; never change it to `production` as part of this trial.
- Existing Febily-Staging Supabase project: `VITE_SUPABASE_URL`, `VITE_SUPABASE_PUBLISHABLE_KEY`, `SUPABASE_URL`, and `SUPABASE_SECRET_KEY`. These point to the existing Staging project, not Production.
- Paddle Sandbox: a dedicated Sandbox `PADDLE_API_KEY` with Customer Portal Sessions: Write only; the Sandbox `VITE_PADDLE_CLIENT_TOKEN`, `VITE_PADDLE_ENVIRONMENT=sandbox`, the three Sandbox price IDs, and a separate `PADDLE_IDENTITY_SIGNING_SECRET`. The owner verified the customer-portal flow. Do not broaden the API key's permission scope.
- App/schedule context: `APP_BASE_URL=https://lyrex-code-uploader.netlify.app`, a protected `CRON_SECRET`, and `APP_NETLIFY_CRON_ENABLED=false`. The Netlify schedule must remain dormant during this trial.

**Intentionally absent — do not add these for the private trial:**

- `PADDLE_WEBHOOK_SECRET` and `PADDLE_NETLIFY_CALLBACKS_ENABLED`: direct Paddle delivery to the private Netlify hostname is blocked by project visibility and is not enabled. Staging Sandbox delivery uses the separate Vercel Preview callback host; its signing secret remains in Vercel and must not be copied to Netlify.
- `GOOGLE_CALENDAR_CONNECT_ENABLED`, `GOOGLE_NETLIFY_CALLBACKS_ENABLED`, `GOOGLE_TOKEN_ENCRYPTION_KEY`, `GOOGLE_OAUTH_CLIENT_ID`, `GOOGLE_OAUTH_CLIENT_SECRET`, and `GOOGLE_OAUTH_REDIRECT_URI`: Google Calendar remains disabled on Netlify. The original Staging token-encryption key and Google credentials remain in Vercel Preview; do not rotate, reveal, or transfer them as part of this trial.
- `VAPI_NETLIFY_CALLBACKS_ENABLED` and any Vapi phone/provisioning/call-launch enablement: keep absent/false. Do not copy Vapi Production or Vercel Preview credentials into Netlify.
- Keep `APP_NETLIFY_CRON_ENABLED=false`; do not run Netlify reconciliation while Vercel Production still owns the schedule.

Vapi Support's December 21, 2026 written reply confirms that a Twilio number imported from Febily's own Twilio account does not count against Usage Only's one Vapi-purchased number; it can be placed in the Production organization as long as the same number is not assigned to Staging at the same time. Imported numbers have no Vapi monthly rental fee; Vapi Usage Only per-minute charges still apply and Twilio bills number rental and call minutes directly. Vapi recommends a separate Production Twilio number with no Vapi plan upgrade, and notes Elastic SIP Trunking may reduce carrier charges. The reply did not itemize the separate Vapi pricing-page transport reference rates for this exact call path, so do not assume or double-count them. This does not authorize a number purchase/import or paid test. The existing Apex Staging assistant was synced on the migration Vercel Preview after callback-host activation, and its assistant usage webhook plus all three calendar Function tools were re-read and verified. Do not repeat the sync or enable Vapi on Netlify.

Any future transfer or activation of provider credentials requires a separate architecture/security review, a named Staging-only destination, and explicit owner approval. Do not change or delete existing Vercel variables. Netlify runtime variables must use the Functions scope (or the platform's default runtime availability) and require a redeploy after a deliberate approved change. Netlify's read-only `URL` value is used by the scheduled function to find the site's primary address.

## Netlify private-trial owner smoke checks — December 21, 2026

These checks used the existing signed-in owner session on the private Netlify hostname `lyrex-code-uploader.netlify.app`. They verify the owner-only UI and selected read paths against the existing Staging project; they do not enable public access or Production traffic.

### Setup and saved business profile

- The Setup page rendered the saved Apex Style Studio profile, business details, services/prices, opening hours, receptionist instructions, FAQ, and existing Vapi phone mapping `+15413200014` as Connected.
- The Google Calendar card displayed **Connection error / Could not load calendars for this business** while retaining the known account email. This is expected: Netlify's `GOOGLE_CALENDAR_CONNECT_ENABLED` and `GOOGLE_NETLIFY_CALLBACKS_ENABLED` remain disabled, and the original Staging `GOOGLE_TOKEN_ENCRYPTION_KEY` was intentionally not transferred.
- The owner did not save business details, reconnect or disconnect Google, repair or disconnect the phone mapping, or change provider configuration.

### Business dashboard and receptionist shell

- The owner opened `/dashboard`; Apex Style Studio rendered with 147.9 of 150 included minutes remaining, 2m08s used (shown as 2.1 minutes), zero reserved minutes, the existing Vapi phone mapping as Connected, recent receptionist call/session history, and no upcoming confirmed appointments. No dashboard mutation was made.
- The owner opened `/receptionist`; the shell rendered but showed **Needs attention** and `Receptionist profile sync is not enabled for this Preview.` This is intentional: Vapi provisioning/profile sync and phone-call launch are disabled on the private Netlify trial. Do not click **Sync saved business details** or **Start voice session** on Netlify.
- Together, these screens confirm the private Netlify hostname can render the authenticated Setup, dashboard and receptionist routes and read the existing Staging business, usage/subscription, phone-mapping and recent-call data. They do not prove Netlify's external callbacks, voice calls, Vapi provisioning, Google Calendar access, or appointment booking.

### Paddle Sandbox customer portal

- From the Netlify dashboard, the owner clicked **Manage billing** and successfully opened `sandbox-customer-portal.paddle.com`.
- Paddle showed the existing `Febily Starter` subscription as Active at **$29/month**, started November 30, 2026, with the next Sandbox payment scheduled for December 30, 2026. The Payments page listed three previous $29 Sandbox payments, each marked Paid (two on November 19 and one on November 30); the Account page also loaded.
- This confirms the Netlify `/api/paddle/customer-portal` route created a temporary Sandbox customer-portal session using the Netlify trial's Sandbox credentials and successfully navigated to Paddle's hosted portal. It is Sandbox-only evidence, not a Live charge or checkout test.
- The owner did not cancel the subscription, update payment details, change plans, or make any payment. Do not repeat the portal test or use any mutation controls.

**Owner-run smoke checks completed:** Setup, dashboard, receptionist shell, and the Sandbox customer portal were all opened successfully. No further screen navigation is needed for this private-trial smoke-check set. Keep Google Calendar, Vapi sync/voice, appointment, phone-routing and billing mutation controls untouched on Netlify.

## OAuth, webhooks and cutover gates

1. Keep this separate Netlify trial site in the `preview` app context and test its deploy URL without changing `www.febily.com`. The Paddle environment must be `sandbox` for this trial; the application code deliberately rejects Sandbox credentials in Production context.
2. Verify SSR, sign-in, dashboard, Supabase calls, Paddle Sandbox UI and non-webhook API routes that can be safely exercised on the private Netlify site. Direct Google/Paddle/Vapi callbacks to the Netlify hostname remain disabled; the separate Vercel Preview Staging callback ingress has its own verification record above. No live checkout, payment, phone purchase, number import or customer call.
3. Verify canonical Production `APP_BASE_URL` and Google OAuth redirect URI with the owner before changing OAuth console settings.
4. Keep the Netlify reconciliation schedule disabled while Vercel Production still runs the existing schedule.
5. At an approved cutover, first disable the Vercel schedule, then enable Netlify reconciliation, then move the domain. Confirm the scheduled function succeeds before treating reconciliation as live.
6. Do not move DNS/domain, run Production migrations, enable Production phone launch, or merge the release PR without separate explicit owner approval and the legal/operational release gates.

## Stale Vapi-call reservation recovery — source and automated-test review, December 21, 2026

The recovery path has been reviewed without making a Vapi call or invoking the reconciler:

- A browser session reserves 600 seconds before starting. An unused browser reservation expires after 15 minutes and is releasable only while still in the unstarted `reserved` state. Once a Vapi call is activated, it remains `active` until the authoritative end-of-call event or the reconciler records actual usage; it is not automatically released merely because an expiry timestamp passes.
- The cron route skips automatic Vercel Schedule deliveries in Preview, requires the configured `CRON_SECRET`, processes at most 10 expired/stale active reservations per run, and uses a compare-and-set update lease before provider inspection. It re-fetches the call from Vapi and checks the exact call ID, organization, and business assistant mapping.
- A verified ended call is settled using the provider start/end timestamps, the reservation's billing period, and the atomic usage-settlement RPC. A verified call still in progress beyond 10 minutes plus a 30-second grace is sent a spoken end-call command through a provider-issued HTTPS Vapi control URL; the reservation remains active until a later pass observes the authoritative ended state and settles it. Unknown, mismatched, malformed, or future-dated provider state fails closed and leaves minutes reserved for retry/review.
- The Netlify scheduled wrapper is independently gated by both `APP_DEPLOYMENT_ENV=production` and `APP_NETLIFY_CRON_ENABLED=true`; the controlled trial remains `preview` with the enable switch false. Do not enable this schedule while Vercel Production still owns reconciliation.
- Automated coverage includes 10 reservation-classification tests, 12 Vapi call-control URL/identity tests, 12 inbound assistant-request tests, and rollback-only SQL lifecycle/replay/settlement coverage. Migration CI #65 passed the full 207-test application suite, and the scheduled-function syntax/safety gates, Netlify build, TypeScript/lint and production dependency audit all passed.
- **Not live-runtime proof:** no scheduled reconciliation was triggered during this review, and no additional Vapi call was placed. Production cron deployment/runtime verification remains blocked on the approved Production release; any additional live Staging call test remains charge-gated. Do not spend call credits solely to repeat the source/unit-test checks.

## Remaining non-hosting launch gates

controlled inbound Vapi call verification against the newly synced Staging callbacks (only after the owner explicitly accepts Vapi/Twilio usage charges; do not repeat the prior paid Staging call); any future purchase/import and controlled onboarding of a separate Production Twilio number (Vapi import entitlement is confirmed, but no number has been purchased or imported); secure transfer of the original Staging Google token-encryption key to Netlify only if direct Netlify calendar callbacks are approved (the current hybrid callback host already uses the key on Vercel and has passed OAuth plus read-only calendar availability checks); Paddle Live runtime/catalog/checkout/webhook verification; legal/privacy review and current public legal pages; Formspree plan, retention, notification-cap monitoring and enquiry ownership; Production database migration and fresh backup/rollback rehearsal; operational ownership; and final Production release approval.


## Current release-candidate forward-port — December 22, 2026

- **Forward-port completed December 22, 2026.** PR #1's `fix/secure-paddle-subscription-linking` head and `deploy/netlify-free-migration` both pointed to `9b0b118e4f2857d1d4f71e0e27b6d16283bd8a2e` after merge commit `969b88946089feef06117d51c5873c71df82d687` combined the Netlify trial baseline with the current release candidate. The Netlify migration workflow passed and committed the generated `package-lock.json` as the only follow-up change. The old `merge/netlify-free-forward-port` ref remains at `35600fdb0f6de38e84c21979f81ac4cc00fc63b4`, an ancestor 117 commits behind; do not merge or port that stale ref again. `main` remains unchanged. The trial remains private and Preview-only; this completion is not a Production cutover.
- Netlify uses the official TanStack Start Vite adapter only when `NETLIFY=true`; existing Vercel/Lovable builds retain their normal adapter. The migration CI regenerates the npm lockfile, checks Netlify packaging compatibility, runs application regression tests, builds with the official adapter, typechecks/lints and audits production dependencies.
- External Staging callbacks continue to use the already verified Vercel callback-only hostname `hooks-staging.febily.com`. Its middleware only allows the exact provider path/method pairs. The private Netlify site is not made public to receive webhooks; provider-specific Netlify callback opt-ins remain absent/false.
- Google Calendar remains disabled on Netlify because the original Staging encryption key was intentionally not transferred. Vapi phone/provisioning/launch remains disabled on Netlify. Netlify's scheduled reservation reconciliation remains disabled until a separately approved cutover, after the old Vercel Production schedule is disabled.
- Vapi stays on **Usage Only with a $0 monthly Success Package fee**. **Vapi Core is not required and must not be purchased.** Support has confirmed an imported Twilio number does not consume the one Vapi-purchased-number allowance; this does not authorize a phone number purchase/import or a paid call.
- The public `www.febily.com` domain, DNS, Production deployment, Production database, Live Paddle, OAuth publication and inbound phone launch remain untouched. This is a private hosting trial, not a Production cutover.

### Later release-candidate status — December 22, 2026

The forward-port described above records the successful **initial** trial integration at `9b0b118`; it does not mean the private trial branch has every later release-candidate change. A fresh GitHub comparison confirms:

- `deploy/netlify-free-migration` remains at `9b0b118e4f2857d1d4f71e0e27b6d16283bd8a2e`.
- `fix/secure-paddle-subscription-linking` (PR #1) is now over 90 commits ahead across 41 changed files. The delta includes subsequent backend work, password recovery/confirmation, owner navigation, Setup unsaved-change protection, Dashboard readiness and Receptionist stop recovery.
- No later forward-port or Netlify build has been triggered for this over-90-commit delta. The branch remains a private hosting baseline, not the latest visual/interactive Preview of the application.
- Do not push the delta while application code is still changing. After a code freeze, the release owner should approve one deliberate forward-port/build, confirm Netlify branch deploy/publish semantics and Free-credit impact, then perform the owner-only visual and interactive Preview review. Keep the site private; external callbacks, Google Calendar, Vapi phone/launch and Netlify scheduled reconciliation remain disabled as documented above.
- This is not permission to enable Production features, move DNS, make the site public, or merge PR #1. The lower-cost Netlify choice is retained; no hosting upgrade or paid add-on is required for this comparison.

