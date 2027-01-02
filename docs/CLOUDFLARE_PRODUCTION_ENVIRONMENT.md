# Cloudflare Workers Production environment manifest — draft

**Status:** Production application deployment verified on the temporary Worker hostname; permanent-domain and provider cutover remain in progress. This file records readiness and does not authorize a database mutation, provider callback change, scheduler activation, DNS change, or customer-traffic cutover by itself.

**Selected Production host:** Cloudflare Workers Paid (subscription activated December 30, 2026).  
**Existing public host:** Vercel continues to serve `https://www.febily.com` and `https://febily.com` until the separate custom-domain cutover is completed.  
**Staging Worker:** `febily-staging-preview` at `https://febily-staging-preview.hmmshut.workers.dev`.  
**Production Worker:** `febily-production` at `https://febily-production.hmmshut.workers.dev`. GitHub Actions Production deployment run [#52781053226](https://github.com/jaingagan364-web/lyrex-code-uploader/actions/runs/52781053226) was the pre-Paid upload (version `e370fd14-8d1f-4dc8-a49f-402e82bf9ddf`). After Workers Paid was purchased, Production run [#52791639131](https://github.com/jaingagan364-web/lyrex-code-uploader/actions/runs/52791639131) successfully uploaded the same frozen `main` SHA `bef3a99d10dae0dbd2c800463698a11f3e0b46e5` and reported fresh Worker version `26846eb5-1284-40f7-a30c-760e591e0a11`. Build, Wrangler validation, deployment and temporary-host homepage smoke test passed; the smoke response was HTTP 200. This is the application deployed on Workers Paid, but it is not yet a public-domain cutover.

**Workers Paid and spending controls:** The post-upgrade upload is complete in run #5. The Workers Paid subscription is active and shows renewal on January 30, 2027; the owner has chosen to leave it active. The Cloudflare Spend limits page shows blocking enabled at `$0.01` for both Workers and Durable Objects, with current recorded usage `$0.00` for each. These are usage controls, not a guaranteed total invoice cap: meter/enforcement delay, in-flight usage, Workers Paid base subscription and other product charges can still affect the invoice. Do not describe these controls as a hard `$6` maximum.

**Cloudflare DNS:** The `febily.com` zone is active on Cloudflare after the Namecheap nameserver change. The imported apex A record, `www` CNAME, staging CNAMEs, five MX records and two TXT records have been preserved. The apex still points to Vercel at `216.198.79.1`, and `www` still points to the existing Vercel CNAME target. Both are DNS-only until the deliberate Worker custom-domain cutover.

**Production reservation Cron:** The generated Worker has one `*/30 * * * *` Cron trigger. The Production deploy explicitly sets `CLOUDFLARE_RESERVATION_CRON_ENABLED=false`; the handler checks this flag and returns `ignored/disabled` before calling the authenticated reconciliation route, Supabase or Vapi. This is a dormant no-op trigger, not active reservation reconciliation. Keep the flag false until Vercel's Production schedule is proven inactive and separate scheduler activation is approved.

**Public traffic:** No Worker custom domain is attached yet. Vercel remains the rollback/current public host. The apex A record still points to Vercel at `216.198.79.1`; the `www` CNAME remains the existing Vercel target in Cloudflare DNS. Both are DNS-only. Preserve the five MX records, two TXT records and Staging records. Do not describe the public website as migrated until `www.febily.com` is attached to `febily-production`, HTTPS is valid and canonical-host smoke checks pass.



## December 30, 2026 — read-only Production database postcondition audit

A fresh read-only catalog/ACL audit was run against Supabase Production project `vyvarpusnxzilmtgxwmz` as PostgreSQL 17.6 role `postgres`. It found all 15 expected application tables from the reviewed 35-file candidate present; the expected application columns inspected were present; the key eight release indexes were present and valid/ready; the booking exclusion and provisioning constraints were present and validated; RLS was enabled on all 15 application tables; and the critical Paddle, Vapi and Calendar RPC signatures were present with `SECURITY DEFINER`, pinned `search_path=pg_catalog, public, pg_temp`, and service-role-only execution where expected. The separate live-booking lease guards and generation-required reserve/complete Calendar RPC signatures were also verified. The two Production database Cron jobs were active under `postgres` (30-second Paddle queue processor and daily history cleanup); recent processor executions succeeded and returned one row.

**Migration-history limitation:** Supabase's migration list is empty and neither `supabase_migrations.schema_migrations` nor `public.schema_migrations` exists. The catalog proves the inspected resulting schema/security postconditions, but cannot reconstruct the exact per-file migration execution history or prove every migration statement ran in the expected order. Treat the old runbook statements that *no hosted Production migration has been applied* as superseded by this live postcondition evidence. Do **not** replay the 35 SQL files, run `supabase db push`, or mass-mark migration history. No SQL, row, ACL, extension, Cron job or secret was changed by this audit.

The existing single subscription remains unlinked (`user_id` and `business_id` NULL) and has a NULL `current_period_start`; preserve it unchanged until authoritative Paddle evidence and a separate repair decision exist. The Production event ledger currently has zero rows. Do not interpret this schema audit as approval to enable Paddle Live checkout, Google Calendar, Vapi calling, phone routing or reservation reconciliation.

## Staging deployment evidence

On December 30, 2026, GitHub Actions workflow run [#52716385226](https://github.com/jaingagan364-web/lyrex-code-uploader/actions/runs/52716385226) successfully deployed `main` commit `92a7d66f56a6408075b826806eb571f9f062abd0` to the existing Staging Worker.

- Cloudflare credential and all seven browser-build variable checks passed.
- Locked dependency installation and the Nitro Cloudflare Worker build passed.
- Wrangler uploaded the application assets and updated `febily-staging-preview`.
- Cloudflare reported Worker version `bf20b17b-7482-4500-b54b-4eeffcfae7cd`.
- The deployment returned the Staging `workers.dev` hostname and the workflow's homepage smoke request passed.
- `APP_DEPLOYMENT_ENV=staging` and `CLOUDFLARE_RESERVATION_CRON_ENABLED=false` were set by the workflow. No Production Worker, Production database, Live provider configuration, DNS, or public traffic was changed.

Previously accepted Staging pricing/authentication/dashboard/customer-journey evidence remains valid because PR #38 changed workflow and release documentation, not application runtime source. Do not repeat those journeys unless a relevant runtime change invalidates them.

## Production build-time browser configuration

These values are embedded into the browser bundle by Vite. They are public to visitors after deployment; never put server credentials in a `VITE_*` variable. Resolve them from the actual Production projects/accounts, not from the Staging Worker or Vercel Preview.

| Variable | Production value / source |
|---|---|
| `VITE_SUPABASE_URL` | Exact Supabase Production project URL |
| `VITE_SUPABASE_PUBLISHABLE_KEY` | Active Supabase Production publishable key (or verified legacy anon key if the project is still using that client key) |
| `VITE_PADDLE_CLIENT_TOKEN` | Paddle Live client-side token for the correct seller |
| `VITE_PADDLE_ENVIRONMENT` | Exactly `production` |
| `VITE_PADDLE_PRICE_STARTER` | Actual Paddle Live Starter price ID |
| `VITE_PADDLE_PRICE_GROWTH` | Actual Paddle Live Growth price ID |
| `VITE_PADDLE_PRICE_PREMIUM` | Actual Paddle Live Premium price ID |

Keep these in GitHub's dedicated `production` Environment variables (or equivalent isolated Production build context), not in the shared Staging repository variables.

## Cloudflare Worker plain-text variables

Set these on the Production Worker only after values and routing are confirmed:

| Variable | Required value / rule |
|---|---|
| `APP_DEPLOYMENT_ENV` | `production` |
| `APP_BASE_URL` | Canonical public origin, expected `https://www.febily.com` after the custom-domain cutover plan is approved |
| `PADDLE_LIVE_CHECKOUT_ENABLED` | Keep `false` until the existing Paddle Live notification destination is active on the Cloudflare Worker, webhook signature verification and event processing are verified, and the controlled backfill is complete. Enable only after separate launch approval. |
| `SUPABASE_URL` | Same exact Production Supabase project as `VITE_SUPABASE_URL` |
| `VITE_PADDLE_ENVIRONMENT` | `production` |
| `VITE_PADDLE_PRICE_STARTER`, `VITE_PADDLE_PRICE_GROWTH`, `VITE_PADDLE_PRICE_PREMIUM` | Same Live price IDs used in the browser build; server usage/webhook routes read these values |
| `GOOGLE_OAUTH_CLIENT_ID` | Verified Production OAuth client ID |
| `GOOGLE_OAUTH_REDIRECT_URI` | Exact approved callback, expected `https://www.febily.com/api/calendar/google/callback` |
| `VAPI_ORG_ID` | Verified Production Vapi organization ID |
| `VAPI_TEMPLATE_ASSISTANT_ID` | Verified Production template assistant ID |
| `VAPI_CALENDAR_TOOL_CREDENTIAL_ID` | Verified Production Calendar tool credential ID |
| `GOOGLE_CALENDAR_CONNECT_ENABLED` | Keep `false` until Production DB, Google OAuth redirect and encryption configuration are ready |
| `VAPI_CALENDAR_TOOLS_ENABLED` | Keep `false` until the Production Google connection path and assistant tool configuration are accepted |
| `VAPI_PROVISIONING_ENABLED` | Keep `false` until the Production Vapi organization/assistant configuration is verified |
| `VAPI_LAUNCH_ENABLED` | Keep `false` until a successful end-to-end caller booking is explicitly accepted |
| `VAPI_PHONE_LAUNCH_ENABLED` | Keep `false` until a Production phone route and costs are approved |
| `VAPI_PRODUCTION_PHONE_LAUNCH_ENABLED` | Keep `false` until Production phone launch is separately approved |
| `CLOUDFLARE_RESERVATION_CRON_ENABLED` | Keep `false` initially; enable only after the Vercel Production schedule is proven inactive and the first controlled Cloudflare scheduler invocation is approved |

If a dedicated callback-only hostname is deliberately configured, also set `CALLBACK_ONLY_HOST` and `VAPI_PUBLIC_WEBHOOK_BASE_URL` to the reviewed host. Otherwise the application uses `APP_BASE_URL` as the public webhook base. Do not invent a second hostname for convenience.

## Encrypted Cloudflare Worker secrets

Use Cloudflare Worker Secrets (or GitHub Environment secrets injected through a controlled deploy) for the following. Never store these in source control, public Vite variables, workflow logs, screenshots, or chat.

| Secret | Source / handling |
|---|---|
| `SUPABASE_SECRET_KEY` | Supabase Production secret/service key; server-side only |
| `PADDLE_API_KEY` | Existing correct Paddle Live seller key; grant only `customer_portal_session.write` for customer portal sessions |
| `PADDLE_CUSTOMER_LOOKUP_API_KEY` | **Required for secure checkout identity**: separate Paddle Live API key with only `customer.read`. The current Vercel Production environment inventory did not contain this key; create it in Paddle and add it to the Cloudflare Worker before enabling customer checkout. |
| `PADDLE_IDENTITY_SIGNING_SECRET` | New/approved Production checkout-identity HMAC secret; do not reuse a Sandbox value |
| `PADDLE_WEBHOOK_SECRET` | Signing secret for the exact active Paddle Live notification destination |
| `GOOGLE_OAUTH_CLIENT_SECRET` | Production Google OAuth client secret |
| `GOOGLE_TOKEN_ENCRYPTION_KEY` | Compatible with any Production encrypted refresh-token ciphertext; do not rotate without a data migration/re-encryption plan |
| `VAPI_PRIVATE_KEY` | Verified Production Vapi organization credential |
| `VAPI_CALENDAR_TOOL_TOKEN` | Secret token configured identically in the Production Vapi Calendar tool |
| `CRON_SECRET` | New/approved Production-only secret used by the authenticated reconciliation route |

The browser build values above are public client configuration; do not misclassify them as server secrets. The current Vercel Production environment already has `PADDLE_API_KEY`, `PADDLE_IDENTITY_SIGNING_SECRET`, and `PADDLE_WEBHOOK_SECRET`, but it does **not** have `PADDLE_CUSTOMER_LOOKUP_API_KEY`. That additional read-only key is mandatory: `POST /api/paddle/checkout-identity` returns HTTP 503 when it is missing. Create a separate Paddle Live API key with only `customer.read` and store it as a Cloudflare Worker secret. The existing Paddle API key used for customer-portal sessions should have `customer_portal_session.write`. Conversely, `SUPABASE_SECRET_KEY`, all Paddle private keys/signing secrets, Google client secret/encryption key, Vapi private/tool tokens and `CRON_SECRET` must never be placed in `VITE_*` variables.

## GitHub Actions `production` Environment for the gated deploy workflow

The manual workflow `.github/workflows/cloudflare-production-deploy.yml` references a distinct GitHub Environment named `production`. Do not reuse the Staging repository variables: all Production browser-build variables are deliberately prefixed `PRODUCTION_` so a missing Production value cannot fall back to the shared Staging `VITE_*` repository variables.

Create these GitHub Environment **variables** only after resolving them from the correct Production provider accounts:

- `PRODUCTION_VITE_SUPABASE_URL`
- `PRODUCTION_VITE_SUPABASE_PUBLISHABLE_KEY`
- `PRODUCTION_VITE_PADDLE_CLIENT_TOKEN`
- `PRODUCTION_VITE_PADDLE_ENVIRONMENT` (exactly `production`)
- `PRODUCTION_VITE_PADDLE_PRICE_STARTER`
- `PRODUCTION_VITE_PADDLE_PRICE_GROWTH`
- `PRODUCTION_VITE_PADDLE_PRICE_PREMIUM`
- `PRODUCTION_SUPABASE_URL`
- `PRODUCTION_APP_BASE_URL` (exactly `https://www.febily.com`)
- `PRODUCTION_GOOGLE_OAUTH_CLIENT_ID`
- `PRODUCTION_GOOGLE_OAUTH_REDIRECT_URI` (must equal `PRODUCTION_APP_BASE_URL/api/calendar/google/callback`)
- `PRODUCTION_WORKER_URL` (the temporary `https://febily-production.<account-subdomain>.workers.dev` hostname; required only for an actual Worker deployment)

Create these GitHub Environment **secrets**:

- `CLOUDFLARE_PRODUCTION_API_TOKEN` — separate token scoped to Individual Workers Editor for `febily-production` only.
- `CLOUDFLARE_ACCOUNT_ID` may use the existing repository secret because Staging and Production belong to the same Cloudflare account; do not create a second copy unless the account differs.

The workflow is manual-dispatch only and must be run from `main`. Its default action is to install locked dependencies, build the Production bundle and run Wrangler `--dry-run`; `deploy_to_worker` defaults to `false`. A real Worker deployment requires explicit confirmation that the December 30 read-only Production catalog audit verified the expected schema, RLS, constraints, indexes, critical RPC and ACL postconditions, and that the required Production Worker secrets are installed/reviewed in Cloudflare. The audit also confirmed that Supabase migration history is absent, so it cannot prove the exact per-file migration execution order. This release includes no SQL migrations; do not replay the 35-file candidate sequence or fabricate migration-ledger entries. The workflow exposes an explicit `paddle_live_checkout_enabled` dispatch input that defaults to `false`; the selected value is passed to the existing `febily-production` Worker using Wrangler `--keep-vars`. Select `true` only when the owner intentionally wants Live checkout available for that deployment. Google Calendar, Vapi provisioning/launch/phone and Cloudflare Cron remain independently disabled unless their own reviewed gates are changed. The workflow performs one smoke request against the temporary `workers.dev` hostname. It does not create a Worker, attach custom domains, modify DNS, activate callbacks, or enable the scheduler.

The Production Worker was created in Cloudflare on December 30 before a narrowly scoped Worker-specific API token was issued. The existing `CLOUDFLARE_API_TOKEN` remains Staging-only and cannot update Production. A separate `CLOUDFLARE_PRODUCTION_API_TOKEN` with Individual Workers Editor scope for `febily-production` is stored in the GitHub `production` Environment. The Worker has five encrypted web-and-billing secrets installed: `SUPABASE_SECRET_KEY`, `PADDLE_API_KEY`, `PADDLE_CUSTOMER_LOOKUP_API_KEY`, `PADDLE_IDENTITY_SIGNING_SECRET`, and the signing secret copied from the existing `www.febily.com` Paddle Live notification destination. That existing destination remains inactive. Google, Vapi and Cron secrets are deferred because their runtime flags remain disabled. The Production deploy workflow applies the explicitly selected `paddle_live_checkout_enabled` dispatch input (default `false`). The server-side checkout-identity endpoint also requires the approved origin, valid authenticated owner, current policy acceptance, and Paddle customer-ownership checks. The workflow intentionally does not read or transfer secret values.

## Host-specific deployment controls

- Staging and Production must use separate Workers, environment variables, browser bundles, provider accounts/credentials and scheduler state.
- The Staging GitHub workflow is constrained to `main`, targets only `febily-staging-preview`, preserves existing Worker variables/secrets with `--keep-vars`, and hard-codes Staging Supabase + Paddle Sandbox validation.
- The Staging-only Cloudflare API token is scoped to the single `febily-staging-preview` Worker. It cannot be used to create/update `febily-production`; create the Production Worker first and then issue a separate narrowly scoped token for that Worker.
- Do not attach `febily.com` or `www.febily.com` until the Production Worker, environment, database and provider callbacks are ready and the DNS rollback values have been recorded.
- Cloudflare's dashboard cannot add a Worker Custom Domain to `www.febily.com` while its existing Vercel CNAME remains. Before the approved cutover, record the Vercel target, keep `PADDLE_LIVE_CHECKOUT_ENABLED=false`, remove the old `www` CNAME, then attach `www.febily.com` under the existing Worker's Settings → Domains & Routes → Custom Domain. Do not attach the apex until the www host and apex-to-www redirect plan are verified.
- Do not activate Cloudflare Cron until Vercel's existing Production schedule has been proven inactive. Never run both schedulers simultaneously.
- Workers Paid was purchased on December 30, 2026. The account Spend limits page confirms blocking enabled at `$0.01` for both Workers and Durable Objects. This does not guarantee a maximum total invoice: Cloudflare excludes the base Workers Paid subscription fee and charges for other products from the Workers cap; Durable Objects stored-data charges are excluded from its cap, and metering/in-flight usage can exceed configured thresholds. Keep Cloudflare products and bindings disabled unless required. A post-upgrade Worker deployment is mandatory to apply the Paid CPU default.

## Remaining gates before Production

1. Complete/verify the separately approved 35-migration Production sequence and post-apply checks. The 35-migration/19-test PostgreSQL 17 rehearsal and fresh backup are accepted evidence; do not repeat them needlessly.
2. Run a fresh manual Production Worker deployment from the current reviewed `main` SHA now that Workers Paid is active. Keep all launch flags and the scheduler disabled; this is a redeploy of the existing application, not a source rewrite.
3. Verify the new Worker version and temporary-host smoke test, then record the existing Vercel `www` CNAME rollback target and apex A record.
4. Remove only the existing `www` Vercel CNAME and attach `www.febily.com` as a Custom Domain to the existing `febily-production` Worker. Keep the Vercel apex A record intact for now; configure and verify an apex-to-www redirect separately. Preserve all MX/TXT records and both staging CNAMEs.
5. Verify HTTPS, public pages, account registration/sign-in/recovery, legal acceptance, Contact Sales, business setup save/edit and dashboard against the canonical hostname.
6. Keep Paddle Live checkout disabled. Once the canonical Worker webhook endpoint is verified, activate the existing Paddle Live notification destination without rotating its signing secret, verify signature acceptance and durable event enqueue, and run the controlled missed-event backfill.
7. Enable Live checkout only after successful real-host checkout-identity and end-to-end webhook verification, with separate owner approval. Complete Google OAuth and Vapi callback transitions only after their Production client secret/encryption and Vapi credentials/flags are ready; retain Cron disabled until Vercel's Production schedule is proven inactive.
8. Keep Vapi calling and phone routing disabled until the outstanding end-to-end booking acceptance is completed with separate owner approval. No further Vapi credits or calls are authorized implicitly by this manifest.

**This manifest is a preparation artifact, not a go-live declaration.**


## December 30 Production preflight and deployment preparation

The first Cloudflare Production build + Wrangler dry-run completed successfully in GitHub Actions run [#52728579485](https://github.com/jaingagan364-web/lyrex-code-uploader/actions/runs/52728579485), against `main` SHA `7f48065a2793dc4d0c7c4d99f7faddb770e4e435`. Locked dependencies, the Nitro Cloudflare Worker build, generated Wrangler configuration check, and `wrangler deploy --dry-run` all passed. The run skipped actual Worker deployment and the production smoke step by design. Wrangler reported 3,251.72 KiB total upload / 711.01 KiB gzip; the dry-run exited without publishing. A non-fatal Vite warning noted `node:events` externalized from `@vapi-ai/web`; this did not fail the build. No Production Worker version was changed.

A read-only Supabase Management/MCP preflight against the Production project on December 30 confirmed: project `vyvarpusnxzilmtgxwmz` is `ACTIVE_HEALTHY`, PostgreSQL 17.6, region `us-east-1`, connected SQL role `postgres`; `businesses=1`, `subscriptions=1`, `paddle_webhook_events=0`, `auth.users=2`; no `supabase_migrations.schema_migrations` or `public.schema_migrations` ledger exists; `pgcrypto` is installed, while `btree_gist` and `pg_cron` are not installed. This matches the documented Production baseline and the 35-step additive migration sequence; no Production SQL was changed. The 35-migration/19-test PostgreSQL 17 rehearsal remains accepted historical evidence and must not be rerun just to reconfirm it. A fresh release-day backup and the exact read-only pre-apply checks remain mandatory before Production migration execution.

**Paddle secure-checkout key gap:** the existing Vercel Production environment inventory contains no `PADDLE_CUSTOMER_LOOKUP_API_KEY`. The current checkout-identity route requires this key and fails closed with HTTP 503 if it is missing. Create a separate Paddle Live key with only `customer.read` permission and add it as a Cloudflare Worker secret before enabling Live checkout. This does not replace the existing `PADDLE_API_KEY` used for customer-portal sessions.


## December 30 Cloudflare Worker bootstrap and secret inventory

The owner created the Cloudflare Production Worker `febily-production` with temporary hostname `https://febily-production.hmmshut.workers.dev`. The dashboard initially showed the Hello World placeholder and no bindings; this is only a Worker resource bootstrap, **not** the Febily application deployment. The Worker currently has four encrypted `secret_text` entries: `SUPABASE_SECRET_KEY`, `PADDLE_API_KEY`, `PADDLE_CUSTOMER_LOOKUP_API_KEY`, and `PADDLE_IDENTITY_SIGNING_SECRET`. The new Paddle API credentials are least-privilege: customer lookup uses `customer.read`; portal-session creation uses `customer_portal_session.write`. The checkout identity secret was freshly generated with 32 random bytes and stored directly through Wrangler without printing it. No secret values are recorded here.

The initial Production Worker deployment requires the five web-and-billing secrets: `SUPABASE_SECRET_KEY`, `PADDLE_API_KEY`, `PADDLE_CUSTOMER_LOOKUP_API_KEY`, `PADDLE_IDENTITY_SIGNING_SECRET`, and `PADDLE_WEBHOOK_SECRET`. The webhook signing secret is installed, but the existing Live Paddle notification destination remains inactive until the canonical Worker webhook URL is ready. Google OAuth/encryption, Vapi and Cron credentials are deferred while their runtime flags remain disabled. Preserve the existing Live destination and its secret; do not rotate it. Never route Live events to the Hello World placeholder.

The existing Vercel application continues to serve the public domain and retains its existing signing secret/configuration. Do not change that Vercel secret during the Cloudflare preparation period. The new Cloudflare identity secret is for the eventual Cloudflare application deployment/cutover; coordinate the cutover so that checkout identity intents and corresponding webhook verification use the same key, and allow any old Vercel checkout intents (24-hour lifetime) to expire or otherwise reconcile before switching webhook ownership.


## Local-only Paddle backfill credential

The one-time `scripts/local/backfill-paddle-events.mjs` utility requires `PADDLE_EVENTS_READ_API_KEY`, a separate Paddle Live API key with only `notification.read`. This credential is used only from an access-controlled local shell for the reviewed event-backfill operation. It is **not** a Cloudflare Worker secret and must not be installed on the Worker or added to GitHub. Keep the Worker `PADDLE_API_KEY` limited to `customer_portal_session.write`.
